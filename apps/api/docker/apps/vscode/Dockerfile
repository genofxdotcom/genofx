# GenofX Cloud OS — VS Code (code-server)
# Web-native IDE. No VNC needed — runs directly in browser.
# Size: ~500MB | RAM: 512MB | Boot: 3-5s
#
# Based on code-server (https://github.com/coder/code-server)
# Includes: Node.js, Python, Git, common extensions

FROM codercom/code-server:latest

USER root

# Install common development tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    curl \
    wget \
    python3 \
    python3-pip \
    nodejs \
    npm \
    build-essential \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Install AWS CLI for S3 file sync
RUN curl "https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip" -o "awscliv2.zip" \
    && unzip awscliv2.zip && ./aws/install && rm -rf awscliv2.zip aws/

# Create workspace directory
RUN mkdir -p /home/coder/workspace && chown -R coder:coder /home/coder/workspace

# Bootstrap script: sync user files from S3 before starting
COPY entrypoint.sh /usr/local/bin/genofx-entrypoint.sh
RUN chmod +x /usr/local/bin/genofx-entrypoint.sh

USER coder

# Pre-install popular extensions
RUN code-server --install-extension ms-python.python 2>/dev/null || true
RUN code-server --install-extension bradlc.vscode-tailwindcss 2>/dev/null || true

ENV PASSWORD=""
ENV HASHED_PASSWORD=""

EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/genofx-entrypoint.sh"]
