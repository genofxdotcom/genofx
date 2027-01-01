# GenofX Fargate build runner — clones a repo, builds it, uploads artifact to R2.
# Small, fast cold-start image. Node 20 base + git + awscli (S3-compatible R2 upload).
FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      git ca-certificates curl unzip xz-utils python3 python3-pip \
    && rm -rf /var/lib/apt/lists/*

# Node 22 LTS next to the Node 20 base: projects that need 22 (Astro 5+, newer Vite) choose it with NODE_VERSION=22 (or by engines).
RUN curl -fsSL https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-x64.tar.xz -o /tmp/node22.tar.xz \
    && mkdir -p /opt/node22 && tar -xJf /tmp/node22.tar.xz -C /opt/node22 --strip-components=1 && rm /tmp/node22.tar.xz \
    && /opt/node22/bin/node --version

# awscli v2 for R2 (S3-compatible) uploads
RUN curl -s "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o /tmp/awscli.zip \
    && unzip -q /tmp/awscli.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/awscli.zip

RUN mkdir -p /usr/local/lib/genofx
COPY wranglerParser.js resolve-worker-config.js pages-functions.js /usr/local/lib/genofx/
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# No long-running process — the task runs the build then exits (ephemeral, zero idle cost).
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]

# Build trigger: 2026-11-11 (static + function modes, streamed logs)
