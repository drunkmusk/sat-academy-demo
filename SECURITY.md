# Security policy

The real system this demo was cut from holds names, phone numbers and payment details of students, including minors, so it is built to protect them. **In this demo repository every person and record is fictional.**

**Report a problem privately** through GitHub's private vulnerability reporting (Security → Advisories) on this repository; do not open a public issue. Include what you found, how to reproduce it, and which account you used.

Automated testing is only allowed against your own local or staging copy with fake data.

---

# How the platform is protected (engineering notes)

## Sign-in and sessions
* Password login (BCrypt) and optional **Sign in with Google** (OpenID Connect). Google only signs in an email that already belongs to an invited, activated, active account; it never creates one. The server verifies the ID token itself (signature against Google's keys, issuer, audience, expiry, verified email, one-time nonce). Enable it by setting `GOOGLE_CLIENT_ID`.
* Sessions are **opaque random ids in an HttpOnly, SameSite cookie** (not JWT, not localStorage). Scripts on the page, including injected ones, cannot read it. The server keeps only a SHA-256 hash of each id, so sessions can be ended instantly (deactivated account, password change, "one device per student") and expire after 8 h idle / 24 h total.
* Password change ends every other device. Login and password-reset endpoints are rate limited per address, and an account is locked for 5 minutes after 5 wrong passwords.

## Requests
* **CSRF**: every state-changing call needs the `X-Requested-With` header and an allowed `Origin`; cookies are SameSite. CORS lists exact origins (no wildcards).
* **Flood control**: per-session and per-address limits. Responses carry `Cache-Control: no-store`, a locked-down CSP for the API, nosniff, frame denial, HSTS, Permissions-Policy.
* Errors never leak SQL, class names or stack traces; details go to the server log.
* Roles are enforced on the server for every action (a student cannot record payments, edit groups, see other students, payments or attendance, or open other people's files). Uploads are limited to safe types and 25 MB; stored names are random; downloads of non-image/PDF files are forced to download.

## Protecting the question banks and practice tests
* **Per-session encryption**: question, explanation and exam payloads are sealed with AES-256-GCM using a key that exists only for the signed-in session. The Network tab, HAR files and simple scrapers only see ciphertext.
* **Defender (AntiScrape)**: refuses known AI crawlers and automation tools by User-Agent; watches the reading pace and volume of each account (too fast, machine-like rhythm, hundreds of different questions per hour); three strikes pause the account and end its sessions; everything is written to the audit log (`GET /api/security/events`, admins only). `robots.txt` also disallows AI crawlers.
* Students need an approved access grant per bank/test, and answers are revealed only after an attempt.
* **Limit that no software can remove**: a person who is allowed to see a question can always photograph or retype what is on their screen. The goal is to stop bulk copying, make it expensive and make it visible, not to make viewing impossible.

## Before going live

Follow the [deployment guide](docs/DEPLOYMENT.md) for configuration, owner bootstrap,
post-deployment verification and backlog. Verify staff MFA through the chosen access policy and test
account recovery. Use isolated synthetic data for prelaunch validation.

## Logging (connect it to your host later)
* `backend/logs/app.json` contains structured application logs for up to 30 days and `backend/logs/audit.json` contains restricted audit events for up to 90 days. Railway collects console output with the `json` profile. `LOG_DIR` controls the local file paths.
* API events record request ID, method, route template, status and elapsed time. Successful high-volume requests are sampled. Audit events carry the actor ID when available. Browser events use a short allowlist with fixed event names and omit exception text.
* Never logged: request bodies, passwords, session ids, tokens, card numbers, query values.
* Security events (blocked bots, scraping strikes) are also in the `security_events` table and `GET /api/security/events`.
