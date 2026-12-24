### Added

- **The overview says which spending needs a look** (PR #148, #143) — **Daniel Cózar** (`@dcozargrafia`):
  - "To watch" replaces the five biggest categories. A category with a limit appears when a fifth or less is left, or it is over; one without appears when it is more than 20% and at least 20 € above its average. In other currencies the 20 € is 1% of what you usually spend a month in that currency.
  - Each category says why it is there and opens on `/spending`. With nothing to watch, it says so.
  - The month's spending shows what you usually spend beside it, per currency: the average of up to 12 complete months.

### Changed

- **Spent and net on the overview count installments month by month** (PR #148, #143) — **Daniel Cózar** (`@dcozargrafia`): a purchase in installments weighs only each month's share, as on `/spending` and `/budgets`, in past months too. A note under the figures says so in the months that have installments.
