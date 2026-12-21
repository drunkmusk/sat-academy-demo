# Sample Prep Demo

A full-stack web platform for SAT tutoring centers: students practice from question banks and take timed, Bluebook-style practice tests, tutors track progress and attendance, and admins manage people, content and access.

This repository is a **portfolio demo**. It is a cleaned copy of a platform I built for a real tutoring center. Everything specific to that client has been removed: their question content, calculator license, contacts, accounts and data. What remains is the engineering, plus **original sample content** generated for the demo and fictional people.

> **Live demo:** [sat-academy-demo-production.up.railway.app](https://sat-academy-demo-production.up.railway.app). Sign in with the buttons on the login page (see [Demo accounts](#demo-accounts-and-a-guided-tour)). It runs on a trial hosting plan, so it may be offline at times.

![Student question bank](docs/screenshots/student-question-bank.png)

| Timed practice test | Admin: who has access |
| --- | --- |
| ![Practice test player](docs/screenshots/student-practice-test.png) | ![Admin access page](docs/screenshots/admin-access.png) |

## Contents

- [What it does](#what-it-does)
- [Screens: desktop and phone](#screens-desktop-and-phone)
- [Architecture](#architecture)
- [Engineering highlights](#engineering-highlights)
- [CI/CD](#cicd)
- [Built with AI assistance](#built-with-ai-assistance)
- [Run it locally](#run-it-locally)
- [Demo accounts and a guided tour](#demo-accounts-and-a-guided-tour)
- [Hosted demo](#hosted-demo)
- [The demo content](#the-demo-content)
- [What was removed from the real project](#what-was-removed-from-the-real-project)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)

## What it does

- **Question banks** with topic filters, saved questions, an error notebook, per-question timing, explanations and progress tracking. Math is typeset with KaTeX and figures are safe inline SVG.
- **Timed practice tests** with the real structure (Reading and Writing and Math modules, module timers, breaks, a calculator window, review and a score estimate). The active exam and its deadline survive an API restart.
- **Access control per student**: students see every bank and test, but can only work on those an admin approves. Students request access, admins approve or revoke it, and assigning a bank to a student unlocks it.
- **Tutoring operations**: people and groups, assignments with submissions, attendance, payments and finance reports, chat with attachments, notifications and Web Push.
- **Books**: folders, per-student sharing, and a PDF reader that streams by byte range, remembers your position, and lets each student draw, highlight and add private notes without changing the PDF.
- **Public home page and free sample test**: a dark glass home page with a playable hero question, a carousel of made-up score cards (drawn as SVG, no real students) and a free practice test that opens a limited account. In the hosted demo the test accepts only made-up `.test` addresses, so no real email is stored.
- **Recordings**: staff upload class videos and share them with chosen students, who resume where they stopped. On the hosted demo uploads live on temporary disk and disappear on redeploy.
- **Question sessions**: a group chat where students send screenshots of questions and staff turn them into one PDF.
- **Three roles** (admin, teacher, student) with permissions enforced by the API, and an interface in English, Armenian and Russian.
- **Installable on phones and tablets**, with layouts checked at phone and iPad sizes.

## Screens: desktop and phone

One responsive app: a sidebar on desktop, a bottom tab bar on phones. Captured from the running demo with the demo accounts.

**Desktop**

| Student: question bank | Student: practice tests |
| --- | --- |
| ![Question bank on desktop](docs/screenshots/desktop-student-question-bank.png) | ![Practice tests on desktop](docs/screenshots/desktop-student-practice-tests.png) |
| **Student: books** | **Admin: people** |
| ![Books on desktop](docs/screenshots/desktop-student-books.png) | ![People on desktop](docs/screenshots/desktop-admin-people.png) |
| **Admin: finance** | **Teacher: attendance** |
| ![Finance on desktop](docs/screenshots/desktop-admin-finance.png) | ![Attendance on desktop](docs/screenshots/desktop-teacher-attendance.png) |

**Phone**

| Question bank | Practice tests | Books | People | Attendance |
| --- | --- | --- | --- | --- |
| <img src="docs/screenshots/mobile-student-question-bank.png" width="170" alt="Question bank on a phone"> | <img src="docs/screenshots/mobile-student-practice-tests.png" width="170" alt="Practice tests on a phone"> | <img src="docs/screenshots/mobile-student-books.png" width="170" alt="Books on a phone"> | <img src="docs/screenshots/mobile-admin-people.png" width="170" alt="People on a phone"> | <img src="docs/screenshots/mobile-teacher-attendance.png" width="170" alt="Attendance on a phone"> |

## Architecture

```mermaid
flowchart LR
    B["Browser<br/>React 19 + TypeScript"] -->|HTTPS| G["Frontend gateway<br/>Node, serves the app and proxies /api"]
    G -->|"private network, shared origin secret"| A["Java API<br/>Spring Boot 4, JdbcTemplate"]
    A --> P[("PostgreSQL<br/>Flyway migrations")]
    A --> V[["Volume<br/>uploads and books"]]
    A -.->|"Web Push, RFC 8291"| B
```

- The **gateway** is the only public service. It serves the built React app and forwards `/api` to the API over the private network, adding a secret the API checks, so the API cannot be reached directly.
- The **API** is a single instance on purpose: sessions, rate limits and anti-scraping counters live in memory. Exam state, deadlines and answers live in PostgreSQL, so an API restart signs people out but loses no work.
- **Locally** the same API runs on file-backed H2 with the demo seed, so there is nothing to install besides Java and Node.

## Engineering highlights

| Area | What is in the code |
| --- | --- |
| API | Java 21, Spring Boot 4, plain `JdbcTemplate` SQL, Flyway migrations, H2 for development and PostgreSQL for production |
| Security | HttpOnly session cookies, CSRF and origin checks, per-session encryption of question payloads, a bot and scraping defender, audit log, keyed-hash invitation codes, encrypted payment-card settings, startup that refuses unsafe production values |
| Web Push | Implemented from the RFCs with only the JDK: VAPID (RFC 8292) and message encryption (RFC 8291), with unit tests |
| Frontend | React 19 and TypeScript on Vite and Vinext, hash routing with back-button support, scroll locking and a full-screen test player |
| Content pipeline | Question bank import with a dry-run validator, a versioned content-release API, and a deterministic generator for the demo content |
| Tests | JUnit tests, an HTTP smoke test, a restart-recovery test, rendered-page tests, and a full-stack run against a disposable PostgreSQL |
| Operations | Docker images for the API and the gateway, a manual gated release workflow, readiness checks that verify the deployed revision |

## CI/CD

Everything runs in GitHub Actions ([`.github/workflows`](.github/workflows)). Nothing deploys by itself: a release is a deliberate, gated action.

```mermaid
flowchart LR
    PR["Push or pull request"] --> CI["CI<br/>frontend, backend, full stack"]
    PR --> SEC["Security scans<br/>secrets, code, dependencies"]
    CI --> OK{"Both green on<br/>this exact commit?"}
    SEC --> OK
    OK -->|"manual: Deploy application"| REL["Railway deploy<br/>API, then frontend"]
    REL --> VER["Verify /health/ready<br/>reports the same commit"]
```

| Workflow | Trigger | What it does |
| --- | --- | --- |
| **CI** | Push to `main`, pull requests | **Frontend:** install, Prettier and ESLint (reported, not blocking yet), then build the production target and run rendered-HTML tests. **Backend:** Spotless format check, `mvn verify` (JUnit), then an HTTP smoke test and a kill-and-restart recovery test, on H2 and on a PostgreSQL service. **Full stack:** builds the production gateway and the API and runs both against a disposable PostgreSQL 18 (sign-in, cookies, cross-origin rejection, direct-API isolation, module endpoints, uploads surviving a restart). |
| **Security scans** | Push, pull requests, every Monday | Gitleaks for secrets, Semgrep (default, Java, TypeScript, React, OWASP rulesets) for code, Trivy plus `npm audit` for vulnerable libraries. Weekly, because new advisories appear without code changes. |
| **Deploy application** | Manual, `main` only | Refuses to run unless CI and the security scans succeeded for that exact commit. Stamps the commit into both build outputs, deploys the API then the frontend to Railway, and polls `/health/ready` until frontend and API both report that commit and the API answers. |
| **Publish content** | Manual | Validates, and optionally publishes, a reviewed question-bank release JSON with a scoped key that cannot sign in as anyone. Publishing is atomic and idempotent. |
| **Repository backup** | Nightly | Stores a verified `git bundle` of every branch and tag for 90 days. |

Choices worth noting: actions are pinned to commit SHAs, workflow permissions default to read-only, deploys to the `production` environment can be restricted to `main`, and migrations are forward-only and compatible with the previous version so a bad release rolls back by redeploying the previous revision. Setup is in [GitHub setup](docs/GITHUB_SETUP.md) and [Deployment](docs/DEPLOYMENT.md).

**Honest status:** the same checks run locally and pass (see [Checks](#checks)). The workflows themselves have not yet run on GitHub for this demo repository, because they need repository secrets and I have not pushed it. Expect to fix small things on the first run.

## Built with AI assistance

I built this with **Claude Code** as a pair programmer, and I want to be plain about how that worked, because it is part of the engineering story.

- **What I did:** decided what to build and how it should behave, designed the access model and the security posture, reviewed every change, ran it in a browser and on devices, and decided what shipped.
- **What the AI did:** wrote and refactored large amounts of code from those instructions, generated tests, hunted bugs, wrote the CI workflows and the documentation drafts, and did the repetitive cleanup, such as separating client-specific material out of this demo.
- **What kept it honest:** the test suite and the pipeline above. AI-written code is only accepted when it passes unit tests, the smoke and restart-recovery tests, the full-stack run and the security scans. Question content is never written by a model into the product: demo answers and explanations are **computed** by a deterministic generator, so they cannot be wrong in the way generated text can.
- **What the product does not do:** it contains no AI features and makes no calls to an AI service. AI was a development tool only.

If you are reviewing this as a portfolio piece, the useful signal is not that an assistant was involved, but that the work is organized so it can be verified: small checks, reproducible content, and gates that stop a bad change.

## Run it locally

Requirements: Java 21, Maven and Node.js 22.13 or later.

```bash
npm ci
cd backend && mvn spring-boot:run      # API on :8080, H2 database with demo data
```

In a second terminal:

```bash
npm run dev                             # the app on http://localhost:3000
```

The first start loads the demo school and the sample content. To start over, stop the API and delete `backend/local-data`. See [local setup](docs/LOCAL_SETUP.md) for other ports and details.

## Demo accounts and a guided tour

The login page has one-click buttons that fill these in.

| Role | Email | Password | What to try |
| --- | --- | --- | --- |
| Admin + Teacher | `admin@demo.test` | `Admin123!` | Access requests, who-has-access and revoke, people, finance |
| Teacher | `teacher@demo.test` | `Teacher123!` | Student progress, attendance, assignments |
| Student | `lilit@student.test` | `Student123!` | Everything open: banks, tests, books |
| Student | `aram@student.test` | `Student123!` | Access to one bank and one test only |
| Student | `mane@student.test` | `Student123!` | No access yet: ask for it, then approve it as the admin |
| Student | `david@student.test` | `Student123!` | An inactive student (archive and history) |

A five-minute tour:

1. Sign in as **Lilit**, open a question bank, answer a few questions, save one and open the error notebook.
2. Start a **practice test**, open the calculator window, finish a module and look at the score estimate.
3. Sign in as **Mane**: every bank is visible but locked. Request access to one.
4. Sign in as the **admin**, open the access page, approve Mane's request, and revoke Aram's test access. Switch the language to Armenian or Russian.
5. Back as **Mane**: the approved bank is now open.

These are public demo credentials. Never use this seed on a deployment that holds real data.

## Hosted demo

The same build runs as a public link on Railway: the production profile plus `APP_DEMO_HOSTED=true`. In that mode:

- the demo seed is allowed and loads on the first start of an empty database;
- the shared demo accounts are **locked**: their password, email and status cannot be changed, so one visitor cannot lock out the next;
- everything else keeps the strict production checks (HTTPS cookies, origin secrets, PostgreSQL only, no bearer auth).

Visitors can still add data. To reset the demo, delete the API's database and restart it: it reseeds itself. The step-by-step is in [docs/HOSTED_DEMO.md](docs/HOSTED_DEMO.md).

## The demo content

The banks and tests are original and generated by [`backend/scripts/demo/build_demo_content.py`](backend/scripts/demo/build_demo_content.py):

- 52 + 23 math questions from seeded templates across Algebra, Advanced Math, Problem-Solving and Data Analysis, and Geometry and Trigonometry. Every answer and explanation is computed, never typed by hand, and some questions include SVG figures.
- 8 + 12 short Reading and Writing questions written for the demo.
- Two short practice tests with four modules each.

The generator writes `backend/src/main/resources/demo-content/*.json`, and the backend loads them on first start through the same import and test-creation code an admin would use ([`DemoContentSeeder`](backend/src/main/java/dev/satacademy/demo/DemoContentSeeder.java)). Re-run the script to regenerate the files. The question format is in [docs/QUESTION_BANK_FORMAT.md](docs/QUESTION_BANK_FORMAT.md).

## What was removed from the real project

- All third-party question content, the tools that extracted it, and the licensed images.
- The Desmos graphing calculator API key. The calculator window explains how to enable it: set `NEXT_PUBLIC_DESMOS_API_KEY` to a key you obtain from Desmos before building. A key is not needed for anything else.
- The client's name, logo, contact details, domain, hosting identifiers, staff, students and payment data.
- The client's private deployment configuration. The workflows are kept but need your own secrets (see [deployment](docs/DEPLOYMENT.md)).

## Repository layout

| Path | Purpose |
| --- | --- |
| `app/`, `public/` | Frontend screens and static assets |
| `backend/` | Java API, Flyway migrations, demo content generator and API test scripts |
| `deploy/` | Production frontend gateway (Node) |
| `worker/` | Cloudflare worker used by the development server |
| `tests/` | Rendered-page and full-stack runtime tests |
| `.github/workflows/` | CI, security scans, gated release, content release and source backup |
| `docs/` | Local setup, deployment, hosted demo, accounts, devices and the question format |

## Checks

```bash
npm test                                      # build and rendered-page tests
mvn -B -ntp -f backend/pom.xml verify         # unit tests and formatting
python3 backend/scripts/smoke_test.py         # against a running backend
```

CI also runs the smoke test on H2 and PostgreSQL, an API restart-recovery test, and a full-stack run of the production gateway and API against a disposable PostgreSQL 18. See [GitHub setup](docs/GITHUB_SETUP.md).

## Documentation

- [Local setup](docs/LOCAL_SETUP.md)
- [Hosted demo on Railway](docs/HOSTED_DEMO.md)
- [Deployment and operations](docs/DEPLOYMENT.md)
- [GitHub release setup](docs/GITHUB_SETUP.md)
- [Accounts, roles and communication](docs/ACCOUNTS.md)
- [iPad and home-screen behavior](docs/IPAD_AND_HOME_SCREEN.md)
- [Question-bank format](docs/QUESTION_BANK_FORMAT.md)
- [Security policy](SECURITY.md)

## Copyright

© 2026 Andre Khachatryan. All rights reserved. This repository is published as a portfolio piece: no license is granted to use, copy, modify or distribute the code or the sample content.
