# Local development

This is the complete local source-code project. The React frontend is in `app/`, the Java/Spring Boot backend is in `backend/`, and versioned schema migrations are in `backend/src/main/resources/db/migration/`.

The local default uses file-backed H2 under `backend/local-data/db`. On the first start of an empty database the backend loads the demo school (people, groups, chats, attendance, payments, activity) and the **original sample content** (four question banks and two short practice tests) from `backend/src/main/resources/demo-content/`. Uploaded files stay in `backend/local-data/uploads`. PostgreSQL and the same Flyway migrations are used for the production profile.

To start over, stop the backend and delete `backend/local-data`.

## Start

Open two terminals in this folder (run `npm ci` once first):

1. `cd backend && mvn spring-boot:run`
2. `npm run dev`
3. Open `http://localhost:3000`

| Role | Email | Password | Access |
| --- | --- | --- | --- |
| Admin + Teacher | admin@demo.test | Admin123! | Everything |
| Teacher | teacher@demo.test | Teacher123! | Assigned students |
| Student | lilit@student.test | Student123! | All banks and tests |
| Student | aram@student.test | Student123! | The first bank and first test only |
| Student | mane@student.test | Student123! | None yet (request it, then approve as admin) |
| Student | david@student.test | Student123! | Inactive (archived) student |

## Other ports

The frontend proxies `/api` to `http://localhost:8080`. To use another backend port, start it with `--server.port=8081` and run the frontend with `SAT_API_URL=http://localhost:8081 NEXT_PUBLIC_API_URL=/api npm run dev`. The backend trusts `http://localhost:3000` by default, so for another frontend port set `APP_ALLOWED_ORIGINS` to that origin.

## Regenerating the sample content

`python3 backend/scripts/demo/build_demo_content.py` rewrites `demo-content/banks.json` and `tests.json`. The output is deterministic.

## The calculator

The Desmos calculator needs an API key, and none ships with this repository. Without one the calculator window explains how to enable it. To use it, get a key from Desmos and run the frontend with `NEXT_PUBLIC_DESMOS_API_KEY` set (it is read at build time).

The sign-in box can offer these accounts as one-click buttons: start the dev server with `NEXT_PUBLIC_SHOW_DEMO=1`. This works only in development; a production build leaves the list out whatever the setting.

## Functional modules

- Public homepage and login
- English, Armenian and Russian interface switching
- Role-aware Admin/Teacher/Student workspaces
- Student directory with live search and payment-cycle status
- Editable tuition groups
- Private/group messaging and PDF/image uploads
- Homework creation and student submissions
- Session attendance with Present, Absent and Cancelled states
- Payment recording using the approved payment-date settlement rule
- In-app notifications and read status

Use the default local profile and fake data for development. See [deployment](DEPLOYMENT.md) to configure the production profile.
