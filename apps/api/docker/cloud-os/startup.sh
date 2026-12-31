#!/bin/bash
# =============================================================================
# GenofX Cloud OS - Startup Script
# =============================================================================
# Launches VNC server, noVNC websockify proxy, and XFCE desktop session.
# Handles graceful shutdown via SIGTERM trap.
#
# Services started:
#   1. Xvfb (virtual framebuffer on display :1)
#   2. TigerVNC server on port 5900
#   3. noVNC websockify proxy on port 6080
#   4. XFCE4 desktop session
#   5. Health check service on port 8080
#
# Ports:
#   5900 - VNC server (direct VNC connections)
#   6080 - noVNC websockify (browser-based access)
#   8080 - Health check HTTP endpoint
# =============================================================================

set -euo pipefail

# --- Configuration ---
DISPLAY_NUM=":1"
DISPLAY_RESOLUTION="${DISPLAY_WIDTH:-1920}x${DISPLAY_HEIGHT:-1080}x${DISPLAY_DEPTH:-24}"
VNC_PORT="${VNC_PORT:-5900}"
NOVNC_PORT="${NOVNC_PORT:-6080}"
HEALTH_PORT="${HEALTH_PORT:-8080}"
LOG_DIR="/var/log/genofx"
NOVNC_DIR="/opt/noVNC"
WEBSOCKIFY_DIR="/opt/websockify"

# --- Logging ---
log() {
    echo "[$(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')] [INFO] [startup] $*"
}

log_error() {
    echo "[$(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')] [ERROR] [startup] $*" >&2
}

# --- Signal Handling for Graceful Shutdown ---
CHILD_PIDS=()
SHUTTING_DOWN=false

shutdown() {
    if [ "$SHUTTING_DOWN" = true ]; then
        return
    fi
    SHUTTING_DOWN=true

    log "Received shutdown signal (SIGTERM). Stopping services..."

    # Stop child processes in reverse order (noVNC → VNC → XFCE → Xvfb)
    for ((i=${#CHILD_PIDS[@]}-1; i>=0; i--)); do
        local pid="${CHILD_PIDS[$i]}"
        if kill -0 "$pid" 2>/dev/null; then
            log "Stopping PID $pid..."
            kill -TERM "$pid" 2>/dev/null || true
        fi
    done

    # Wait up to 10 seconds for graceful exit
    local timeout=10
    local elapsed=0
    while [ $elapsed -lt $timeout ]; do
        local all_stopped=true
        for pid in "${CHILD_PIDS[@]}"; do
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

    # Force kill remaining
    for pid in "${CHILD_PIDS[@]}"; do
        if kill -0 "$pid" 2>/dev/null; then
            log "Force killing PID $pid"
            kill -9 "$pid" 2>/dev/null || true
        fi
    done

    log "All services stopped. Exiting."
    exit 0
}

trap shutdown SIGTERM SIGINT SIGHUP

# --- Main Startup ---
main() {
    log "=========================================="
    log "GenofX Cloud OS - Starting Up"
    log "=========================================="
    log "USER_ID:    ${USER_ID:-not set}"
    log "TIER:       ${SESSION_TIER:-free}"
    log "DISPLAY:    ${DISPLAY_NUM} (${DISPLAY_RESOLUTION})"
    log "VNC_PORT:   ${VNC_PORT}"
    log "NOVNC_PORT: ${NOVNC_PORT}"
    log "=========================================="

    mkdir -p "$LOG_DIR"

    # 1. Start Xvfb (virtual framebuffer)
    log "[1/5] Starting Xvfb on display ${DISPLAY_NUM}..."
    Xvfb "$DISPLAY_NUM" -screen 0 "$DISPLAY_RESOLUTION" -ac +extension GLX +render -noreset &
    CHILD_PIDS+=($!)
    export DISPLAY="$DISPLAY_NUM"
    sleep 2

    # 2. Start VNC server on display :1 (port 5900)
    log "[2/5] Starting TigerVNC server on port ${VNC_PORT}..."
    vncserver "$DISPLAY_NUM" \
        -geometry "${DISPLAY_WIDTH:-1920}x${DISPLAY_HEIGHT:-1080}" \
        -depth "${DISPLAY_DEPTH:-24}" \
        -rfbport "$VNC_PORT" \
        -SecurityTypes None \
        -localhost no \
        --I-KNOW-THIS-IS-INSECURE \
        2>&1 | tee -a "$LOG_DIR/vnc.log" &
    CHILD_PIDS+=($!)
    sleep 2

    # 3. Start noVNC websockify proxy (port 6080 → VNC port 5900)
    log "[3/5] Starting noVNC websockify on port ${NOVNC_PORT}..."
    "${WEBSOCKIFY_DIR}/run" \
        --web "$NOVNC_DIR" \
        "$NOVNC_PORT" \
        "localhost:${VNC_PORT}" \
        2>&1 | tee -a "$LOG_DIR/novnc.log" &
    CHILD_PIDS+=($!)
    sleep 2

    # 4. Start XFCE desktop session
    log "[4/5] Starting XFCE4 desktop session..."
    eval "$(dbus-launch --sh-syntax)" 2>/dev/null || true
    export DBUS_SESSION_BUS_ADDRESS
    startxfce4 &
    CHILD_PIDS+=($!)
    sleep 3

    # 5. Start health check service
    log "[5/5] Starting health check on port ${HEALTH_PORT}..."
    node /opt/genofx/healthcheck.js &
    CHILD_PIDS+=($!)

    log "=========================================="
    log "GenofX Cloud OS is READY"
    log "noVNC:  http://localhost:${NOVNC_PORT}/vnc.html"
    log "VNC:    localhost:${VNC_PORT}"
    log "Health: http://localhost:${HEALTH_PORT}/health"
    log "=========================================="

    # Keep alive - wait for child processes
    while true; do
        for i in "${!CHILD_PIDS[@]}"; do
            pid="${CHILD_PIDS[$i]}"
            if ! kill -0 "$pid" 2>/dev/null; then
                if [ "$SHUTTING_DOWN" = true ]; then
                    exit 0
                fi
                log_error "Critical process PID=$pid exited unexpectedly. Shutting down."
                shutdown
                exit 1
            fi
        done
        sleep 5
    done
}

main "$@"
