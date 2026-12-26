# Research Board

`README.md` covers setup and the API; `docs/launch.md` covers production.

## Checks

- `bash scripts/check.sh` runs the API tests and the web build. Run one copy at a time, because the API tests share a fixed mail port.
- `cd web && npx playwright test` runs the end-to-end tests. `check.sh` leaves them out because they're slow, but CI requires them, so run them before you say a change is done. The `verify` skill has the details.

## Rules

- Start the app with `./dev.sh --emulator`, never plain `./dev.sh`. The plain version signs in against production Firebase, writes to a shared database and sends real email.
- Change the schema by adding a new `V<n>__*.sql`, and never edit an existing one. Once production has run a file, the API won't start if that file changes.
- Keep migrations additive: no dropping or renaming columns. Rolling back the API doesn't roll back the database, so the old code has to work with the new schema.
- Don't deploy, merge or push to `main`. Merging to `main` puts the website live, and the API too if `api/` changed, so a person decides when.
- Don't delete, skip or loosen a test to get a pass. One person maintains this repo, so the tests are the main safeguard. If a test looks wrong, say why and leave it failing.
- Use made-up names and `@test.edu` addresses in tests and sample data. The repo is public.
