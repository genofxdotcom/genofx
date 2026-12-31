#!/bin/bash
# =============================================================================
# GenofX Cloud OS - Session Manager
# =============================================================================
# Manages the lifecycle of the Cloud OS desktop session inside a Fargate container.
# Starts: Xvfb (virtual display) → XFCE4 (desktop) → x11vnc (VNC) → noVNC (web proxy)
# Also starts the health check service on port 8080.
#
# Environment Variables (injected by Fargate task definition):
#   USER_ID       - The authenticated user's ID
#   SESSION_TIER  - "free" or "enterprise"
#   SNAPSHOT_ID   - ID of snapshot to restore (or empty for fresh session)
#   CONTAINER_ID  - Unique container identifier for this session
#
# Ports:
#   6080 - noVNC websockify proxy (client connects here)
#   8080 - Health check HTTP endpoint (Fargate health checks)
#   5901 - VNC server (internal only, not exposed)
# =============================================================================

set -euo pipefail

# --- Configuration ---
DISPLAY_NUM=":1"
DISPLAY_RESOLUTION="${DISPLAY_WIDTH:-1920}x${DISPLAY_HEIGHT:-1080}x${DISPLAY_DEPTH:-24}"
VNC_PORT="${VNC_PORT:-5901}"
NOVNC_PORT="${NOVNC_PORT:-6080}"
HEALTH_PORT="${HEALTH_PORT:-8080}"
LOG_DIR="/var/log/genofx"
NOVNC_DIR="/opt/noVNC"
WEBSOCKIFY_DIR="/opt/websockify"

# --- Logging ---
log() {
    local level="$1"
    shift
    echo "[$(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')] [${level}] [session-manager] $*"
}

log_info() { log "INFO" "$@"; }
log_warn() { log "WARN" "$@"; }
log_error() { log "ERROR" "$@"; }

# --- Cleanup & Signal Handling ---
PIDS=()
SHUTTING_DOWN=false

cleanup() {
    if [ "$SHUTTING_DOWN" = true ]; then
        return
    fi
    SHUTTING_DOWN=true

    log_info "Received shutdown signal. Cleaning up..."
    log_info "Session details: USER_ID=${USER_ID:-unknown}, CONTAINER_ID=${CONTAINER_ID:-unknown}"

    # Kill child processes in reverse order
    for ((i=${#PIDS[@]}-1; i>=0; i--)); do
        local pid="${PIDS[$i]}"
        if kill -0 "$pid" 2>/dev/null; then
            log_info "Stopping process PID=$pid"
            kill -TERM "$pid" 2>/dev/null || true
        fi
    done

    # Wait for processes to exit (max 10 seconds)
    local timeout=10
    local elapsed=0
    while [ $elapsed -lt $timeout ]; do
        local all_stopped=true
        for pid in "${PIDS[@]}"; do
            if kill -0 "$pid" 2>/dev/null; then
                all_stopped=false
                break
            fi
        done
        if [ "$all_stopped" = true ]; then
            break
        fi
        sleep 1
        elapsed=$((elapsed + 1))
    done

    # Force kill any remaining processes
    for pid in "${PIDS[@]}"; do
        if kill -0 "$pid" 2>/dev/null; then
            log_warn "Force killing PID=$pid"
            kill -9 "$pid" 2>/dev/null || true
        fi
    done

    log_info "Cleanup complete. Exiting."
    exit 0
}

# Trap signals for graceful shutdown
trap cleanup SIGTERM SIGINT SIGHUP EXIT

# --- Health Check Monitoring ---
wait_for_service() {
    local name="$1"
    local check_cmd="$2"
    local max_wait="${3:-30}"
    local elapsed=0

    log_info "Waiting for $name to be ready (max ${max_wait}s)..."
    while [ $elapsed -lt $max_wait ]; do
        if eval "$check_cmd" >/dev/null 2>&1; then
            log_info "$name is ready (took ${elapsed}s)"
            return 0
        fi
        sleep 1
        elapsed=$((elapsed + 1))
    done

    log_error "$name failed to start within ${max_wait}s"
    return 1
}

# --- Main Startup Sequence ---
main() {
    log_info "=========================================="
    log_info "GenofX Cloud OS - Session Manager Starting"
    log_info "=========================================="
    log_info "USER_ID:      ${USER_ID:-not set}"
    log_info "SESSION_TIER: ${SESSION_TIER:-not set}"
    log_info "SNAPSHOT_ID:  ${SNAPSHOT_ID:-none}"
    log_info "CONTAINER_ID: ${CONTAINER_ID:-not set}"
    log_info "DISPLAY:      ${DISPLAY_NUM}"
    log_info "RESOLUTION:   ${DISPLAY_RESOLUTION}"
    log_info "VNC_PORT:     ${VNC_PORT}"
    log_info "NOVNC_PORT:   ${NOVNC_PORT}"
    log_info "HEALTH_PORT:  ${HEALTH_PORT}"
    log_info "=========================================="

    # Ensure log directory exists
    mkdir -p "$LOG_DIR"

    # --- Step 1: Start Xvfb (Virtual Framebuffer) ---
    log_info "[1/5] Starting Xvfb virtual display..."
    Xvfb "$DISPLAY_NUM" -screen 0 "$DISPLAY_RESOLUTION" -ac +extension GLX +render -noreset &
    PIDS+=($!)
    export DISPLAY="$DISPLAY_NUM"

    wait_for_service "Xvfb" "xdpyinfo -display $DISPLAY_NUM" 15
    if [ $? -ne 0 ]; then
        log_error "Xvfb failed to start. Aborting."
        exit 1
    fi

    # --- Step 2: Start XFCE4 Desktop Session ---
    log_info "[2/5] Starting XFCE4 desktop session..."
    # Start dbus session
    eval "$(dbus-launch --sh-syntax)" 2>/dev/null || true
    export DBUS_SESSION_BUS_ADDRESS

    # Start XFCE session
    startxfce4 &
    PIDS+=($!)

    # Wait for XFCE window manager to be ready
    wait_for_service "XFCE4" "xdotool getactivewindow 2>/dev/null || wmctrl -l 2>/dev/null || xprop -root 2>/dev/null | grep -q _NET_SUPPORTING_WM_CHECK" 30
    log_info "XFCE4 desktop session started"

    # --- Step 3: Start x11vnc (VNC Server) ---
    log_info "[3/5] Starting x11vnc VNC server on port ${VNC_PORT}..."
    x11vnc \
        -display "$DISPLAY_NUM" \
        -rfbport "$VNC_PORT" \
        -nopw \
        -shared \
        -forever \
        -noxdamage \
        -ncache 10 \
        -ncache_cr \
        -xkb \
        -cursor arrow \
        -noscr \
        -wait 5 \
        -defer 5 \
        2>&1 | while read -r line; do log_info "[x11vnc] $line"; done &
    PIDS+=($!)

    wait_for_service "x11vnc" "netstat -tlnp 2>/dev/null | grep -q ':${VNC_PORT}' || ss -tlnp | grep -q ':${VNC_PORT}'" 15
    if [ $? -ne 0 ]; then
        log_error "x11vnc failed to start. Aborting."
        exit 1
    fi

    # --- Step 4: Start noVNC websockify proxy ---
    log_info "[4/5] Starting noVNC websockify on port ${NOVNC_PORT}..."
    "${WEBSOCKIFY_DIR}/run" \
        --web "$NOVNC_DIR" \
        "$NOVNC_PORT" \
        "localhost:${VNC_PORT}" \
        2>&1 | while read -r line; do log_info "[noVNC] $line"; done &
    PIDS+=($!)

    wait_for_service "noVNC" "curl -sf http://localhost:${NOVNC_PORT}/ >/dev/null" 15
    if [ $? -ne 0 ]; then
        log_error "noVNC websockify failed to start. Aborting."
        exit 1
    fi

    # --- Step 5: Start Health Check Service ---
    log_info "[5/5] Starting health check service on port ${HEALTH_PORT}..."
    node /opt/genofx/healthcheck.js &
    PIDS+=($!)

    wait_for_service "Health Check" "curl -sf http://localhost:${HEALTH_PORT}/health >/dev/null" 10
    if [ $? -ne 0 ]; then
        log_warn "Health check service failed to start (non-critical, continuing)"
    fi

    # --- Startup Complete ---
    log_info "=========================================="
    log_info "GenofX Cloud OS is READY"
    log_info "noVNC URL: http://localhost:${NOVNC_PORT}/vnc.html"
    log_info "Health:    http://localhost:${HEALTH_PORT}/health"
    log_info "=========================================="

    # --- Keep alive: wait for any child process to exit ---
    # If any critical process dies, we should restart or exit
    while true; do
        for i in "${!PIDS[@]}"; do
            pid="${PIDS[$i]}"
            if ! kill -0 "$pid" 2>/dev/null; then
                if [ "$SHUTTING_DOWN" = true ]; then
                    exit 0
                fi
                log_error "Process PID=$pid exited unexpectedly"
                # If Xvfb or VNC dies, the session is broken - exit
                if [ "$i" -le 2 ]; then
                    log_error "Critical process died. Shutting down session."
                    cleanup
                    exit 1
                fi
            fi
        done
        sleep 5
    done
}

# Run main
main "$@"
