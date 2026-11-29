# Hosted demo on Railway

A public portfolio link that runs the real production build with the **public** demo accounts. Read [Deployment](DEPLOYMENT.md) first for what each variable means. This page is the shortest path for the demo only.

> Status: the hosted-demo start was verified on a local PostgreSQL (4 banks, 119 questions, 2 tests, 12 access grants, 6 users). It has **not** been deployed to Railway yet, so treat the first deploy as the real test.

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
| PostgreSQL | Railway template (16 or newer) | No | Private network only |
| `api` | Repo, root directory `/backend` | No | **One replica.** Health check `/health/ready`. Volume mounted at `/app/local-data`, with `/app/local-data/uploads` writable by UID/GID `10001`. |
| `frontend` | Repo, root directory `/` | **Yes** | Health check `/health/ready`. Generate a public domain. |

## Variables

Generate secrets with `openssl rand -hex 32` (never reuse them elsewhere). Use the frontend's final HTTPS origin as `ORIGIN`, with no trailing slash.

**`api`**

| Variable | Value |
| --- | --- |
| `SPRING_PROFILES_ACTIVE` | `production,json` |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://<postgres private host>:5432/<db>` |
| `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | From the database service |
| `APP_PUBLIC_URL`, `APP_ALLOWED_ORIGINS` | `ORIGIN` (both the same) |
| `APP_ORIGIN_SECRET` | random, same value on `frontend` |
| `APP_OTP_KEY` | random |
| `APP_CARD_KEY` | random, then never change it |
| `APP_MAIL_FROM` | `demo@example.com` (placeholder, nothing is sent) |
| `APP_MAIL_RESEND_KEY` | `unused` |
| `APP_DEMO_HOSTED`, `APP_DEMO_SEED_ENABLED`, `APP_DEMO_DATA` | `true` |

**`frontend`**

| Variable | Value |
| --- | --- |
| `PUBLIC_ORIGIN` | `ORIGIN` |
| `BACKEND_URL` | the API's private address and port, for example `http://api.railway.internal:8080` |
| `APP_ORIGIN_SECRET` | the same value as on `api` |

No Desmos key is needed. The calculator window explains that none ships with the demo.

## Deploy

Two options:

1. **Quick:** connect the repo in Railway and let it build both services from their Dockerfiles. Fine for a demo.
2. **Gated:** keep automatic deploys off and use the **Deploy application** workflow, which only runs when CI and the security scans passed for that exact commit and then verifies both services report that commit. Setup is in [GitHub setup](GITHUB_SETUP.md).

Start PostgreSQL and the API first, then the frontend.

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
