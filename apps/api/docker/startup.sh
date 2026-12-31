#!/bin/bash
trap 'kill $(jobs -p); exit 0' SIGTERM SIGINT
mkdir -p ~/.vnc
echo "genofx" | vncpasswd -f > ~/.vnc/passwd
chmod 600 ~/.vnc/passwd
vncserver :1 -geometry 1920x1080 -depth 24 &
sleep 2
websockify --web=/usr/share/novnc/ 6080 localhost:5900 &
startxfce4 &
wait
