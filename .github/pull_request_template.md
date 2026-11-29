## What and why

## Side-case checklist (tick or write "n/a")
- [ ] Permissions: who can call this? A student, another teacher, an admin, someone not logged in. Tested each.
- [ ] Data of minors, contacts or money is not written to logs or error messages.
- [ ] Audit log entry added for any admin or teacher change to a person, score, payment or group.
- [ ] Works with 100 students + 10 teachers online (no per-request heavy queries, no unbounded lists).
- [ ] Exam-season spike: no new polling loop, no large uploads through the app server.
- [ ] Mobile and iPad layout checked (no sideways scrolling).
- [ ] Database change has a migration and a rollback note.
- [ ] No secrets, keys, licensed PDFs or real student data in the diff.
