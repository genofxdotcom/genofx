# GenofX Cloud OS — Terminal (ttyd)
# Web-native terminal. No VNC needed — runs directly in browser.
# Size: ~150MB | RAM: 256MB | Boot: 2-3s
#
# Based on ttyd (https://github.com/tsl0922/ttyd) — terminal over HTTP/WebSocket

FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ttyd \
    bash \
    curl \
    wget \
    git \
    python3 \
    python3-pip \
    nodejs \
    npm \
    htop \
    nano \
    vim \
    neofetch \
    awscli \
    sudo \
    ca-certificates \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Create user
RUN useradd -m -s /bin/bash genofx && echo "genofx ALL=(ALL) NOPASSWD:ALL" >> /etc/sudoers.d/genofx

COPY entrypoint.sh /usr/local/bin/genofx-entrypoint.sh
RUN chmod +x /usr/local/bin/genofx-entrypoint.sh

USER genofx
WORKDIR /home/genofx

EXPOSE 7681

ENTRYPOINT ["/usr/local/bin/genofx-entrypoint.sh"]
