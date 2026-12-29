# Research Board

A standalone site where students find and apply to research positions, and faculty post them and review applicants. It was split out of CourseConnect.

| Part | Stack |
|---|---|
| `web/` | Next.js (App Router), React, MUI, TanStack Query |
| `api/` | Spring Boot 4 (Java 21) REST API, Spring Security resource server, JPA |
| Database | PostgreSQL 16, schema managed by Flyway (`api/src/main/resources/db/migration`) |
| Auth | Firebase Auth in the board's **own** Firebase project, separate from CourseConnect's. Roles (STUDENT, FACULTY, ADMIN) live in Postgres. |

## Deploying

Production runs on Cloud Run (API), Cloud SQL (Postgres), Vercel (web) and a dedicated Firebase project (sign-in). See [docs/launch.md](docs/launch.md) for the first launch, releases and rollback.

## Key rules
- **One application per user per listing.** The database enforces it (`uq_application_listing_applicant`), and the API returns `409` on a second attempt. Students can't re-apply.
- **Faculty accounts need admin approval.** A faculty sign-up creates a pending `faculty_request`, and the account can't post until an admin approves it.

## API

All endpoints are under `/api/v1` and need a Firebase ID token (`Authorization: Bearer …`), except `GET /departments` and `GET /meta/options`. Errors are RFC 7807 `ProblemDetail` bodies with a machine-readable `code` (for example `already-applied`, `request-pending` or `validation`, plus an `errors` map of fields). The full spec is at `/swagger-ui.html`.

| Area | Endpoints |
|---|---|
| Listings | `GET /listings?department=&level=&term=&q=&page=&size=`, `GET/PUT/DELETE /listings/{id}`, `POST /listings` (faculty). `PUT` takes an optional `version` (from the listing you read) and answers `409` `listing-changed` if someone else has saved since |
| Listing images | `PUT/DELETE /listings/{id}/image` (the listing's faculty; the body is a JPEG or PNG file, at most 2 MB and 8 megapixels), `GET /listing-images/{imageId}` (any signed-in user) |
| Applications | `POST /listings/{id}/applications` (students, once), `GET /listings/{id}/applications` and `PATCH /applications/{id}/status` (the listing's faculty), `GET /me/applications` |
| Profile | `GET/PATCH /me` |
| Faculty approval | `POST/GET /me/faculty-request`, `GET /admin/faculty-requests[?status=]`, `GET /admin/faculty-requests/pending-count`, `POST /admin/faculty-requests/{id}/approve\|deny` |
| Users (admin) | `GET /admin/users?q=&role=`, `PATCH /admin/users/{id}/role` |

## Running locally

One command from the repo root starts the API and the website, and Ctrl+C stops them:

```bash
./dev.sh             # shared dev database in Cloud SQL + real Firebase sign-in
./dev.sh --emulator  # fully offline: throwaway Postgres + Firebase Auth emulator
```

**Default (`./dev.sh`).** The API connects to `research_board_dev`, a separate database on the same Cloud SQL server as production. Production's database (`research_board`) is never touched, and emails are sent for real through the live site's Gmail account (`courseconnect.team@gmail.com`, password from the `smtp-password` secret), so anyone in the dev data can receive them. To catch them instead, run `DEV_EMAIL=mailpit ./dev.sh` with [Mailpit](https://mailpit.axllent.org/docs/install/) installed (Arch: `yay -S mailpit-bin`) or Docker running, and read them at http://localhost:8025. Sign-in uses the real `research-board-prod` Firebase project, so use a real email if you need to verify it or reset a password. The first run also adds sample positions to the dev database: eleven made-up positions from five made-up faculty, with applicants in every status, from the same `sample-data.json`. They're added straight to the database, so no email is sent. The faculty use plus-addresses of the CourseConnect Gmail inbox (for example `courseconnect.team+priya.raman@gmail.com`): sign up on the local site with one, with a password of your choice, and you're that faculty member, with their positions and applicants. Those sign-ups are real accounts in the `research-board-prod` Firebase project, and their email arrives in the CourseConnect inbox. The sample students can't be signed in as. `DEV_SEED=0 ./dev.sh` skips it. One-time setup:

```bash
gcloud auth login                       # if you haven't already
gcloud auth application-default login   # lets the API's Cloud SQL connector use your Google account
```

Your Google account needs the Cloud SQL Client and Secret Manager Secret Accessor roles in `research-board-prod` (project owners already have them). `DEV_ADMIN_EMAIL=you@ufl.edu ./dev.sh` makes that account admin in the dev database once its email is verified.

**Offline (`./dev.sh --emulator`).** No Google account needed. The API starts a throwaway Postgres (data resets each run) and accepts the emulator's test logins. The emulator profile refuses to start unless the project id begins with `demo-`, so it can't be turned on against real users. To be admin, sign up as `admin@test.edu`, open the verification link the emulator prints, then sign out and back in. Each start also adds sample data from `api/src/main/resources/sample-data.json` (via `scripts/seed-emulator.mjs`): an admin (`admin@test.edu`), five approved faculty, a pending faculty request, eleven positions and eight students with applications in every status. Every sample account's password is `secret123`; `DEV_SEED=0 ./dev.sh --emulator` skips it.

### With Docker Compose instead

Requires JDK 21, Node 20 and Docker.

```bash
cp .env.example .env            # fill in the Firebase web config
docker compose up --build       # db, mailpit, api, web
```

- Web: http://localhost:3000
- API docs: http://localhost:8080/swagger-ui.html
- Caught emails: http://localhost:8025

To run just the API against a throwaway database (no Docker needed): `cd api && ./gradlew bootTestRun`.

To run the parts on their own instead:

```bash
docker compose up db mail                     # just Postgres and Mailpit
cd api && ./gradlew bootRun                   # API on :8080
cd web && cp .env.example .env.local && npm install && npm run dev   # web on :3000
```

If your default `java` is older than 17, point Gradle at JDK 21: `JAVA_HOME=/path/to/jdk-21 ./gradlew ...`.

## Tests

```bash
cd api && ./gradlew test         # real Postgres: Testcontainers with Docker, embedded Postgres binaries without
cd web && npm run build
cd web && npx playwright test    # e2e: starts the emulator, API and web app (or reuses running ones)
```

The end-to-end tests cover:
- a student searching, applying once and tracking the application;
- a faculty sign-up waiting for admin approval, then posting a position and approving an applicant;
- a denied faculty request showing its reason and being sent again.
