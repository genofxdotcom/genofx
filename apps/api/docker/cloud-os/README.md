# GenofX Cloud OS — Docker Image

## Architecture

This Docker image is the **base template** for all Cosmo instances. Every user runs the same image — their personal data is stored in S3 and synced at container start/stop.

```
┌─────────────────────────────────────────┐
│  Docker Image (read-only template)      │
│  ├── Ubuntu 22.04                       │
│  ├── XFCE Desktop                       │
│  ├── noVNC (browser streaming)          │
│  ├── Shared Software Pool               │
│  └── GenofX branding                    │
└─────────────────────────────────────────┘
         │
         ▼ (mounted at runtime)
┌─────────────────────────────────────────┐
│  User Data (from S3)                    │
│  ├── /home/genofx/Desktop/              │
│  ├── /home/genofx/Documents/            │
│  ├── /home/genofx/Projects/             │
│  └── ... (user's personal files)        │
└─────────────────────────────────────────┘
```

## Build

```bash
# Build for ARM64 (Fargate Spot)
docker build --platform linux/arm64 -t genofx-cloud-os:latest .

# Or for local testing on x86
docker build -t genofx-cloud-os:latest .
```

## Run Locally (for testing)

```bash
docker run -d \
  -p 6080:6080 \
  -e GENOFX_USER_ID=test-user \
  -e GENOFX_COSMO_ID=test-cosmo \
  -e GENOFX_S3_BUCKET=genofx-userdata \
  --name cloud-os-test \
  genofx-cloud-os:latest
```

Then open http://localhost:6080 in your browser.

## Push to ECR

```bash
# Login to ECR
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com

# Tag and push
docker tag genofx-cloud-os:latest <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/genofx-cloud-os:latest
docker push <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/genofx-cloud-os:latest
```

## Container Lifecycle

1. **User clicks "Open Cosmo"** → Backend calls Fargate RunTask
2. **Container starts** → `entrypoint.sh` runs:
   - `genofx-bootstrap.sh` downloads user's home from S3
   - VNC server starts on :1
   - noVNC (websockify) starts on port 6080
3. **User uses desktop** via browser (noVNC stream)
4. **User closes Cosmo** → Backend sends SIGTERM to container
5. **Container receives SIGTERM** → `genofx-shutdown.sh` uploads home to S3
6. **Container stops**

## Environment Variables (set by Fargate task)

| Variable | Description |
|----------|-------------|
| GENOFX_API_BASE | Backend API URL |
| GENOFX_ACCOUNT_ID | User's account ID |
| GENOFX_COSMO_ID | This Cosmo's ID |
| GENOFX_USER_ID | User's ID |
| GENOFX_SESSION_TOKEN | Short-lived auth token |
| GENOFX_S3_BUCKET | S3 bucket for user data |
| GENOFX_S3_PREFIX | S3 key prefix for this user |

## Included Software

- GIMP, Inkscape (graphics)
- LibreOffice (documents)
- VLC, Audacity (media)
- Firefox (browser)
- Node.js, Python 3, Git (development)
- Terminal, file manager, text editor (system)
