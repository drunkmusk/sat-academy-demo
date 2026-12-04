# Handoff: SAT Academy Demo

Written 4 Dec 2026. This repository is public, so keep this file free of private or client information.

## What it is

A portfolio demo of a full-stack SAT tutoring platform with original sample content and fictional people. See `README.md` for features and architecture.

- Repository: `github.com/drunkmusk/sat-academy-demo` (public)
- Hosted demo: https://sat-academy-demo-production.up.railway.app (trial plan, may be offline)

## Run it

Needs Node.js 22.13+, Java 21 and Maven.

```
npm ci
cd backend
mvn spring-boot:run
```

In a second terminal: `npm run dev`, then open http://localhost:3000. The login page has buttons for the public demo accounts. To reset, stop the API and delete `backend/local-data`.

Checks: `npm test`, `mvn -B -ntp -f backend/pom.xml verify`, `python backend/scripts/smoke_test.py` (against a running backend).

## Deploy

Hosted on Railway with the production profile plus `APP_DEMO_HOSTED=true`. See `docs/HOSTED_DEMO.md` and `docs/DEPLOYMENT.md`. As of 3 Dec 2026 the backend showed automatic deploys on push; check the deployments after each push.

## Current state

- Branch `main`. Two earlier commits (CI action updates and an all-rights-reserved notice) plus this handoff were not pushed when this was written.
- Several Dependabot branches are open on GitHub.

## Next tasks

1. Push `main` from the machine that holds the GitHub login, then confirm CI and the Railway deployments.
2. Check the Railway trial's remaining time and credit.
3. Review Dependabot branches one at a time.

## Important decisions

- Everything client-specific was removed. Keep all data synthetic and content original.
- No license is granted: all rights reserved.
- Never use the demo seed on a deployment with real data.
- Work is committed only after the owner approves.

## Environment variable names (no values)

`SPRING_PROFILES_ACTIVE`, `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `APP_DEMO_HOSTED`, `APP_ALLOWED_ORIGINS`, `APP_PUBLIC_URL`, `APP_ORIGIN_SECRET`, `APP_OTP_KEY`, `APP_CARD_KEY`, `APP_CONTENT_RELEASE_KEY`, `APP_MAIL_FROM`, `APP_MAIL_RESEND_KEY`, `APP_VAPID_PUBLIC`, `APP_VAPID_PRIVATE`, `APP_PUSH_SUBJECT`, `BACKEND_URL`, `PUBLIC_ORIGIN`, `NEXT_PUBLIC_DESMOS_API_KEY` (optional, calculator only). The full list is in `docs/DEPLOYMENT.md` and `docs/HOSTED_DEMO.md`.

## Not in Git

`backend/local-data/`, `backend/logs/`, and build output.
