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

This starts the Firebase Auth emulator, the API on a throwaway Postgres, and the web app, then stops them. It can take several minutes, so give the command a 10-minute timeout. Run the whole suite once before you finish.

## 2. Look at the change yourself

For anything a user can see, start the app in the background, open the page in a browser and take a screenshot:

```bash
./dev.sh --emulator
```

It's ready when it prints "Research Board is running". The site is at http://localhost:3000, and sample accounts use the password `secret123` (`admin@test.edu` is the admin). Stop it when you're done.

Never leave out `--emulator`: plain `./dev.sh` signs in against production Firebase and sends real email.

## 3. Report

Say which commands you ran and paste the pass and fail counts. If something couldn't run, say so instead of calling it verified.

## If it won't start

- **"Port already in use"**: 3000, 8080 and 9099 must be free. Stop only what you started.
- **BindException in the API tests**: they use mail port 3025, so never run two copies at once.
- **"Gradle requires JVM 17 or later"**: set `JAVA_HOME` to a JDK 21.
- **Chrome not found**: Playwright looks for `/opt/google/chrome/chrome`. In a cloud session the setup script should have linked it. Say so if it's missing.
