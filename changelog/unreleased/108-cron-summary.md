### Development

- **A summary line per cron job** (PR #119, #108) — **Daniel Cózar** (`@dcozargrafia`):
  - Each job of the daily run logs one `scheduled.job_summary` line to Workers Logs: the users it handled against its cohort cap, what it processed (guests and rows deleted, bills, transfers, webhook calls, pushes, bank accounts, pages, movements), whether it failed or is off, and how long it took.
  - Counts and durations only: no amount, name, endpoint or id. The summary is built from what the jobs already return, so the run spends no extra D1 query.
