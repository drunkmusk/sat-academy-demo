# Hosted demo on Railway

A public portfolio link that runs the real production build with the **public** demo accounts. Read [Deployment](DEPLOYMENT.md) first for what each variable means. This page is the shortest path for the demo only.

> Status: deployed on Railway from this repository (a PostgreSQL service, the `api` service and the `frontend` service), verified through the public URL: readiness, demo sign-ins, seeded data, the locked demo accounts and the inactive student.

**Never point this at a database that holds real people's data.** The accounts and passwords are published in the README.

## What hosted-demo mode changes

`APP_DEMO_HOSTED=true` on top of the production profile:

- allows the demo seed on the first start of an empty database (school, six accounts, 119 original questions, two tests, activity);
- **locks the shared demo accounts** (`@demo.test` and `@student.test`): password change, email edit, reset and deactivation return 403, so one visitor cannot lock out the next;
- leaves every other production check on: HTTPS-only cookies, origin secrets, PostgreSQL only, no bearer auth. Startup refuses unsafe values.

Visitors can still create data (answers, requests, messages, new people). Reset the demo when it gets messy (see below).

## Services

Create a Railway project with three services:

| Service | Source | Public? | Notes |
| --- | --- | --- | --- |
| PostgreSQL | Railway template | No | Private network only |
| API | **GitHub Repo**, root directory `/backend`, builder Dockerfile (detected), health check `/health/ready` | No | One replica. |
| Frontend | **GitHub Repo**, root directory `/` (Dockerfile at the repository root) | **Yes** | Generate a public domain with **target port 8080** and set `PORT=8080`. |

Notes from the first real deploy:

- Railway's config-as-code (`railway.json`) is no longer available to new services, so these settings live in the service's Settings tab, not in the repository.
- Put all three services in the **same region**, or every API query crosses an ocean.
- If the Railway GitHub app is not connected, there is no auto-deploy: after pushing, redeploy each service from the dashboard.
- Without a persistent volume the demo books are restored from the bundled PDFs on every start. Attach a volume at `/app/local-data` (and set `RAILWAY_RUN_UID=0` on the API) if you want visitor uploads to survive redeploys.
- Trial plans give each service 1 GB of memory, which is enough for this demo.

## Variables

Use Railway reference variables so nothing has to be copied by hand. Generate the three secrets with `openssl rand -hex 32` and never reuse them elsewhere. Service names below are examples: use your own.

**API**

| Variable | Value |
| --- | --- |
| `SPRING_PROFILES_ACTIVE` | `production,json` |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` |
| `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | `${{Postgres.PGUSER}}`, `${{Postgres.PGPASSWORD}}` |
| `APP_PUBLIC_URL`, `APP_ALLOWED_ORIGINS` | `https://${{<frontend>.RAILWAY_PUBLIC_DOMAIN}}` (both the same) |
| `APP_ORIGIN_SECRET`, `APP_OTP_KEY`, `APP_CARD_KEY` | three random values |
| `APP_MAIL_FROM`, `APP_MAIL_RESEND_KEY` | `demo@example.com`, `unused` (nothing is sent) |
| `APP_DEMO_HOSTED`, `APP_DEMO_SEED_ENABLED`, `APP_DEMO_DATA` | `true` |
| `PORT` | `8080` |

**Frontend**

| Variable | Value |
| --- | --- |
| `PORT` | `8080` |
| `PUBLIC_ORIGIN` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `BACKEND_URL` | `http://${{<api>.RAILWAY_PRIVATE_DOMAIN}}:8080` |
| `APP_ORIGIN_SECRET` | `${{<api>.APP_ORIGIN_SECRET}}` |

No Desmos key is needed. The calculator window explains that none ships with the demo.

## Deploy

Deploy PostgreSQL first, then the API, then the frontend. The first API start runs the migrations and loads the demo data. The gated route (the **Deploy application** workflow, see [GitHub setup](GITHUB_SETUP.md)) is the alternative for a long-lived deployment.

## Check it

1. `ORIGIN/health/ready` returns a revision for both the frontend and the API.
2. Sign in with `admin@demo.test` / `Admin123!` using the buttons on the login page.
3. Open a question bank as `lilit@student.test`, and open Admin > Access: 12 grants across the students.
4. Try to change the admin password: you should get "This is a shared demo account...".

## Reset the demo

The seed only runs on an empty database. To reset: stop `api`, drop the schema (or delete and recreate the PostgreSQL database), clear the `/app/local-data/uploads` contents if visitors uploaded files, and start `api` again. Flyway recreates the tables and the seed refills them.

## Known limits

- An API restart ends sign-in sessions (exam state, answers and deadlines stay in PostgreSQL).
- Emails are not delivered, so invitations and password resets do not work. The demo accounts do not need them.
- The calculator shows an explanation instead of Desmos.
