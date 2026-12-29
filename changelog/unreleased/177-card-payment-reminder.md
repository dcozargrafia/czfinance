### Added

- **Credit card payments warn before their date** (PR #224, #177) — **Daniel Cózar** (`@dcozargrafia`):
  - With reminders on, each payment sends one push and one webhook call (`card_payment.due`) per payment date, with the same days of warning as the bills: the card, the date and what is left to pay. A statement already paid sends nothing.
  - When the last cut has passed and its statement is not recorded, the warning still goes out, with the date and that the statement is missing.
  - To confirm, on the overview and on `/recurring`, lists each payment from 7 days before its date until it is paid, and opens the transfer to the card, with what is left already filled in, or the statement to record.
  - `/calendar` and the `get_calendar` tool show card payments on their date and expected incomes from today on. Neither adds to what was spent, received or due.

### Changed

- The first section of `/recurring` is now called To confirm, like the overview's, because a card payment shows there before it is due.
