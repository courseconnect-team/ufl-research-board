---
name: verify
description: Run the Research Board for real, offline, and prove a change works in the browser. Use before saying a change to web/, api/ or web/e2e/ is done, and whenever asked to run, start or screenshot the app.
---

# Verify a change

The Stop hook only runs `scripts/check.sh` (API tests and the web build). It doesn't open a browser, so do that here.

## 1. Run the end-to-end tests

```bash
cd web && npx playwright test                    # everything
cd web && npx playwright test e2e/student.spec.ts  # one file while you work
```

This starts the Firebase Auth emulator, the API on a throwaway Postgres, and the web app, then stops them. It can take several minutes, so give the command a 10-minute timeout.

- **While you work**: run only the spec that covers your change, if there is one.
- **Before you finish**: run the whole suite once, after your last change to `web/` or `api/`. Sign-in, listings and applications share code, so a change in one can break another.
- **Skip it** if you changed neither, such as a docs edit. CI runs the suite on every PR anyway.

## 2. Start the app

For any change to a form, a page or the API, start the app in the background:

```bash
./dev.sh --emulator
```

It's ready when it prints "Research Board is running". The site is at http://localhost:3000, and sample accounts use the password `secret123` (`admin@test.edu` is the admin). Stop it when you're done.

Never leave out `--emulator`: plain `./dev.sh` signs in against production Firebase and sends real email.

## 3. Try good and bad data

Choose test data for this change yourself. Before you send anything, read the rules in the code (the `*Dtos.java` record, the service, and the form component) and write down each case with the result you expect:

| Case | Input | Expected |
|---|---|---|
| Good | Typical values | Saved, and still there after a reload |
| Good, at the limit | GPA `4.0`, weekly hours `40` | Saved |
| Bad, just past it | GPA `4.1`, weekly hours `41` | 400, `code: validation`, an `errors` entry for each field |
| Bad, missing or blank | No phone, name of only spaces | 400, `code: validation` |
| Bad, wrong type | GPA `"abc"`, broken JSON | 400, never a 500 |
| Not allowed | Wrong role, someone else's listing, no token | 403, or 401 with no token |
| Breaks a rule | Applying twice | 409, `code: already-applied` |

These rows are examples from the application form. Use the ones that fit the change, and add cases for what's specific to it.

- **A bad case passes only if it fails the way you predicted.** A 400 for a different field, or a 500, is a finding.
- **Change one thing at a time** from an input that works, so you know what caused the failure.
- **Check nothing was saved** after a rejected request, by reading the data back.
- **Test the form and the API separately.** In the browser, the message should show next to the right field and the typed values should stay. Then send the same bad input straight to the API, because anyone can skip the form.

To call the API, get a token for a sample account from the emulator:

```bash
token() { curl -s "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"secret123\",\"returnSecureToken\":true}" | jq -r .idToken; }

curl -s -w '\n%{http_code}\n' -X PATCH http://localhost:8080/api/v1/me \
  -H "Authorization: Bearer $(token alex.chen@example.com)" \
  -H 'Content-Type: application/json' -d '{"gpa":5}'
```

The sample accounts are in `api/src/main/resources/sample-data.json`. Only send test data to `localhost`, with made-up names and `@test.edu` addresses.

If a case shows a bug or a rule no test covers, add it to the API or e2e tests, so it's checked every time. If the bug is outside your task, report it instead of fixing it.

## 4. Look at it

Open the page in a browser and take a screenshot of the working case and of one error.

## 5. Report

Give the table of cases with a column for what actually happened, including any that surprised you. Say which commands you ran and paste the pass and fail counts. If something couldn't run, say so instead of calling it verified.

## If it won't start

- **"Port already in use"**: 3000, 8080 and 9099 must be free. Stop only what you started.
- **BindException in the API tests**: they use mail port 3025, so never run two copies at once.
- **"Gradle requires JVM 17 or later"**: set `JAVA_HOME` to a JDK 21.
- **Chrome not found**: Playwright looks for `/opt/google/chrome/chrome`. In a cloud session the setup script should have linked it. Say so if it's missing.
