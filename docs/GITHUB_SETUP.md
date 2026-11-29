# GitHub releases

The production deployment and content-publish workflows are in [`.github/workflows`](../.github/workflows). Keep automatic source deploys turned off in Railway so the release workflow controls application deployments.

## Configure the production environment

1. In GitHub, open **Settings → Environments** and create `production`. Restrict deployments to `main` when the repository plan supports deployment branch policies.
2. In the Railway project, create a project token scoped to its `production` environment. Add it directly to the GitHub environment as the `RAILWAY_TOKEN` secret.
3. Add the environment variables below. Service names or IDs are accepted.

| Variable | Value |
| --- | --- |
| `RAILWAY_PROJECT_ID` | Production Railway project ID |
| `RAILWAY_API_SERVICE` | `api` |
| `RAILWAY_FRONTEND_SERVICE` | `frontend` |
| `SAT_PUBLIC_ORIGIN` | Production HTTPS origin, with no trailing slash |

## Release

1. Merge the changes into `main`. Check that **CI** and **Security scans** passed for that revision.
2. Open **Actions → Deploy application** and run it on `main`.
3. Confirm both services report the same revision through the public readiness checks.

The **CI** workflow must pass its frontend, backend and **Full stack runtime** jobs. The runtime job boots the built frontend gateway and Java API with production settings against a disposable PostgreSQL 18 service. It checks HTML and JavaScript delivery, home-screen files, API forwarding, sign-in and sign-out, Secure/HttpOnly cookies, cross-origin write rejection, direct API isolation, absence of demo content, all workspace module endpoints, and readiness during an API restart. It also verifies that uploaded bytes, card settings encrypted with the configured key, and the VAPID public key survive an API restart. It never deploys or reads production credentials.

For a local runtime check, first build both targets, provide an empty local PostgreSQL database named `sat_stack_ci`, set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD`, then run `npm run test:stack`. The check refuses non-local URLs or other database names and requires an empty database. The normal `npm test` remains available without PostgreSQL.

Dependency PRs should be updated to the current `main`, reviewed and merged individually after all checks pass. Major framework and runtime upgrades need targeted compatibility testing. Run the main-branch checks again on the merged revision before deploying.

Use **Publish content** for a reviewed release package stored in the repository. See the [deployment guide](DEPLOYMENT.md) for the manifest format.
