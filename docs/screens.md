# CZFinance — Screens

What each route holds. The design system (tokens, type, layout, motion) is in [design.md](./design.md), and the component catalogue in [components.md](./components.md). The code is the full spec; this page is the map and the rules that are easy to break.

## Rules for every screen

- **Sections are numbered** (01, 02, …) in render order, and a hidden block leaves no gap: the next one takes its number.
- **Empty or failed:** a block hides only when its query succeeded with nothing. A failed query keeps its section with an inline `role="alert"` error, and never shows a zero that looks like real data.
- **Columns:** paired blocks sit 5 and 7 of 12 columns; when one half has no rows, the other takes the full width.
- **Creating** is a link to a full page, on every screen size, and the new item's detail opens after it.
- **A movement row**, in every list, opens its detail sheet: Edit swaps in the prefilled form, Delete asks first.
- **Unknown URL or a page that throws:** the not-found or error state, an `Empty` with a way home or a retry (`shared/ui/route-state.tsx`), so no URL ends in a blank document.

## Signed out

- **`/`** The landing: hero with the live ledger, then 01 how it works, 02 your assistant connected through MCP, 03 what it does, 04 the screens, and a closing call to action. "Try the demo" shows only while the demo is on, "Create an account" only while registration is open. A signed-in visitor goes to the overview.
- **`/sign-in`** Email and password. It is also the OAuth login page for MCP clients, so its signed query must travel with every link to the other auth pages. "Create an account" hides while registration is closed (unless no account exists yet); "forgot your password" shows only when the server can send email.
- **`/sign-up`** Name, email, password and its repeat, plus an invite code while registration is invite only (prefilled from `/sign-up?invite=<token>`). The first account of a server becomes its administrator. It continues an OAuth flow when there is one.
- **`/forgot-password`**, **`/reset-password`** The reset flow. The answer is the same whether or not the address has an account.
- **`/consent`** OAuth consent: the agent's name and each permission. A guest never gets here: the card offers to create an account instead.
- **`/onboarding`** Two steps: country, language and timezone, then currencies. The primary currency proposed is the one of the country (`country-currency.ts`) until the user chooses another; a country without a clear one proposes none, and Finish waits for a choice.

## The app

- **`/overview`** 01 total balance with the month's spent, received and net, and a link to the inbox when movements wait. Spent follows the rule of `/spending` (an installment counts only its month's share) and net follows from it; a month with installments says so under the figures. The current month shows the usual one beside what it spent (the average of up to 12 complete months, nothing without one); a past month shows its change against the month before. Another currency that spent takes its own line. Then To confirm (only with rows), To watch (current month only: each category that needs a look with its reason, opening on `/spending` over 12 months, or a line saying there is none), and, only with rows, Accounts beside cards and Latest movements. A category with a limit in that currency is watched when a fifth or less is left (the `close` of `/api/budgets`); one without, when it is more than 20% above its average and at least 20 € above it, or in another currency 1% of what the user usually spends in it a month.
- **`/accounts`** 01 Net worth with the month-end chart, 02 By bank (products, with cards and pockets nested under them), 03 Cash.
- **`/accounts/new`**, **`/accounts/new-card`**, **`/accounts/new-pocket`** Full-page create forms. A new account's opening balance is an adjustment dated today (D2); a pocket's amount is a transfer from its parent.
- **`/accounts/$type/$id`** A product, cash wallet or card: summary band with the balance (or debt and available credit) and Adjust balance, then 01 Income and expenses, 02 Returns and costs, 03 Movements, 04 Documents. A credit card opens with 01 Statement and the rest follow: the last cut and its payment day, what is left to pay, and the charges since; without the statement of the last cut it says the forecast does not count it yet and offers to record it. A debit card has no balance of its own: it points to its product.
- **`/transactions`** Under the title, a link to the inbox when movements wait, whatever the filters. Search, filters by type, source, category and dates (in the URL, so a link can preselect them; a category deleted since still shows and can be removed), and the list grouped by day, 100 rows at a time: while there are more, it says so and offers "See more". Ticked rows stay ticked when more load, and a change of filter or search clears them. The new-movement form shows amount, source and category first and folds the rest under "More details"; it proposes the last source used on this device and that source's most used category.
- **`/transactions/import`** 01 Statement (pasted rows or a .csv), 02 Columns, 03 Preview from the dry run: duplicates left out, possible duplicates imported and marked. A charge that may be a recurring expense has a picker (it pays the bill, it is the expense already recorded, or it is another one), and a line by the button counts how many pay or join one. PDFs and screenshots go through the AI assistant.
- **`/inbox`** The synced bank movements, none of them in the ledger yet. 01 Transfers it suggests (Split or One transfer), 02 Movements per account with category pickers that preselect the learned suggestion, and the same recurring expense picker and count as the import, for the ticked rows. The choices live on screen only, so a reload brings the suggestions back. Its pending count shows in the rail, the menu, the overview, `/transactions` and as a badge on the Movements tab.
- **`/transfers`** 01 All transfers, with fees, FX, the in-transit tag and Mark received; 100 at a time, like `/transactions`.
- **`/recurring`** 01 Due now (Confirm or Skip), the detected subscriptions when there are any (nothing is created until the user confirms), 02 Monthly plan: expenses beside incomes as monthly totals (a weekly charge counts 52/12), then the recurring transfers. A transfer between own accounts never counts as income or expense (D3). An expense can be converted into a recurring transfer, with a preview before it rewrites past movements.
- **`/calendar`** 01 the month grid, 02 the month's balance, actual then forecast, 03 the chosen day. The month's spent follows the rule of `/spending` (an installment counts only its month's share) while a day shows whole purchases; a month with installments says so under the figures. Days are in the user's timezone; transfers and adjustments never count (D3).
- **`/budgets`** 01 Monthly limits per category; the close warning shows when a fifth or less is left.
- **`/spending`** One section per currency: a bar chart above a table of the categories with spending in the period, with a 3, 6 or 12 month selector. The columns are the current month so far, the average of the complete months before it, then each of those months, newest first, and a total row. A category's name puts it in the chart, which shows the total until then; a month's amount opens `/transactions` filtered to it. The choices live in the URL (`?months=6&category=<id>&currency=EUR`). Months before the user's first expense are not shown and do not count in the average; installments count only each month's share.
- **`/savings`** 01 Goals, with progress and what each asks for every month.
- **`/incomes`** A legacy link to the incomes in `/recurring`.
- **`/settings`** Language, currencies, categories (merge, rename, delete when unused), notifications (Web Push and the days of warning before a bill), password, webhooks, session, and data: export everything, start over (empty the account and go back to onboarding), or delete the account. A guest sees only the export in data. The page ends with the version of the code loaded in that tab.

## Administrators

- **`/admin`** Anyone else goes to the overview, and the menu shows "Admin" only to them. 01 Registration (open, invite only, closed, and the demo switch), 02 Invites (a new link is shown once), 03 Users (make admin, ban).
