# Configuration

Every value is read from the environment. The template lists the names only; values come from your secret store (or a local `.env` that is never committed).

Copy `apps/api/.env.example` to `.env` for local work. Do not put real values in any file that is committed.

## Core

| Variable | Purpose |
|---|---|
| `NODE_ENV` | see the comment next to it in `apps/api/.env.example` |
| `PORT` | see the comment next to it in `apps/api/.env.example` |
| `FRONTEND_URL` | see the comment next to it in `apps/api/.env.example` |
| `SESSION_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `SECRET_KEY` | see the comment next to it in `apps/api/.env.example` |
| `ADMIN_JWT_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `CMS_ADMIN_SECRET` | see the comment next to it in `apps/api/.env.example` |

## Database

| Variable | Purpose |
|---|---|
| `RDS_HOST` | see the comment next to it in `apps/api/.env.example` |
| `RDS_PORT` | see the comment next to it in `apps/api/.env.example` |
| `RDS_DATABASE` | see the comment next to it in `apps/api/.env.example` |
| `RDS_USER` | see the comment next to it in `apps/api/.env.example` |
| `RDS_PASSWORD` | see the comment next to it in `apps/api/.env.example` |
| `REDIS_ENABLED` | see the comment next to it in `apps/api/.env.example` |

## AWS

| Variable | Purpose |
|---|---|
| `AWS_REGION` | see the comment next to it in `apps/api/.env.example` |
| `AWS_ACCESS_KEY_ID` | see the comment next to it in `apps/api/.env.example` |
| `AWS_SECRET_ACCESS_KEY` | see the comment next to it in `apps/api/.env.example` |
| `LAMBDA_EXECUTION_ROLE_ARN` | see the comment next to it in `apps/api/.env.example` |
| `HOSTING_REGION` | see the comment next to it in `apps/api/.env.example` |
| `HOSTING_VPC_ID` | see the comment next to it in `apps/api/.env.example` |
| `HOSTING_SUBNET_ID` | see the comment next to it in `apps/api/.env.example` |
| `ECS_CLUSTER` | see the comment next to it in `apps/api/.env.example` |
| `ECS_BUILD_CLUSTER` | see the comment next to it in `apps/api/.env.example` |
| `ECS_BUILD_REGION` | see the comment next to it in `apps/api/.env.example` |
| `ECS_BUILD_TASK_DEF` | see the comment next to it in `apps/api/.env.example` |
| `ECS_BUILD_CONTAINER` | see the comment next to it in `apps/api/.env.example` |
| `ECS_SECURITY_GROUPS` | see the comment next to it in `apps/api/.env.example` |
| `ECS_SUBNETS` | see the comment next to it in `apps/api/.env.example` |
| `ECR_BASE` | see the comment next to it in `apps/api/.env.example` |
| `BUILD_CALLBACK_URL` | see the comment next to it in `apps/api/.env.example` |

## Cloudflare

| Variable | Purpose |
|---|---|
| `CF_API_TOKEN` | see the comment next to it in `apps/api/.env.example` |
| `CF_AI_TOKEN` | see the comment next to it in `apps/api/.env.example` |
| `R2_ACCESS_KEY_ID` | see the comment next to it in `apps/api/.env.example` |
| `R2_SECRET_ACCESS_KEY` | see the comment next to it in `apps/api/.env.example` |
| `R2_BUCKET` | see the comment next to it in `apps/api/.env.example` |
| `R2_ENDPOINT` | see the comment next to it in `apps/api/.env.example` |
| `R2_SITEMAPS_BUCKET` | see the comment next to it in `apps/api/.env.example` |

## Auth and OAuth

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` | see the comment next to it in `apps/api/.env.example` |
| `GOOGLE_CLIENT_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `GOOGLE_REDIRECT_URI` | see the comment next to it in `apps/api/.env.example` |
| `GITHUB_CLIENT_ID` | see the comment next to it in `apps/api/.env.example` |
| `GITHUB_CLIENT_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `GITLAB_CLIENT_ID` | see the comment next to it in `apps/api/.env.example` |
| `GITLAB_CLIENT_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `GITLAB_REDIRECT_URI` | see the comment next to it in `apps/api/.env.example` |
| `TURNSTILE_SECRET_KEY` | see the comment next to it in `apps/api/.env.example` |

## Email

| Variable | Purpose |
|---|---|
| `MAIL_FROM_EMAIL` | see the comment next to it in `apps/api/.env.example` |
| `MAIL_FROM_NAME` | see the comment next to it in `apps/api/.env.example` |
| `SMTP_HOST` | see the comment next to it in `apps/api/.env.example` |
| `SMTP_PORT` | see the comment next to it in `apps/api/.env.example` |
| `SMTP_SECURE` | see the comment next to it in `apps/api/.env.example` |
| `SMTP_USER` | see the comment next to it in `apps/api/.env.example` |
| `SMTP_PASS` | see the comment next to it in `apps/api/.env.example` |
| `EMAIL_INBOUND_SECRET` | see the comment next to it in `apps/api/.env.example` |

## Billing

| Variable | Purpose |
|---|---|
| `POLAR_API_KEY` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_BASE_URL` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_ORGANIZATION_ID` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_PRODUCT_ID` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_WEBHOOK_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_METER_STORAGE_GB` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_METER_COMPUTE_UNITS` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_METER_AI_CREDITS` | see the comment next to it in `apps/api/.env.example` |
| `POLAR_METER_EMAIL_SENDS` | see the comment next to it in `apps/api/.env.example` |

## Other

| Variable | Purpose |
|---|---|
| `DIRECTUS_SHARED_SECRET` | see the comment next to it in `apps/api/.env.example` |
| `AI_GATEWAY_ID` | see the comment next to it in `apps/api/.env.example` |
