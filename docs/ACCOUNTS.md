# Accounts and communication

## Roles

Students see their own progress and content they have been granted access to. Teachers can review students assigned to them. Administrators manage accounts, assignments between teachers and students, and access grants. Authorization is enforced by the API.

Production enables the full workspace: accounts, question banks, practice tests, books, assignments, attendance, finance, messages and notification controls. The optional `APP_FEATURES_TESTS_ONLY=true` setting hides the tuition modules when a reduced workspace is deliberately required.

## First administrators

Create the first owner on an empty production database with the one-time offline bootstrap in the [deployment guide](DEPLOYMENT.md). It requires a generated password of at least 18 characters and refuses to run with a web server or existing users. Remove bootstrap variables after use.

The owner invites the second administrator through **People → Add person → Admin**. Verify the invitation, activation and sign-in before adding students. Use real administrator addresses and individual passwords.

## Invitations and password resets

Administrators invite accounts with an email address and role. The recipient receives an activation code and sets their own password and contact details. Codes expire, have a limited number of attempts and are stored using a keyed hash. Passwords are BCrypt hashed. Password reset ends existing sessions.

Local development uses mail test mode with synthetic accounts. Production forbids mail test mode and delivers messages through the Resend outbox. Configure the verified sender and sending key described in the deployment guide. Real delivery, spam placement and reset links must be checked on the production hostname before enrolling students.

## Sessions and retention

Sessions are held in API memory. An API restart requires signing in again. Saved questions, answers, exam deadlines and progress remain in PostgreSQL. Keep the API at one replica until shared sessions and rate limits are implemented.

Deactivation blocks sign-in while retaining records and progress. It is not data erasure. Define retention and deletion procedures for student and guardian contact details before enrollment. Avoid personal data, message content, activation codes and credentials in logs.

## Optional communication features

The demo includes teacher-student chat, groups controlled by staff, attachments, unread alerts and push support. Production uses the same communication features with persistent upload storage. Review access, moderation, retention and notification settings before enrollment. See the [device guide](IPAD_AND_HOME_SCREEN.md) for the push and home-screen behavior.
