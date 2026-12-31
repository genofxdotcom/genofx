# GenofX Cloud OS — Ubuntu 22.04 + XFCE + noVNC
# This is the base image for all Cosmo instances.
# User data is NOT stored in this image — it's synced from/to S3 at runtime.
#
# Architecture: linux/arm64 (Fargate Spot ARM for cost optimization)
# Size target: < 2GB compressed
#
# Build:   docker build --platform linux/arm64 -t genofx-cloud-os:latest .
# Push:    docker tag genofx-cloud-os:latest <ECR_URI>:latest && docker push <ECR_URI>:latest

FROM ubuntu:22.04

# Prevent interactive prompts during apt install
ENV DEBIAN_FRONTEND=noninteractive
ENV TZ=UTC

# ─── System packages ──────────────────────────────────────────────────────────
RUN apt-get update && apt-get install -y --no-install-recommends \
    # Desktop environment
    xfce4 \
    xfce4-terminal \
    xfce4-goodies \
    dbus-x11 \
    # VNC + noVNC for browser streaming
    tigervnc-standalone-server \
    tigervnc-common \
    novnc \
    websockify \
    # Utilities
    curl \
    wget \
    git \
    unzip \
    sudo \
    nano \
    htop \
    neofetch \
    ca-certificates \
    locales \
    # Audio (PulseAudio for apps that need it)
    pulseaudio \
    # Python (for scripting)
    python3 \
    python3-pip \
    # AWS CLI for S3 sync
    awscli \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# ─── Locale ───────────────────────────────────────────────────────────────────
RUN locale-gen en_US.UTF-8
ENV LANG=en_US.UTF-8
ENV LANGUAGE=en_US:en
ENV LC_ALL=en_US.UTF-8

# ─── Create genofx user ──────────────────────────────────────────────────────
RUN useradd -m -s /bin/bash -G sudo genofx \
    && echo "genofx ALL=(ALL) NOPASSWD:ALL" >> /etc/sudoers.d/genofx

# ─── Shared Software Pool (pre-installed for all users) ──────────────────────
# These are shared — installing once serves all users (1:5 ratio)
RUN apt-get update && apt-get install -y --no-install-recommends \
    # Creative
    gimp \
    inkscape \
    # Office
    libreoffice-calc \
    libreoffice-writer \
    libreoffice-impress \
    # Media
    vlc \
    audacity \
    # Development
    nodejs \
    npm \
    # Browser
    firefox \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# ─── GenofX Branding ─────────────────────────────────────────────────────────
COPY branding/wallpaper.png /usr/share/backgrounds/genofx-wallpaper.png
COPY branding/xfce4/ /etc/xdg/xfce4/

# ─── noVNC Configuration ─────────────────────────────────────────────────────
# VNC runs on :1 (port 5901), websockify proxies to 6080 for browser access
ENV DISPLAY=:1
ENV VNC_PORT=5901
ENV NOVNC_PORT=6080
ENV VNC_RESOLUTION=1920x1080
ENV VNC_DEPTH=24

# ─── Bootstrap & Shutdown Scripts ─────────────────────────────────────────────
COPY scripts/genofx-bootstrap.sh /usr/local/bin/genofx-bootstrap
COPY scripts/genofx-shutdown.sh /usr/local/bin/genofx-shutdown
COPY scripts/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/genofx-bootstrap /usr/local/bin/genofx-shutdown /usr/local/bin/entrypoint.sh

# ─── Environment Variables (set at runtime by Fargate task definition) ────────
# GENOFX_API_BASE       — Backend API URL
# GENOFX_ACCOUNT_ID     — User's account ID
# GENOFX_COSMO_ID       — This Cosmo's ID
# GENOFX_USER_ID        — User's ID
# GENOFX_SESSION_TOKEN  — Short-lived auth token
# GENOFX_S3_BUCKET      — S3 bucket for user data
# GENOFX_S3_PREFIX      — S3 prefix for this user's data

EXPOSE 6080

USER genofx
WORKDIR /home/genofx

# Entrypoint: bootstrap → start VNC → start noVNC → keep alive
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
