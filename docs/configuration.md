# Configuration

Every value is read from the environment. The template lists the names only; values come from your secret store (or a local `.env` that is never committed).

Copy `backend/.env.template` to `.env` for local work. Do not put real values in any file that is committed.

## Core

| Variable | Purpose |
|---|---|
| `NODE_ENV` | see the comment next to it in `backend/.env.template` |
| `PORT` | see the comment next to it in `backend/.env.template` |
| `FRONTEND_URL` | see the comment next to it in `backend/.env.template` |
| `SESSION_SECRET` | see the comment next to it in `backend/.env.template` |
| `SECRET_KEY` | see the comment next to it in `backend/.env.template` |
| `ADMIN_JWT_SECRET` | see the comment next to it in `backend/.env.template` |
| `CMS_ADMIN_SECRET` | see the comment next to it in `backend/.env.template` |

## Database

| Variable | Purpose |
|---|---|
| `RDS_HOST` | see the comment next to it in `backend/.env.template` |
| `RDS_PORT` | see the comment next to it in `backend/.env.template` |
| `RDS_DATABASE` | see the comment next to it in `backend/.env.template` |
| `RDS_USER` | see the comment next to it in `backend/.env.template` |
| `RDS_PASSWORD` | see the comment next to it in `backend/.env.template` |
| `REDIS_ENABLED` | see the comment next to it in `backend/.env.template` |

## AWS

| Variable | Purpose |
|---|---|
| `AWS_REGION` | see the comment next to it in `backend/.env.template` |
| `AWS_ACCESS_KEY_ID` | see the comment next to it in `backend/.env.template` |
| `AWS_SECRET_ACCESS_KEY` | see the comment next to it in `backend/.env.template` |
| `LAMBDA_EXECUTION_ROLE_ARN` | see the comment next to it in `backend/.env.template` |
| `HOSTING_REGION` | see the comment next to it in `backend/.env.template` |
| `HOSTING_VPC_ID` | see the comment next to it in `backend/.env.template` |
| `HOSTING_SUBNET_ID` | see the comment next to it in `backend/.env.template` |
| `ECS_CLUSTER` | see the comment next to it in `backend/.env.template` |
| `ECS_BUILD_CLUSTER` | see the comment next to it in `backend/.env.template` |
| `ECS_BUILD_REGION` | see the comment next to it in `backend/.env.template` |
| `ECS_BUILD_TASK_DEF` | see the comment next to it in `backend/.env.template` |
| `ECS_BUILD_CONTAINER` | see the comment next to it in `backend/.env.template` |
| `ECS_SECURITY_GROUPS` | see the comment next to it in `backend/.env.template` |
| `ECS_SUBNETS` | see the comment next to it in `backend/.env.template` |
| `ECR_BASE` | see the comment next to it in `backend/.env.template` |
| `BUILD_CALLBACK_URL` | see the comment next to it in `backend/.env.template` |

## Cloudflare

| Variable | Purpose |
|---|---|
| `CF_API_TOKEN` | see the comment next to it in `backend/.env.template` |
| `CF_AI_TOKEN` | see the comment next to it in `backend/.env.template` |
| `R2_ACCESS_KEY_ID` | see the comment next to it in `backend/.env.template` |
| `R2_SECRET_ACCESS_KEY` | see the comment next to it in `backend/.env.template` |
| `R2_BUCKET` | see the comment next to it in `backend/.env.template` |
| `R2_ENDPOINT` | see the comment next to it in `backend/.env.template` |
| `R2_SITEMAPS_BUCKET` | see the comment next to it in `backend/.env.template` |

## Auth and OAuth

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` | see the comment next to it in `backend/.env.template` |
| `GOOGLE_CLIENT_SECRET` | see the comment next to it in `backend/.env.template` |
| `GOOGLE_REDIRECT_URI` | see the comment next to it in `backend/.env.template` |
| `GITHUB_CLIENT_ID` | see the comment next to it in `backend/.env.template` |
| `GITHUB_CLIENT_SECRET` | see the comment next to it in `backend/.env.template` |
| `GITLAB_CLIENT_ID` | see the comment next to it in `backend/.env.template` |
| `GITLAB_CLIENT_SECRET` | see the comment next to it in `backend/.env.template` |
| `GITLAB_REDIRECT_URI` | see the comment next to it in `backend/.env.template` |
| `TURNSTILE_SECRET_KEY` | see the comment next to it in `backend/.env.template` |

## Email

| Variable | Purpose |
|---|---|
| `MAIL_FROM_EMAIL` | see the comment next to it in `backend/.env.template` |
| `MAIL_FROM_NAME` | see the comment next to it in `backend/.env.template` |
| `SMTP_HOST` | see the comment next to it in `backend/.env.template` |
| `SMTP_PORT` | see the comment next to it in `backend/.env.template` |
| `SMTP_SECURE` | see the comment next to it in `backend/.env.template` |
| `SMTP_USER` | see the comment next to it in `backend/.env.template` |
| `SMTP_PASS` | see the comment next to it in `backend/.env.template` |
| `EMAIL_INBOUND_SECRET` | see the comment next to it in `backend/.env.template` |

## Billing

| Variable | Purpose |
|---|---|
| `POLAR_API_KEY` | see the comment next to it in `backend/.env.template` |
| `POLAR_BASE_URL` | see the comment next to it in `backend/.env.template` |
| `POLAR_ORGANIZATION_ID` | see the comment next to it in `backend/.env.template` |
| `POLAR_PRODUCT_ID` | see the comment next to it in `backend/.env.template` |
| `POLAR_WEBHOOK_SECRET` | see the comment next to it in `backend/.env.template` |
| `POLAR_METER_STORAGE_GB` | see the comment next to it in `backend/.env.template` |
| `POLAR_METER_COMPUTE_UNITS` | see the comment next to it in `backend/.env.template` |
| `POLAR_METER_AI_CREDITS` | see the comment next to it in `backend/.env.template` |
| `POLAR_METER_EMAIL_SENDS` | see the comment next to it in `backend/.env.template` |

## Other

| Variable | Purpose |
|---|---|
| `DIRECTUS_SHARED_SECRET` | see the comment next to it in `backend/.env.template` |
| `AI_GATEWAY_ID` | see the comment next to it in `backend/.env.template` |
