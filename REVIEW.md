# Review guide

One person maintains this repo, and merging to `main` puts it live. This review is often the only second look a change gets.

## Important: fix before merging

- Someone sees or does what their role or ownership shouldn't allow, such as reading another listing's applicants, posting without faculty approval, or becoming an admin.
- The one-application-per-user-per-listing rule can be broken.
- A migration edits an existing `V*.sql` file, drops or renames a column, or can fail on data that's already there.
- Real people's data or a secret ends up in code, logs, tests or sample data. The `NEXT_PUBLIC_*` values in `web/.env.production` are public by design.
- An email goes to the wrong person, or goes out twice.
- A test is deleted, skipped or loosened without a reason in the PR description.
- `scripts/check.sh`, `.github/` or `.claude/` changes so that less is checked.

Anything else is a nit unless it breaks something a user does.

## How to report

- Give the file and line for every finding, and say what input or steps make it go wrong. If you can't, leave it out.
- At most five nits. If there are more, give the count.
- Skip what CI already checks: compile and type errors, lint, and failing tests.
- If you find nothing important, say so in one line.
