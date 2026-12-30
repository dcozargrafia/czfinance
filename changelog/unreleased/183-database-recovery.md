### Development

- **A plan to take production back after a bad migration** (PR #239, #183) — **Daniel Cózar** (`@dcozargrafia`):
  - A deploy writes the database bookmark and the live Worker version to its summary before it migrates, and does not migrate without the bookmark.
  - After deploying, it checks that the API and the home page answer. If not, it ends red and says what state production is in; it never rolls anything back.
  - `docs/git-and-deploy.md` says when to roll back the Worker, when to restore the database, in which order, and what is lost.
