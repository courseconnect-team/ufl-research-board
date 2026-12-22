# Launch runbook

How to put the Research Board into production for the first time.

| Piece | Where it runs | Why |
|---|---|---|
| Sign-in | A new Firebase project, `research-board-prod` | Separate from CourseConnect's users. The Firebase project is also a Google Cloud project, so everything below can live in it. |
| API (`api/`) | Cloud Run, from `api/Dockerfile` | Runs the container, scales to zero, and needs no servers to manage. |
| Database | Cloud SQL for PostgreSQL 16 | Managed Postgres with daily backups. The API connects over IAM, so the database never needs a public allowlist. |
| Web (`web/`) | Vercel | The team already uses it for CourseConnect. |
| Email | Any SMTP server (Gmail with an app password works) | Sends the decision and approval emails. |

Region: `us-east1` (South Carolina), the closest to Florida. Use the same region everywhere.

Plan for an afternoon. Steps 1 to 9 happen once. For later releases, see [Releasing changes later](#releasing-changes-later).

---

## 0. Before you start

- **A Google account** that can create Cloud projects and attach billing. Cloud SQL needs a billing account, though Cloud Run has a free tier.
- **The `gcloud` CLI**: install it from https://cloud.google.com/sdk/docs/install, then run `gcloud auth login`.
- **The `firebase` CLI**: `npm i -g firebase-tools`, then `firebase login`.
- **A Vercel account** with access to the team.
- **The repo on GitHub**, so Vercel can build from it:
  ```bash
  cd research-board
  gh repo create courseconnect-team/research-board --private --source . --push
  ```

Set these for the rest of the shell session:

```bash
export PROJECT_ID=research-board-prod     # must be globally unique; add a suffix if taken
export REGION=us-east1
export ADMIN_EMAIL=you@ufl.edu            # becomes the first admin
```

## 1. Firebase project (sign-in)

> **Done on 2026-12-15.** Project `research-board-prod` exists with Email/Password sign-in enabled (deployed from `firebase.json` with `firebase deploy --only auth --project prod`). Google sign-in was turned off on 2026-12-15; the site only offers email and password. The web config is in `web/.env.production`. Still to do here: attach billing (item 4).

1. In https://console.firebase.google.com, click **Add project** and create it with the ID `$PROJECT_ID`. Google Analytics isn't needed.
2. Under **Build → Authentication → Get started → Sign-in method**, enable **Email/Password**. Leave Google off; the site doesn't offer it.
3. Under **Project settings → General → Your apps**, add a **Web app**. Copy its config values: `apiKey`, `authDomain`, `projectId` and `appId`. They go into Vercel in step 5. These values are public by design; they identify the project but don't grant access to anything.
4. Under **Project settings → Usage and billing**, attach a billing account. Cloud SQL needs one.

Point `gcloud` at the project and turn on the services used below:

```bash
gcloud config set project $PROJECT_ID
gcloud services enable run.googleapis.com sqladmin.googleapis.com \
  secretmanager.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com
```

## 2. Database (Cloud SQL)

> **Done on 2026-12-15.** Instance `research-board-db` (Postgres 16, `db-f1-micro`, us-east1, daily backups at 07:00 UTC), database and user `research_board`, secrets `db-password` and `smtp-password` (CourseConnect's Gmail app password, shared on purpose).

```bash
gcloud sql instances create research-board-db \
  --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-f1-micro \
  --region=$REGION --storage-size=10 --storage-auto-increase \
  --backup-start-time=07:00          # daily backups at 07:00 UTC (3am Eastern)

gcloud sql databases create research_board --instance=research-board-db

# The app's database user. Keep the password only in Secret Manager.
DB_PASSWORD=$(openssl rand -base64 24)
gcloud sql users create research_board --instance=research-board-db --password="$DB_PASSWORD"
printf %s "$DB_PASSWORD" | gcloud secrets create db-password --data-file=-
unset DB_PASSWORD
```

`db-f1-micro` is the smallest shared-core tier, about ten dollars a month, and it's enough for launch. It allows only a small number of connections, which is why step 4 caps the API's connection pool.

You don't need to create tables. Flyway creates the schema and seeds the departments the first time the API starts.

## 3. Email (SMTP)

The API sends four emails, all best-effort: a mail failure is logged and never blocks the change it's about.
- Approval or denial of an application, to the student.
- A new faculty request, to every admin.
- The decision on a faculty request, to the requester.

To use Gmail (the same approach CourseConnect uses):
1. Use a dedicated account, such as the one CourseConnect already sends from. Turn on 2-Step Verification for it.
2. Create an **app password** at https://myaccount.google.com/apppasswords.
3. Store the app password as a secret:

```bash
printf %s 'the-16-char-app-password' | gcloud secrets create smtp-password --data-file=-
```

Any other SMTP provider works the same way: change `SMTP_HOST`, `SMTP_PORT` and the username in step 4.

## 4. API (Cloud Run)

> **Done on 2026-12-15.** Live at `https://research-board-api-11895226768.us-east1.run.app`, with `BOOTSTRAP_ADMIN_EMAIL=cbobda@ece.ufl.edu` and mail from `courseconnect.team@gmail.com`. CORS is still the placeholder until step 6.

Create an identity for the API that can only reach the database and read its two secrets:

```bash
gcloud iam service-accounts create research-board-api --display-name="Research Board API"
SA=research-board-api@$PROJECT_ID.iam.gserviceaccount.com

gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member=serviceAccount:$SA --role=roles/cloudsql.client
for s in db-password smtp-password; do
  gcloud secrets add-iam-policy-binding $s \
    --member=serviceAccount:$SA --role=roles/secretmanager.secretAccessor
done
```

Deploy the API. Cloud Build builds `api/Dockerfile`, so you don't need Docker locally:

```bash
INSTANCE=${PROJECT_ID}:${REGION}:research-board-db   # braces matter in zsh: $VAR:u means "uppercase"

gcloud run deploy research-board-api \
  --source api --region $REGION \
  --service-account $SA \
  --allow-unauthenticated \
  --memory 1Gi --cpu 1 --cpu-boost \
  --min-instances 0 --max-instances 3 \
  --set-secrets DB_PASSWORD=db-password:latest,SMTP_PASSWORD=smtp-password:latest \
  --set-env-vars "\
DB_URL=jdbc:postgresql:///research_board?cloudSqlInstance=$INSTANCE&socketFactory=com.google.cloud.sql.postgres.SocketFactory,\
DB_USERNAME=research_board,\
SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE=5,\
FIREBASE_PROJECT_ID=$PROJECT_ID,\
BOOTSTRAP_ADMIN_EMAIL=$ADMIN_EMAIL,\
SMTP_HOST=smtp.gmail.com,SMTP_PORT=587,SMTP_AUTH=true,SMTP_STARTTLS=true,\
SMTP_USERNAME=the-sending-account@gmail.com,MAIL_FROM=the-sending-account@gmail.com,\
CORS_ALLOWED_ORIGINS=https://placeholder.invalid,\
SPRINGDOC_API_DOCS_ENABLED=false,SPRINGDOC_SWAGGER_UI_ENABLED=false"
```

What some of these flags do:
- **`--allow-unauthenticated`** makes the service reachable from the internet. It doesn't skip sign-in: every `/api/v1` call still needs a Firebase token from *this* project.
- **`--max-instances 3` with a pool of 5** keeps the API to at most 15 database connections, within what `db-f1-micro` allows.
- **`--min-instances 0`** costs nothing when idle, but the first request after a quiet period takes several seconds while the API starts. Before a busy period, such as the start of a semester, switch to `--min-instances 1`. It costs a little more, and requests stay fast.
- **CORS starts as a placeholder**, because the web address doesn't exist until step 5. Step 6 sets the real value.
- **Swagger is off in production.** Set the two `SPRINGDOC_*` variables to `true` if you want the docs online.

Check that it's up. The command prints the service URL; call it `API_URL`:

```bash
API_URL=$(gcloud run services describe research-board-api --region $REGION --format='value(status.url)')
curl $API_URL/actuator/health          # {"status":"UP",...}
curl $API_URL/api/v1/departments       # the 10 departments: Flyway ran
curl -i $API_URL/api/v1/listings       # 401: needs a token
```

If health isn't UP, read the logs: `gcloud run services logs read research-board-api --region $REGION --limit 100`.

## 5. Web (Vercel)

> All five `NEXT_PUBLIC_*` values are already committed in `web/.env.production`, which Next.js reads in production builds. Vercel needs no environment variables; only set them there to override.

1. In Vercel, choose **Add New → Project** and import `courseconnect-team/research-board`.
2. Set **Root Directory** to `web`. The framework is detected as Next.js; keep the default build settings.
3. Under **Environment Variables**, add the following for the **Production** environment:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_FIREBASE_API_KEY` | from step 1.3 |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | from step 1.3 (`$PROJECT_ID.firebaseapp.com`) |
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | `$PROJECT_ID` |
   | `NEXT_PUBLIC_FIREBASE_APP_ID` | from step 1.3 |
   | `NEXT_PUBLIC_API_URL` | `$API_URL/api/v1` |

   `NEXT_PUBLIC_*` values are baked in at build time, so if you change one, redeploy.
4. Click **Deploy**. Note the production address, for example `https://research-board.vercel.app`; call it `WEB_URL`.

## 6. Connect the two

> **Done on 2026-12-15.** Site: `https://ufl-research-board.vercel.app` (was `research-board-ten.vercel.app`; switched on 2026-12-22). It's set as `CORS_ALLOWED_ORIGINS` on the API and added to Firebase's authorized domains (with `localhost`).

```bash
WEB_URL=https://research-board.vercel.app     # your actual Vercel production URL

# Let the web app call the API from the browser.
gcloud run services update research-board-api --region $REGION \
  --update-env-vars CORS_ALLOWED_ORIGINS=$WEB_URL
```

To allow more than one origin later, such as a custom domain, change the list separator, because commas split variables in `gcloud`:
`--update-env-vars "^@^CORS_ALLOWED_ORIGINS=https://a.example,https://b.example"`.

Then, in the Firebase console, go to **Authentication → Settings → Authorized domains** and add the Vercel domain without `https://`. Without it, Firebase rejects some sign-in flows from the site with `auth/unauthorized-domain`.

A **custom domain** is optional. Add it in Vercel, then add it to both the CORS list and Firebase's authorized domains.

## 7. Create the first admin

The account with `BOOTSTRAP_ADMIN_EMAIL` becomes ADMIN the first time it signs in, but **only with a verified email**. That stops anyone else from signing up with the same address.

Sign up on the site with that email and a password, click the link in the verification email, then **sign out and back in**. That refreshes the token, so it carries the verified flag.

Check it worked: the nav shows an **Admin** link. Other admins can then be promoted under **Admin → Users**.

## 8. Smoke test production

Use a real student account and a real faculty account, on separate browsers or one private window:

- [ ] **Student:** signs up and sees the positions page. The nav shows "My applications" and no "Manage".
- [ ] **Faculty sign-up:**
  - The "awaiting approval" banner shows.
  - The admin gets the "Faculty account request" email.
  - The request appears in **Admin → Faculty requests** with a badge count.
- [ ] **Admin approves:** the faculty member gets the approval email, and after a reload sees **Manage**.
- [ ] **Faculty posts a position:** it appears on the board for the student.
- [ ] **Student applies:** the card switches to "Applied · Pending", and there's no way to apply again.
- [ ] **Faculty approves the applicant:** the student gets the email, and My applications shows "Approved".
- [ ] **Isolation:** a CourseConnect login doesn't work here. The accounts are separate.

If an email doesn't arrive, look for `Failed to send` in the API logs. Usually the SMTP password or the From address is wrong.

## 9. Point CourseConnect at it

In the CourseConnect repo:
- Change the **Research** nav item (`src/hooks/useGetItems.ts`) to an external link to `WEB_URL`.
- Replace the research section of `/status` (`useStudentResearchApplications`) with a link: "View your research applications on the Research Board".
- After about two weeks of the new site running, remove the old research code, its Firestore rules and the `sendStatusUpdateToApplicant` email.

The old Firestore research data stays where it is. Nothing is migrated.

---

## Releasing changes later

- **Web:** every push to `main` deploys to production on Vercel. Pull requests get preview builds, but previews have no API configured, so they're only for checking layout.
- **API:** deploys automatically. On a push to `main` that changes anything in `api/`, the CI workflow's `deploy-api` job runs after the API, web and end-to-end tests pass, then checks the health endpoint. To redeploy without a code change, use **Actions → CI → Run workflow** on `main`.
  - GitHub signs in to Google with Workload Identity Federation (pool `github`, provider `research-board`). Google only accepts tokens from `courseconnect-team/research-board` on `main`, and no key is stored in GitHub.
  - It deploys as `github-deployer@research-board-prod.iam.gserviceaccount.com`, which has Cloud Run Source Developer and may act as the API's account and the build account; nothing else (no database, no secrets).
  - By hand, if ever needed: `gcloud run deploy research-board-api --source api --region us-east1 --project research-board-prod`.
  Environment variables and secrets carry over from the previous revision. On startup, Flyway applies any new `db/migration/V*__*.sql` files before serving traffic. Run instances wait their turn on a database lock, so a migration is never applied twice.
- **Migrations are forward-only.** Never edit a migration that has been deployed; add a new `V<n>__...sql` instead. Before a risky migration, take a backup on demand:
  `gcloud sql backups create --instance=research-board-db`.

## Rolling back

- **API:** send traffic back to the previous revision. It switches instantly, with no rebuild:
  ```bash
  gcloud run revisions list --service research-board-api --region us-east1
  gcloud run services update-traffic research-board-api --region us-east1 --to-revisions=<previous-revision>=100
  ```
  Rolling back code doesn't undo a migration. A new column the old code ignores is harmless, but a dropped or renamed one isn't. That's another reason to keep migrations additive.
- **Web:** in Vercel, go to **Deployments**, pick the previous one, and choose **Instant Rollback**.
- **Database:** to restore a backup, use `gcloud sql backups list --instance=research-board-db`, then `gcloud sql backups restore`. Restoring overwrites the instance, so do it only for real data loss.

## Where to look when something's wrong

| Symptom | Likely cause |
|---|---|
| Every API call is 401 | `FIREBASE_PROJECT_ID` doesn't match the project the web app signs into. |
| The browser console shows a CORS error | `CORS_ALLOWED_ORIGINS` doesn't exactly match the web origin: scheme, host, and no trailing slash. |
| `auth/unauthorized-domain` when signing in | The domain is missing from Firebase's authorized domains. |
| The API won't start and the logs mention Cloud SQL | The service account lacks `roles/cloudsql.client`, or the instance name in `DB_URL` is wrong. |
| "Too many connections" in the logs | Lower `SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE` or `--max-instances`, or move to a larger tier. |
| Emails don't arrive | `Failed to send` in the logs. Check `SMTP_*` and `MAIL_FROM`; Gmail requires `MAIL_FROM` to be the sending account. |
| The first page load is slow after a quiet period | A cold start. Use `--min-instances 1`. |

Logs: `gcloud run services logs read research-board-api --region us-east1`, or open Cloud Run in the console. Web logs are in the Vercel dashboard.
