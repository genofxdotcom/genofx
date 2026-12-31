# Builder agent v2

How the AI Builder agent works after this change, why the old one produced a 942-byte `index.html`, and the plan for the
larger architectural moves (Durable Objects, execution sandbox, RAG). Everything marked **measured** comes from real runs
or real data in this repo's tests/benchmarks; everything marked **inference** is reasoning, not a measurement.

## 1. Why the old agent was bad (measured)

The failing request — a Postiz-class social media platform — produced, with the production configuration:

| | result |
|---|---|
| model | `llama-3.3-70b-instruct-fp8-fast` (not DeepSeek) |
| output | `index.html` 890 B + `styles.css` 1.6 KB + one 448 B function (**2,967 bytes**, 6 tool calls) |
| final message | "Done." |

Root causes, each reproduced:

1. **Wrong model for the job.** `ai_task_models` routes *every* code task (`plan`, `code_generate`, `code_extend`,
   `code_debug`) to Llama 3.3 70B fp8-fast — a 24,000-token window, no reasoning, and a higher output price
   ($2.253/M) than DeepSeek V4.1 Flash ($1.20/M). Comments in `intentRouter.js` say "escalates to deepseek-v4-flash";
   the code assigns Llama in every branch. The `code_generate` row was last changed on 2026-11-10 (**inference**: a
   workaround for cause 2).
2. **`max_tokens: 4096` makes reasoning models return nothing.** DeepSeek spends the whole cap on hidden reasoning:
   probe with the production prompt -> 4096 completion tokens, 0 text, 0 tool calls. The loop reads "no tool call" as
   "finished". With 16000 the same call returns a valid 10 KB tool call.
3. **The loop stops when the model stops.** No comparison with what was asked. Llama wrote a skeleton and ended.
4. **The prompt forbids planning and prefers static HTML.** "Your VERY FIRST message MUST be a tool call", "never write
   prose before tool calls", "Default to plain HTML", "for production-grade sites, prefer plain HTML".
5. **Tools cannot do engineering.** `create_page` only overwrites whole files; `read_project` returned file *names*, never
   contents; no edit, no read. On follow-ups the model could not see its own code.
6. **Publishing cannot ship a bundler project** (`publish_site` / `publish-from-project` upload raw files, no build), so
   static HTML was the only thing the platform could publish. This silently shaped the prompt.
7. **Truncated tool JSON was executed as `{}`**; tool results were sliced mid-JSON; the 24K window filled with code that
   lives inside old tool calls.
8. **Users never saw why it stopped**: `notice` events were emitted by the backend and dropped by the UI.

Not the cause: prompt size. First-call input is ~5.7K tokens; the 18-25K stored in `ai_messages` is the sum over steps.

## 2. What changed

`backend/services/agent/` (pure modules; nothing imports Express):

| file | role |
|---|---|
| `prompts.js` | the single builder/planner prompt registry (1.3K tokens, was ~2.8K), `REGISTRY` of every other product prompt |
| `planner.js` | one structured call -> validated plan (files / functions / collections / secrets / acceptance); `coverage()` = the definition of "done" |
| `loop.js` | `runAgentLoop`: gate vs plan, reasoning-safe budgets, bad-JSON handling, progressive compaction, redundant-read guard, wrap-up, factual report |
| `projectFs.js` | `ProjectFS` interface + Postgres implementation - **the migration seam** |
| `fileTools.js` | `list_files`, `read_file`, `edit_file` (exact-match, compare-and-swap), `delete_file` |
| `index.js` | `runBuilderTurn`: plan -> loop; function mirroring; per-slug billing |

Other changes: `routes/aiRoutes.js` (v2 branch, kill-switch, SSE heartbeat, per-slug billing), `services/projectKind.js`
(`needsBuild`), `routes/pagesRoutes.js` (`/publish-built`, 409 guard, the publish fixes below), frontend (plan card, notices,
progress, browser-build publish).

Bugs found and fixed on the way (all pre-existing): `/pages/publish-from-project` always returned 500 after uploading
(`ON CONFLICT (user_id, slug)` but the table is unique on `slug`); both publish paths allowed **taking over another
account's slug**; v1 sliced tool-result JSON in half.

## 3. Operating it

v2 is **inert until you enable it**: it needs the `agent_plan` / `agent_build` rows in `ai_task_models`.

```
psql -f backend/scripts/agent-v2-enable.sql                                    # enable
DELETE FROM ai_task_models WHERE task_slug IN ('agent_plan','agent_build');    # instant rollback
AGENT_V2=0                                                                     # env kill-switch;  {"agent":"v1"} per request
UPDATE ai_task_models SET model_id=..., cost_per_1m_in=..., cost_per_1m_out=... WHERE task_slug='agent_build';   # change model (<= 5 min)
```

v1 still serves `deploy` projects and any case where v2 is unavailable. Planner and builder are billed under their own slugs.

Limits (route): paid 45 steps / 13 min, free 22 steps / 6 min. A build that hits a limit says so ("Not finished ... send
*continue*") instead of ending with "Done.".

## 4. Decisions

### Durable Objects - yes as the target, not as the fix
Quality came from model + prompt + loop + tools; none of that needs a DO. A DO (Cloudflare Agents SDK: SQLite state,
hibernating WebSockets, schedules) fixes *different* problems, and they are real:
- a run is tied to one HTTP request - closing the tab ends it (partial work is now persisted, but cannot be continued);
- file writes race (we use compare-and-swap; a single-writer DO removes the whole class);
- no live multi-tab streaming, no resumable runs.

Costs/risks: tools (functions on Lambda, R2 collections, Postgres billing/secrets) become HTTP calls from the DO to
`api.genofx.com`; SQLite values max 2 MB (files are capped at 300 KB; binary assets go to R2); duration billing while a
loop awaits the model; in-memory state is lost on eviction and code updates are deferred up to 5 minutes.

**Why it is now cheap to do:** the loop is a pure function with injected `callModel / executeTool / emit / listFiles`, and
files go through `ProjectFS`. The move is: implement `DoProjectFS` (same five methods), host `runBuilderTurn` in an Agent
class, stream over WebSocket, keep Postgres as a read-only mirror for publish/hosting during the transition.

### "Why can't it run a React server or commands?"
There was no tool for it, and the preview lives in the user's browser where the server cannot see it. Two real options:
1. **Client-bridged** (cheap, next): the browser already runs WebContainer; send build/run errors from the preview back to
   the agent as tool results. Needs the tab open; no new infrastructure.
2. **Server sandbox** (Cloudflare Sandbox SDK 1.0 / Containers, GA): a real `run_command` tool in a per-project sandbox.
   Files there are ephemeral unless snapshotted; the model reads command output, so treat it as untrusted input. New
   vendor surface and cost - a product decision, not a refactor.

### What the preview can render
Anything that runs with `npm install && npm run dev` inside WebContainer (Node only: Vite/React/Vue/Svelte/Astro, Node dev
servers) or plain static HTML. Not Go/Python/Rust servers. Projects with no detectable frontend open on the CI/CD Map.
**Licensing:** I did not verify StackBlitz's commercial terms for the WebContainer API at your scale - check before relying on it.

### Single vs multiple agents
The five "agents" in the UI are mascots mapped from tool names - presentation, not separate LLMs. v2 is one planner call +
one tool loop with a deterministic gate (orchestrator-workers-lite). Add LLM agents only where a measurement demands it;
the first candidate is an **evaluator** that runs the build (needs option 1 above) and feeds errors back.

### RAG
Not yet. The only context inputs are the plan, the file list and `PLATFORM_FACTS` (~1.3K tokens); retrieval would add
latency for nothing. Add, in this order: (1) `search_code` (grep over `ProjectFS`) when projects outgrow the window;
(2) a vector index (Vectorize / AI Search) behind it only when docs/templates exceed ~10K tokens.

### Frontend = frontend, services = functions
Encoded as a rule in `PLATFORM_FACTS`: the frontend holds no secrets or bindings; every database / email / secret /
third-party call is a function; the frontend calls the exact `url` returned by `create_function` (written to
`src/config.js`). Function code is **mirrored** into `functions/<name>.js` so the agent can read and edit it, and editing
that file redeploys the function. Static publish **excludes `functions/`** so backend source is never served publicly.

### Models (all on the failing request)
| model | context | result |
|---|---|---|
| Llama 3.3 70B fp8-fast (production today) | 24K | v1 pipeline: 3 files, 2,967 B |
| DeepSeek V4.1 Flash | 1M | v1 pipeline: 100 KB backend-heavy, 3 unparseable tool calls; **v2 pipeline: see section 8** |
| Kimi K2.7 Code | 262K | v1 pipeline: 56 KB, 0 bad calls, ~2x slower |
| GLM 5.3 Flash, DeepSeek V4 Pro | 1M | **Workers AI 3046 request timeout** on a non-streamed 16K-token call |

Default: DeepSeek V4.1 Flash for both steps. Pro/GLM need streaming (Phase 2) before they are usable.

## 5. Phases

| phase | scope | go/no-go |
|---|---|---|
| **1 (this change)** | v2 agent, file tools, planner, gate, honest report, browser-build publish, guards. Dark launch. | tests green; enable; watch cost + completion rate |
| 2 | stream model output (token progress, enables Pro/GLM, avoids 3046); client-bridged build errors -> agent (evaluator); `search_code` | v2 default for 2+ weeks without rollback |
| 3 | `BuilderAgent` Durable Object + `DoProjectFS` + WebSocket; resumable runs; per-project `runtime` flag, lazy migration, Postgres mirror | Phase 2 stable; load-test DO duration cost |
| 4 | Server sandbox `run_command` (decision), RAG if measured need | product + cost sign-off |

## 6. Known limits and risks

- **Cost.** One full build used ~2.3M input + ~90K output tokens (~$0.80 at list price, before prompt-cache discounts;
  Workers AI lists a cheaper cached rate and the prefix is append-only, so real cost is lower - not measured). Only
  advertiser accounts are token-billed today; **everyone else is "free" and costs the platform**. Free is capped at
  22 steps / 6 min; decide whether to charge.
- **Latency.** A full build takes ~9-12 min (~19 s per step, sequential). Heartbeats keep SSE alive; I could not verify the
  Lightsail/Cloudflare idle timeouts end to end.
- A build can end "Not finished"; the user continues with a follow-up. `ctxBudgetTokens` (90K) controls when old file
  bodies are compacted - lower it to cut cost, at the price of re-reads.
- The agent does not execute the code it writes until Phase 2; correctness rests on the model plus the browser preview's
  existing build-error feedback.
- Browser build uses the shared WebContainer; the first publish installs dependencies (slow). Output is capped at 7 MB / 800 files.
- Not verified here: the browser-build publish flow end to end (needs a logged-in browser running WebContainer).

## 7. Verification

`node backend/scripts/<name>.js`: `test-agent-loop` (53), `test-agent-fs` (36, real DB), `test-agent-turn` (21, real DB),
`test-agent-route` (15, real route), `test-publish-built` (21, real route + DB). Real-model benchmarks: `agent-bench.js`
(old pipeline), `agent-bench-v2.js` (new pipeline; files written for real, service side effects stubbed).

## 8. Before / after on the failing request (measured, real model)

Same request ("Postiz-class social media platform"), real Workers AI, files written for real via `ProjectFS`, service side
effects (deploying functions, creating collections) stubbed.

| | v1 pipeline + Llama 3.3 (production today) | v2 pipeline + DeepSeek V4.1 Flash |
|---|---|---|
| stop reason | model stopped by itself | `model_done` after plan coverage 39/39 |
| files / bytes | 3 / 2,967 | **39 / 227,864** |
| frontend | static `index.html` + CSS | React + Vite: ~16 components, `src/lib/*`, auth, calendar, composer, media uploader |
| backend | 1 function (448 B) | 6 functions (5-10 KB each) + 5 collections, kept in sync with their files |
| tool calls | 6 | 85 (35 create_page, 26 edit_file, 3 read_file) |
| wall time | 89 s | 731 s (36 model calls) |
| tokens in / out | 44K / 1.2K | 2.09M / 100K (+ planner 1K / 3.7K) |

Earlier v2 runs, kept because they shaped the design: run 1 rebuilt every function because they were invisible to
`list_files` (-> function mirroring); run 2 spent 42 of 40+ steps re-reading files after compaction stubbed them (->
progressive, budget-triggered compaction + redundant-read guard + prompt rule); run 3 hit a database error during a
concurrent test run (-> not a code defect); run 4 completed the plan but kept verifying until the deadline (-> wrap-up).

Reproduce: `node backend/scripts/agent-bench-v2.js --build @cf/deepseek-ai/deepseek-v4.1-flash-1017` (about 12 minutes,
roughly $0.80 at list price).
