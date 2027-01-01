#!/usr/bin/env bash
# GenofX build runner (ephemeral Fargate Spot task): clone -> install -> build -> upload artifact -> callback -> exit.
# One runner for every service that needs a build:
#   BUILD_MODE=static    Pages: run the build, upload OUTPUT_DIR (a static site)
#   BUILD_MODE=function  Functions: install deps, bundle FUNCTION_ENTRY + its npm deps into ONE file (esbuild IIFE,
#                        global __genofxBundle) and upload it as bundle.js
# Env (RunTask containerOverrides):
#   BUILD_ID GIT_URL GIT_BRANCH GIT_TOKEN GIT_PROVIDER ROOT_DIR BUILD_MODE FUNCTION_ENTRY
#   INSTALL_COMMAND BUILD_COMMAND OUTPUT_DIR NODE_VERSION ARTIFACT_PUT_URL CALLBACK_URL CALLBACK_SECRET
# The container holds NO platform credentials: a presigned upload URL and a per-build callback token only.
# Logs: every phase streams its output to GenofX (callback "logs"), so the user reads the build log in the dashboard -
# not in CloudWatch. Secrets (GIT_TOKEN) are scrubbed from every line before it leaves the task.
set -uo pipefail
START=$(date +%s)
LOG=/tmp/build.log; : > "$LOG"

json() { node -e 'process.stdout.write(JSON.stringify(require("fs").readFileSync(0,"utf8")))'; }
scrub() { if [ -n "${GIT_TOKEN:-}" ]; then sed -e "s#${GIT_TOKEN}#***#g" -e 's#X-Amz-Signature=[0-9a-f]*#X-Amz-Signature=***#g'; else sed 's#X-Amz-Signature=[0-9a-f]*#X-Amz-Signature=***#g'; fi; }
post() { # post <status> [extra-json-fields]
  local logs; logs=$(tail -c 12000 "$LOG" | scrub | json)
  curl -s --max-time 15 -X POST "$CALLBACK_URL" -H "Content-Type: application/json" -H "x-build-secret: $CALLBACK_SECRET" \
    -d "{\"buildId\":\"$BUILD_ID\",\"status\":\"$1\",\"logs\":$logs,\"logsReplace\":true${2:+,$2}}" >/dev/null 2>&1 || true
}
say() { echo "==> $*" | tee -a "$LOG"; }
fail() { local secs=$(( $(date +%s) - START )); local msg="$1"; [ "${RUN_TIMED_OUT:-}" = 1 ] && msg="Build stopped: the build step reached its time limit of $(( ${BUILD_STEP_LIMIT:-900} / 60 )) minutes."; say "FAILED: $msg"; set -- "$msg"; post "failed" "\"error\":$(printf '%s' "$1" | json),\"durationSeconds\":$secs"; exit 1; }
run() { # run <phase> <command...>  (output appended to the log; returns the command's exit code)
  say "$1"
  # the build step has a time limit (BUILD_STEP_LIMIT, default 15 min); install keeps its own retries
  local rc
  if [[ "$1" == build:* ]]; then
    timeout "${BUILD_STEP_LIMIT:-900}" bash -c "$2" 2>&1 | scrub | tail -c 200000 >> "$LOG"; rc=${PIPESTATUS[0]}
    if [ "$rc" = 124 ]; then RUN_TIMED_OUT=1; echo "Build stopped: time limit reached." >> "$LOG"; fi
  else
    bash -c "$2" 2>&1 | scrub | tail -c 200000 >> "$LOG"; rc=${PIPESTATUS[0]}
  fi
  return $rc
}

# Spot interruption watcher: on reclaim the backend re-queues the build on on-demand Fargate.
( while true; do
    if [ -n "${ECS_CONTAINER_METADATA_URI_V4:-}" ]; then
      curl -s --max-time 3 "${ECS_CONTAINER_METADATA_URI_V4}/task" 2>/dev/null | grep -q '"DesiredStatus":"STOPPED"' && { post "interrupted"; exit 0; }
    fi
    sleep 5
  done ) &
WATCHER=$!
trap 'kill $WATCHER 2>/dev/null || true' EXIT

post "cloning"
WORK=/tmp/build && rm -rf "$WORK" && mkdir -p "$WORK" && cd "$WORK"
CLONE_URL="$GIT_URL"
if [ -n "${GIT_TOKEN:-}" ]; then
  if [ "${GIT_PROVIDER:-github}" = "gitlab" ]; then CLONE_URL=$(echo "$GIT_URL" | sed "s#https://#https://oauth2:${GIT_TOKEN}@#")
  else CLONE_URL=$(echo "$GIT_URL" | sed "s#https://#https://x-access-token:${GIT_TOKEN}@#"); fi
fi
if [ -n "${ROOT_DIR:-}" ] && [ "${ROOT_DIR}" != "." ]; then
  # Sparse clone: only the project folder. Other folders' tsconfig/package files would confuse the build tools.
  run "git clone ${GIT_URL} (${GIT_BRANCH:-main}, folder ${ROOT_DIR})" "git clone --depth 1 --filter=blob:none --no-checkout --branch '${GIT_BRANCH:-main}' '$CLONE_URL' repo && cd repo && git sparse-checkout set --no-cone '/${ROOT_DIR}/' && git checkout" || fail "git clone failed (branch ${GIT_BRANCH:-main} or folder ${ROOT_DIR} missing, or GenofX has no access to the repo)"
else
  run "git clone ${GIT_URL} (${GIT_BRANCH:-main})" "git clone --depth 1 --branch '${GIT_BRANCH:-main}' '$CLONE_URL' repo" || fail "git clone failed (branch ${GIT_BRANCH:-main} missing, or GenofX has no access to the repo)"
fi
cd repo
SHA=$(git rev-parse --short HEAD 2>/dev/null || echo "")
say "commit ${SHA}"
if [ -n "${ROOT_DIR:-}" ] && [ "${ROOT_DIR}" != "." ]; then cd "$ROOT_DIR" 2>/dev/null || fail "root folder '${ROOT_DIR}' not found in the repository"; fi
# Node for this build: NODE_VERSION (20 or 22), else the project's engines.node, else 22 (current LTS). Astro 5+ needs 22.
WANT="${NODE_CHOICE:-}"
if [ -z "$WANT" ] && [ -f package.json ]; then WANT=$(node -e 'try{const m=String((require("./package.json").engines||{}).node||"").match(/[0-9]+/);process.stdout.write(m?m[0]:"")}catch(e){}' 2>/dev/null); fi
case "$WANT" in 20) ;; *) WANT=22 ;; esac
if [ "$WANT" = "22" ]; then export PATH="/opt/node22/bin:$PATH"; fi
say "build node: $(node --version) (want $WANT; node22 present: $(test -x /opt/node22/bin/node && echo yes || echo no))"

post "installing" "\"commit\":\"$SHA\""
# Build tools (vite, typescript, esbuild...) live in devDependencies: always install them, whatever NODE_ENV says.
export npm_config_production=false NPM_CONFIG_INCLUDE=dev
unset NODE_ENV
# Build-time env of the target (e.g. VITE_API_URL = the deployed backend's URL, set by the deploy planner).
# Keys are validated and values single-quote escaped, so a value can never run as shell code.
if [ -n "${BUILD_ENV_JSON:-}" ]; then
  eval "$(node -e 'const e=JSON.parse(process.env.BUILD_ENV_JSON||"{}");for(const[k,v]of Object.entries(e)){if(/^[A-Z_][A-Z0-9_]{0,80}$/.test(k))console.log("export "+k+"=\x27"+String(v).replace(/\x27/g,"\x27\\\x27\x27")+"\x27")}')"
  say "build env: $(node -e 'console.log(Object.keys(JSON.parse(process.env.BUILD_ENV_JSON||"{}")).join(", "))')"
fi
if [ -f package.json ]; then
  NPM_OPTS="--no-audit --no-fund --fetch-timeout=60000 --fetch-retries=5 --fetch-retry-maxtimeout=20000"
  DEFAULT_INSTALL="timeout 1200 bash -c 'npm ci $NPM_OPTS || npm install $NPM_OPTS || npm install --legacy-peer-deps $NPM_OPTS'"
  run "install: ${INSTALL_COMMAND:-npm ci}" "${INSTALL_COMMAND:-$DEFAULT_INSTALL}" || fail "dependency install failed or timed out (see log)"
fi

MODE="${BUILD_MODE:-static}"
# auto: a wrangler config at the root means a Worker project; otherwise a single-file function (unchanged behaviour)
if [ "$MODE" = "auto" ]; then if [ -f wrangler.toml ] || [ -f wrangler.jsonc ] || [ -f wrangler.json ]; then MODE=worker; else MODE=function; fi; fi
say "build mode: $MODE"
OUT=/tmp/artifact; rm -rf "$OUT"; mkdir -p "$OUT"
if [ "$MODE" = "worker" ]; then
  # Worker project: wrangler config -> build -> bundle main -> copy assets. Outputs worker.js (+ assets/, worker.json).
  post "building"
  CFG_OK=/tmp/worker-config.json
  node /usr/local/lib/genofx/resolve-worker-config.js > "$CFG_OK" || fail "wrangler config could not be read (see log)"
  jget() { node -p "(JSON.parse(require('fs').readFileSync('$CFG_OK','utf8')).$1) || ''"; }
  WMAIN="$(jget main)"; WBUILD="$(jget build_command)"; ADIR="$(node -p "(JSON.parse(require('fs').readFileSync('$CFG_OK','utf8')).assets||{}).directory || ''")"
  if [ -n "$WBUILD" ]; then run "build: $WBUILD" "$WBUILD" || fail "build failed (see log)"
  elif [ -f package.json ] && grep -q '"build"' package.json; then run "build: npm run build" "npm run build" || fail "build failed (see log)"; fi
  # The build may emit its own deploy config (vite + @cloudflare/vite-plugin writes dist/<name>/wrangler.json). That is what
  # `wrangler deploy` uses, so it wins over the source config.
  GENDIR=""
  for d in dist/*/; do if [ -f "$d/wrangler.json" ] || [ -f "$d/wrangler.jsonc" ]; then GENDIR="${d%/}"; break; fi; done
  if [ -n "$GENDIR" ]; then
    say "using build-generated config: $GENDIR/"
    say "generated wrangler.json: $(head -c 1200 "$GENDIR/wrangler.json")"
    node /usr/local/lib/genofx/resolve-worker-config.js "$GENDIR" > "$CFG_OK" || fail "build-generated wrangler config could not be read (see log)"
    WMAIN="$(jget main)"; ADIR="$(node -p "(JSON.parse(require('fs').readFileSync('$CFG_OK','utf8')).assets||{}).directory || ''")"
  fi
  [ -f "$WMAIN" ] || fail "worker entry '$WMAIN' not found after the build"
  run "bundle $WMAIN -> worker.js" "npx --yes esbuild@0.24.0 '$WMAIN' --bundle --format=esm --platform=node --target=es2022 --conditions=workerd,worker,browser --outfile='$OUT/worker.js' --log-level=warning" || fail "bundling failed (see log)"
  if [ -n "$ADIR" ]; then
    [ -d "$ADIR" ] || fail "assets directory '$ADIR' not found after the build"
    mkdir -p "$OUT/assets"; ( cd "$ADIR" && tar -cf - . ) | ( cd "$OUT/assets" && tar -xf - )
  fi
  cp "$CFG_OK" "$OUT/worker.json"
  # D1 migrations (wrangler convention: ./migrations/*.sql) travel with the build and are applied at deploy
  if ls migrations/*.sql >/dev/null 2>&1; then mkdir -p "$OUT/migrations" && cp migrations/*.sql "$OUT/migrations/"; fi
elif [ "$MODE" = "function" ]; then
  post "building"
  ENTRY="${FUNCTION_ENTRY:-}"
  if [ -z "$ENTRY" ]; then for c in index.js index.mjs index.ts handler.js handler.ts src/index.js src/index.ts src/handler.js src/handler.ts worker.js worker.mjs worker.ts server.js server.ts src/server.js src/server.ts src/worker.js src/worker.ts; do [ -f "$c" ] && ENTRY="$c" && break; done; fi
  # no common name: the entry the project names in its deploy/dev script (same rule as a Worker project)
  if [ -z "$ENTRY" ]; then ENTRY=$(node /usr/local/lib/genofx/resolve-worker-config.js --entry 2>/dev/null || true); fi
  if [ -z "$ENTRY" ]; then for c in main.py app.py handler.py index.py src/main.py src/app.py; do [ -f "$c" ] && ENTRY="$c" && break; done; fi
  [ -n "$ENTRY" ] && [ -f "$ENTRY" ] || fail "no function entry file found (add index.js, handler.js, or main.py)"
  if [[ "$ENTRY" == *.py ]]; then
    # Python function: requirements.txt installed for the Lambda Python runtime (cp312 linux wheels first; pure-Python
    # packages fall back to a plain install); the source and the packages go into the artifact; the backend zips them.
    say "python function: $ENTRY"
    if [ -f requirements.txt ]; then
      run "pip: requirements.txt for python3.12 (linux wheels)" "pip3 install --break-system-packages --quiet --no-cache-dir -r requirements.txt --target '$OUT' --platform manylinux2014_x86_64 --implementation cp --python-version 3.12 --only-binary=:all:" \
        || run "pip: requirements.txt (pure Python)" "pip3 install --break-system-packages --quiet --no-cache-dir -r requirements.txt --target '$OUT'" \
        || fail "installing requirements.txt failed (see log). Packages with compiled parts need a linux wheel for python 3.12."
    fi
    run "copy the function source" "tar --exclude=.git --exclude=node_modules --exclude=__pycache__ --exclude='.env' --exclude='.env.*' --exclude='*.pem' --exclude='*.key' -cf - . | ( cd '$OUT' && tar -xf - )" || fail "copying the source failed"
    printf '{"runtime":"python3.12","entry":"%s"}\n' "$ENTRY" > "$OUT/genofx_python.json"
    # nothing else for the function build: the backend packs and deploys the artifact
  else
  if [ -f package.json ] && grep -q '"build"' package.json && [ -n "${BUILD_COMMAND:-}" ]; then run "build: ${BUILD_COMMAND}" "${BUILD_COMMAND}" || fail "build failed (see log)"; fi
  # A module with a default export (Workers style: export default { fetch }, a Hono app, or a plain (request, bindings)
  # function) is wrapped as the handler the Functions runtime calls. A fetch handler gets a Web Request and returns a plain
  # response; a plain function is called unchanged. A module with its own handler export is used as it is.
  if grep -Eq 'export[[:space:]]+default' "$ENTRY" && ! grep -Eq 'exports\.handler|export[[:space:]]+(async[[:space:]]+)?function[[:space:]]+handler|export[[:space:]]+const[[:space:]]+handler' "$ENTRY"; then
    say "default-export module: wrapping for the Functions runtime (fetch handler or plain function)"
    MOD="./${ENTRY%.*}"
    cat > __genofx_workers_entry.mjs <<'WRAP'
import worker from "__MOD__";
const ctx = { waitUntil() {}, passThroughOnException() {} };
export default async function genofxModule(request, bindings) {
  const env = (bindings && bindings.env) || {};
  if (!worker || typeof worker.fetch !== 'function') {
    if (typeof worker === 'function') return await worker(request, bindings);
    throw new Error('the default export is neither a function nor an object with fetch');
  }
  const headers = request.headers || {};
  const host = headers.host || headers['x-forwarded-host'] || 'localhost';
  const method = request.method || 'GET';
  const init = { method, headers };
  if (!['GET', 'HEAD'].includes(method) && request.body != null) init.body = request.body;
  const query = request.query && Object.keys(request.query).length ? '?' + new URLSearchParams(request.query).toString() : '';
  const res = await worker.fetch(new Request('https://' + host + (request.url || '/') + query, init), env, ctx);
  const out = {};
  res.headers.forEach((v, k) => { out[k] = v; });
  return { statusCode: res.status, headers: out, body: await res.text() };
}
WRAP
    sed -i "s#__MOD__#$MOD#" __genofx_workers_entry.mjs
    ENTRY="__genofx_workers_entry.mjs"
  fi
  run "bundle ${ENTRY} (+ npm dependencies) -> bundle.js" "npx --yes esbuild@0.24.0 '$ENTRY' --bundle --platform=node --target=node20 --format=iife --global-name=__genofxBundle --outfile='$OUT/bundle.js' --log-level=warning" || fail "bundling failed (see log)"
  fi
else
  if [ -f package.json ] && [ -n "${BUILD_COMMAND:-}" ]; then
    post "building"
    run "build: ${BUILD_COMMAND}" "${BUILD_COMMAND}" || fail "build failed (see log)"
  fi
  # A page that loads source files (a dev index.html: <script src="/src/main.jsx">) stays blank in a browser.
  # When the repository can build it and no build command was given, build it; the output is the build's folder.
  if [ -f package.json ] && [ -z "${BUILD_COMMAND:-}" ] && grep -q '"build"[[:space:]]*:' package.json && grep -qiE 'src="[^"]+\.(jsx|tsx|ts|vue|svelte)"' index.html 2>/dev/null; then
    post "building"
    say "index.html loads source files: running npm run build"
    run "build: npm run build" "npm run build" || fail "build failed (see log)"
    if [ -z "${OUTPUT_DIR:-}" ] || [ "${OUTPUT_DIR}" = "." ]; then OUTPUT_DIR=dist; fi
  fi
  # the output folder is the repository root ('.') but the root page still loads source files: the build wrote its
  # output elsewhere. Serve that folder (dist, then build) instead of publishing the source.
  if { [ -z "${OUTPUT_DIR:-}" ] || [ "${OUTPUT_DIR}" = "." ]; } && grep -qiE 'src="[^"]+\.(jsx|tsx|ts|vue|svelte)"' index.html 2>/dev/null; then
    for d in dist build out public; do if [ -f "$d/index.html" ]; then say "output: $d (the root page loads source files)"; OUTPUT_DIR="$d"; break; fi; done
  fi
  # wrangler (Pages): the config gives the output folder (pages_build_output_dir) when the form left it unset,
  # and its D1 bindings and migrations are applied by the backend before the site goes live.
  GENOFX_CFG=""
  if [ -f wrangler.toml ] || [ -f wrangler.jsonc ] || [ -f wrangler.json ]; then
    if GENOFX_PAGES=1 node /usr/local/lib/genofx/resolve-worker-config.js > /tmp/pages-config.json 2>/tmp/pages-config.err; then
      GENOFX_CFG=/tmp/pages-config.json
      PBO=$(node -p "JSON.parse(require('fs').readFileSync('/tmp/pages-config.json','utf8')).pages_build_output_dir || ''")
      if [ -n "$PBO" ] && { [ -z "${OUTPUT_DIR:-}" ] || [ "${OUTPUT_DIR}" = "." ]; }; then OUTPUT_DIR="$PBO"; say "output folder from wrangler: $PBO"; fi
    else
      say "wrangler config not read by the runner: $(head -c 200 /tmp/pages-config.err)"
    fi
  fi
  SRC="${OUTPUT_DIR:-dist}"; [ -z "$SRC" ] && SRC="."
  [ -d "$SRC" ] || fail "output folder '$SRC' not found after the build"
  [ -n "$(ls -A "$SRC" 2>/dev/null)" ] || fail "output folder '$SRC' is empty"
  ( cd "$SRC" && tar --exclude=node_modules --exclude=.git --exclude=.github --exclude='.env' --exclude='.env.*' --exclude='.dev.vars' --exclude='.npmrc' --exclude='.netrc' --exclude='*.pem' --exclude='*.key' --exclude='id_rsa*' --exclude='id_ed25519*' -cf - . ) | ( cd "$OUT" && tar -xf - )
  # Pages functions: a functions/ folder in the repository is the site's /api/* (Cloudflare Pages convention).
  # The generator writes a router module; esbuild bundles it into __genofx/pages-functions/worker.js, which the
  # backend deploys as the site's edge function. Never published (it sits in the private __genofx folder).
  if [ -z "$GENOFX_CFG" ] && [ -d functions ] && [ -n "$(find functions -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.ts' \) ! -name '_*' 2>/dev/null | head -1)" ]; then
    mkdir -p "$OUT/__genofx/pages-functions"
    node /usr/local/lib/genofx/pages-functions.js functions ./__genofx_pages_entry.mjs > /tmp/pages-functions.log 2>&1 || fail "functions/ folder could not be read (see log)"
    say "functions/: $(grep -c '<-' /tmp/pages-functions.log) route(s)"
    run "bundle functions/ -> worker" "npx --yes esbuild@0.24.0 ./__genofx_pages_entry.mjs --bundle --format=esm --platform=neutral --target=es2022 --outfile='$OUT/__genofx/pages-functions/worker.js'" || fail "functions/ did not bundle (see log)"
    echo '{"bindings":{}}' > "$OUT/__genofx/pages-functions/worker.json"
    rm -f ./__genofx_pages_entry.mjs
  fi
  # migrations travel in the private __genofx folder: the backend applies them and never publishes that folder
  if [ -n "$GENOFX_CFG" ]; then
    MD=$(node -p "((JSON.parse(require('fs').readFileSync('/tmp/pages-config.json','utf8')).bindings||{}).d1||[{}])[0].migrations_dir || 'migrations'")
    # the config always travels (the backend creates the databases it names); migrations only when the repo has them
    mkdir -p "$OUT/__genofx" && cp /tmp/pages-config.json "$OUT/__genofx/config.json"
    if ls "$MD"/*.sql >/dev/null 2>&1; then
      mkdir -p "$OUT/__genofx/migrations" && cp "$MD"/*.sql "$OUT/__genofx/migrations/"
      say "migrations: $(ls "$MD"/*.sql | wc -l | tr -d ' ') file(s) for the D1 database"
    fi
  fi
fi

post "uploading"
# One tarball to a presigned URL: the container never holds storage credentials.
( cd "$OUT" && tar -cf /tmp/artifact.tar . ) || fail "packing the artifact failed"
run "upload artifact ($(du -h /tmp/artifact.tar | cut -f1))" "curl -sS --fail --max-time 600 -X PUT -H 'Content-Type: application/x-tar' --upload-file /tmp/artifact.tar \"\$ARTIFACT_PUT_URL\" -o /dev/null" || fail "artifact upload failed"
SIZE=$(du -sb "$OUT" 2>/dev/null | cut -f1 || echo 0)
FILES=$(find "$OUT" -type f | wc -l | tr -d ' ')
SECS=$(( $(date +%s) - START ))
say "done: ${FILES} files, ${SIZE} bytes in ${SECS}s"
post "success" "\"durationSeconds\":$SECS,\"artifactSizeBytes\":$SIZE,\"fileCount\":$FILES,\"commit\":\"$SHA\""
