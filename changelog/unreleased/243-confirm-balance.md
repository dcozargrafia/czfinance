### Fixed

- **Confirming after adjusting a balance** (PR #TBD, #243) — **Daniel Cózar** (`@dcozargrafia`):
  - A recurring transfer confirmed on the day a balance was adjusted moves both accounts. It was booked at the start of the day, so the adjustment absorbed it.
  - Joining a bill with its bank charge no longer undoes it in the balance when the account was adjusted that day. The expense takes the bank's day and stays as near as it can to its own time.
- **A confirmation is saved whole or not at all** (PR #TBD, #245) — **Daniel Cózar** (`@dcozargrafia`): if the database fails while a recurring expense or transfer is confirmed, it stays pending. Its date could move to the next one with nothing recorded.
