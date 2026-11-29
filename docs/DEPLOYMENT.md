# Deployment and operations

The app runs as two services plus a database: a public Node **frontend gateway** that serves the React app and forwards `/api` to a private, single-instance **Java API**, and **PostgreSQL 16 or newer**. The examples use Railway, but nothing in the code is specific to it. The Docker images are in `Dockerfile` (frontend) and `backend/Dockerfile` (API).

Keep the API at **one replica**: sessions, rate limits and anti-scraping counters live in memory.

## Two ways to run it

| Mode | Use it for | Notes |
| --- | --- | --- |
| **Local** | Development and reviewing the code | Default profile, file-backed H2 and the demo seed. See [local setup](LOCAL_SETUP.md). |
| **Production profile** | A real deployment | PostgreSQL, secure cookies, no demo seed, no bearer auth, mail test mode off. Startup refuses unsafe values. |
| **Hosted demo** | A public portfolio link | The production profile plus `APP_DEMO_HOSTED=true`, which allows the demo seed with its **public** demo accounts and locks them against changes (see [hosted demo](HOSTED_DEMO.md)). Startup still demands mail settings, so use placeholder values such as `APP_MAIL_FROM=demo@example.com` and `APP_MAIL_RESEND_KEY=unused`: emails are not delivered. Never use it where real data lives. |

## Configuration

Set these on the **API** service.

| Variable | Purpose |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=production,json` | Production profile with JSON logs |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | A JDBC URL on the private network. `SPRING_FLYWAY_USER` and `SPRING_FLYWAY_PASSWORD` can name a separate migration role. |
| `APP_PUBLIC_URL`, `APP_ALLOWED_ORIGINS` | The exact public HTTPS origin, without a trailing slash (both the same) |
| `APP_ORIGIN_SECRET` | Random, at least 32 bytes. Set the same value on the frontend. |
| `APP_OTP_KEY` | Random, at least 32 bytes. Protects invitation and reset codes. |
| `APP_CARD_KEY` | Random, at least 32 characters, and stable. Encrypts payment-card settings. |
| `APP_MAIL_FROM`, `APP_MAIL_RESEND_KEY` | A verified sender and a [Resend](https://resend.com) sending key (real deployments) |
| `APP_DEMO_HOSTED=true`, `APP_DEMO_SEED_ENABLED=true`, `APP_DEMO_DATA=true` | Hosted demo only: load the demo school, sample content and activity |
| `APP_CONTENT_RELEASE_KEY` | A separate random key for the content-release workflow |
| `APP_VAPID_PUBLIC`, `APP_VAPID_PRIVATE`, `APP_PUSH_SUBJECT` | Optional stable Web Push keys. Without them a pair is generated once and kept in the database. |
| `APP_FEATURES_TESTS_ONLY=true` | Optional: hide the tutoring modules and show only banks and tests |

Set these on the **frontend** service: `PUBLIC_ORIGIN` (the same origin), `BACKEND_URL` (the private API address and port), `APP_ORIGIN_SECRET` (the same value as the API), and, only if you have your own key, `NEXT_PUBLIC_DESMOS_API_KEY` at **build** time. Without a key the calculator window says so and everything else works.

Attach a separate persistent volume to the API at `/app/local-data` (uploads and books) and make `/app/local-data/uploads` writable by UID/GID `10001`. The database volume is separate.

## Railway steps

1. Create a project with three services: PostgreSQL, `api` (root `/backend`) and `frontend` (root `/`). Set both application services to one replica, route only the frontend publicly, and set `/health/ready` as the health check on both. Turn off automatic GitHub deploys: releases go through the gated workflow.
2. Add the variables above. Start the database and the API first, then the frontend.
3. Run the **Deploy application** workflow (see [GitHub setup](GITHUB_SETUP.md)).
4. Open the public URL. The deploy verifies that the frontend and the API report the same revision through `/health/ready`.

For a real (non-demo) deployment, create the first administrator with the one-time offline bootstrap. Open a shell in the API container and run the following. It needs an empty account table, a password of at least 18 characters, and exits after creating the account.

```bash
(
  set -e
  read -r -p 'First admin email: ' APP_BOOTSTRAP_ADMIN_EMAIL
  read -r -p 'First admin name: ' APP_BOOTSTRAP_ADMIN_NAME
  read -r -s -p 'First admin password (at least 18 characters): ' APP_BOOTSTRAP_ADMIN_PASSWORD
  printf '\n'
  export APP_BOOTSTRAP_ADMIN_EMAIL APP_BOOTSTRAP_ADMIN_NAME APP_BOOTSTRAP_ADMIN_PASSWORD
  SPRING_MAIN_WEB_APPLICATION_TYPE=none APP_BOOTSTRAP_ENABLED=true \
    java -jar /app/application.jar
)
```

## Releases and rollback

**Deploy application** is a manual workflow on `main`. It requires CI and the security scans to have succeeded for the exact commit, deploys the API and the frontend, and checks both report that commit. Schedule releases outside exams, because an API restart ends sign-in sessions (saved answers, deadlines and progress stay in PostgreSQL). Migrations are forward-only and compatible with the previous version, so a failed release can be rolled back by redeploying the previous revision against the same database.

**Publish content** is a separate workflow that publishes a reviewed question-bank release (a bank and optionally a test) with a scoped credential that cannot sign in as anyone. Releases are JSON manifests in `content/releases` with these fields:

- `release`: a unique version ID, such as `algebra-practice-v1`
- `bank`: a unique display `name` and an optional `description`
- `questions`: the regular question package, with every `externalId` prefixed by the release ID and a hyphen
- `test` (optional): a `name`, an optional `description` and `modules` with `name`, `section`, `durationSeconds`, optional `breakAfterSeconds` and `externalIds`

Validate first with the publish switch off (validation rolls back). Publishing is atomic and repeating an identical release returns the existing version.

```bash
python3 backend/scripts/publish_content.py path/to/release.json            # validate
python3 backend/scripts/publish_content.py path/to/release.json --publish  # publish
```

## Observability

The API writes structured JSON logs. Useful events:

| Event | Meaning |
| --- | --- |
| `api_request`, `api_exception`, `upstream_unavailable` | Latency, errors and gateway-to-API failures |
| `exam_attempt_created`, `exam_completed`, `practice_question_answered` | Exam and practice activity |
| `content_release_published`, `question_bank_imported` | Content history |
| `security_event`, `audit_action` | Access denials and account changes. Admins can read security events in the app. |
| `mail_accepted`, `mail_retry`, `mail_failed`, `mail_expired` | Provider acceptance and delivery problems |

Successful high-volume requests carry a sample rate. Keep credentials, addresses, answers and payment details out of logs.

## Backups

Schedule daily volume backups of PostgreSQL, keep an encrypted export outside the hosting provider, and test a restore into a fresh private database (sign in, and check a completed attempt). Disable outbound mail during restore drills.

## Checks before real users

- Invitation and password-reset delivery on the real hostname, cookies, and access denial outside a teacher's roster.
- Run a practice exam, restart the API, sign in again and check that the attempt, deadline and answers resume.
- Run both workflows from the protected branch. Run a dry content release before publishing.
- Agree who responds when an exam is interrupted.
