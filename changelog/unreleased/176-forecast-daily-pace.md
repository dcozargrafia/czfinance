### Fixed

- **The forecast no longer repeats a rent every day** (PR #204, #176) — **Daniel Cózar** (`@dcozargrafia`):
  - The daily pace is what a normal week costs, the median of the last 8 complete weeks, divided by 7, so one large payment barely moves it, on the first days of a month too.
  - Credit card purchases are out of the pace: they weigh through the card's statement. A purchase spread over months and paid from an account counts whole, in the week it was paid.
  - With fewer than 3 weeks of expenses there is no pace yet, and the calendar says so.
