FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y \
    xfce4 xfce4-goodies tigervnc-standalone-server \
    novnc websockify \
    curl wget git vim firefox dbus-x11 \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/bash genofx && echo "genofx:genofx" | chpasswd
COPY startup.sh /opt/startup.sh
COPY branding/ /opt/branding/
RUN chmod +x /opt/startup.sh
USER genofx
WORKDIR /home/genofx
ENV DISPLAY=:1
EXPOSE 5900 6080
CMD ["/opt/startup.sh"]
