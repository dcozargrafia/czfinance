# Changelog

All notable changes to CZFinance are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). A release's `### Development` section, after the others, holds what only contributors to the project see.

What is not released yet lives as one fragment per pull request in [changelog/unreleased/](./changelog/unreleased/README.md); a release folds them in here.

## [Unreleased]

## [0.21.0] - 2027-01-01

### Removed

- **Webhooks** (PR #311, #299) — **Daniel Cózar** (`@dcozargrafia`):
  - The app no longer calls a URL of yours when a recurring expense, a recurring transfer or a card payment falls due. Push notifications give the same warnings, once each, on every device where they are turned on.
  - The Webhooks section of Settings, the `/api/webhooks` routes and the three MCP tools `list_webhooks`, `create_webhook` and `delete_webhook` are gone, and so are the webhooks already saved.

### Fixed

- **Sign-in messages and the reset email come in the language of the app** (PR #308, #306) — **Daniel Cózar** (`@dcozargrafia`): the errors on sign-in, sign-up, password reset, "Change password", the demo, the agent's permission and `/admin`, the reset email, and the name of a demo guest followed the browser's language, and some always came in English.
- **The scroll line of the landing page is no longer filled with the signal colour** (PR #310, #309) — **Daniel Cózar** (`@dcozargrafia`): the line under the top bar now fills in the colour of the text, because the signal colour marks a place and is never a fill.
- **Three drawings of the landing page are no longer filled with the signal colour** (PR #314, #312) — **Daniel Cózar** (`@dcozargrafia`): the signal colour marks a place and is never a fill.
  - The line of the active screen tab fills in the colour of the text as you scroll, and a small fixed square beside its number marks the tab.
  - The line between the steps to connect an assistant fills in the colour of the text, and a little faster.
  - The due month in the recurring drawing keeps its outline and loses its background.

### Security

- **The content security policy is enforced** (PR #307) — **Daniel Cózar** (`@dcozargrafia`): the browser runs only the scripts that CZFinance's own server wrote, and blocks anything else the policy does not allow. Until now it only wrote a notice in its console.

## [0.20.2] - 2027-01-01

### Security

- **Security headers on every answer** (PR #303) — **Daniel Cózar** (`@dcozargrafia`):
  - Pages, the API, `/mcp` and the static files say that the app is never framed, that a file is only what its type says, that this host is always HTTPS, and that a link to another site carries the app's address without its path.
  - Pages carry a content security policy that only reports: the browser writes in its console what it would refuse, and blocks nothing. `docs/architecture.md` says how it works and how to enforce it.
- **An access log in the Worker's logs** (PR #303) — **Daniel Cózar** (`@dcozargrafia`):
  - Failed sign-ins, failed password checks, limits reached, role changes and bans are events, kept for seven days. They name a user by id, never by email.
  - A failure is logged with its reason and without the values it was handling, and the logs of each request keep its path and not its query.
- **Rules for new passwords** (PR #304) — **Daniel Cózar** (`@dcozargrafia`):
  - A new password, on sign-up, change or reset, has at least 12 characters and does not appear in known data leaks. A password already in use keeps working, whatever its length.
  - The check asks Have I Been Pwned with the first 5 characters of the password's hash, and the privacy page says so. If the service does not answer, the password is accepted.
- **A sign-in limit per account** (PR #304) — **Daniel Cózar** (`@dcozargrafia`):
  - After 20 failed attempts an account's sign-in waits an hour. Resetting the password by email gets in sooner, so setting up email is recommended. Sessions already open are not affected.
  - The limit per IP is announced in the app's language.

### Development

- **`security-audit` skill** (PR #296, #294) — **Daniel Cózar** (`@dcozargrafia`):
  - Audits the whole app, a pull request or a branch with checks written for this code, mapped to the OWASP Top 10 (2025) and the API Security Top 10 (2023). It separates what was reproduced locally from what is only suspected, and says what was not covered.
  - The OWASP editions live in their own file. Each audit says when a newer one is out, and `/security-audit update` prepares the change.
  - `AGENTS.md` says how an exploitable flaw is reported and fixed without publishing it.
- **A private record for exploitable flaws** (PR #301, #300) — **Daniel Cózar** (`@dcozargrafia`):
  - With the maintainer's OK, a flaw is recorded in a draft security advisory of the repository, which is private. `docs/git-and-deploy.md` has the commands to list, record and close them, and `security-audit` uses it.
- **Two more checks in `security-audit`** (PR #303) — **Daniel Cózar** (`@dcozargrafia`): what a role may do through Better Auth's own routes, and how many calls out one request can cause.

## [0.20.1] - 2026-12-31

### Changed

- **Limits on what the app sends and keeps** (PR #298) — **Daniel Cózar** (`@dcozargrafia`):
  - A check of what falls due spends up to 20 seconds calling your webhooks, with 100 calls at most, and up to 20 more sending notifications. What is left goes out in the next check. A webhook that fails is not called again until then.
  - The check the app makes when you open it calls your webhooks up to five times an hour.
  - A notification service that answers with a redirect counts as a failed delivery.
  - A guest of the demo keeps up to 5 files, 10 MB in all, and they are deleted with the guest. The demo opens up to 20 times an hour from the same address.
  - The daily run sends nothing and syncs no bank for a banned user, and goes on where it was when the ban ends.
  - The administrator role covers what the administration page offers: listing people, changing their role and banning them.

## [0.20.0] - 2026-12-31

### Added

- **A wrong opening balance can be corrected** (PR #285, #252) — **Daniel Cózar** (`@dcozargrafia`):
  - The page of an account, cash wallet or credit card lists its balance adjustments, with the difference each one makes.
  - The opening balance has a Correct button. Before saving, the dialog says what today's balance will be. The past follows; with a later adjustment, today's balance stays.
- **Go to a month in Movements** (PR #290, #283) — **Daniel Cózar** (`@dcozargrafia`):
  - A button above the list opens the months since the first movement. Choosing one shows that month and what came before it, with the search and the other filters still on, and "See more" goes on from there.
  - The row says that newer movements are left out, and "See the newest" brings them back.

### Changed

- **The inbox shows 25 movements at a time** (PR #286, #282) — **Daniel Cózar** (`@dcozargrafia`):
  - "See more" brings the next 25 and keeps ticks, titles and categories. An account cut short says how many of its movements show, and the accounts still to come are named with theirs.
  - Select all ticks only the movements on screen, and Accept and Dismiss never take one that is not. The suggested transfers still read the whole inbox.
- **Movements opens with no checkboxes** (PR #293, #288) — **Daniel Cózar** (`@dcozargrafia`):
  - Select, above the list or in the detail of a movement, starts picking rows. A tap on a row then ticks it, and the bar says what to do until one is.
  - Cancel, Escape or applying an action goes back to the list, at the place it was. Changing a filter clears the ticks and goes on picking.
  - A screen reader reads the title, the bank, the category and the account of a movement apart, not run together.
- **An account is called "Account" everywhere** (PR #292, PR #295, #291) — **Daniel Cózar** (`@dcozargrafia`):
  - The movement form and its detail, the recurring form, the import page, the Movements filter and the landing page said "Source" ("Fuente") for what the rest of the app calls an account ("Cuenta"). The filter's empty option is now "All accounts" ("Todas las cuentas").
  - An account field with nothing chosen says "Pick an account" ("Elige una cuenta") instead of "None" ("Ninguno"). In the movement form and the import page, the text below it says what fits there: an account, a card or cash.
  - The landing screenshots were retaken, because the one of Movements showed the old word.

### Fixed

- **A long text from the bank is kept whole** (PR #289, #271) — **Daniel Cózar** (`@dcozargrafia`):
  - The inbox shows the part that does not fit in the title under it, and the movement's details say all of it, up to 2,000 characters. Before, the sync dropped what came after 120.
  - Movements already synced stay as they are: only new ones have their whole text.
- **Back between two lists of Movements returns to the place after a reload** (PR #290, #283) — **Daniel Cózar** (`@dcozargrafia`):
  - It stopped halfway when the list it returned to had to be read again.
- **A reload after "See more" keeps the place** (PR #287, #284) — **Daniel Cózar** (`@dcozargrafia`):
  - Movements and Transfers read again as many rows as were loaded, up to 2,000, and return to where the page was left. Before, they came back with the first 100 rows, at the end of them.
  - Reloading again while the list still loads no longer loses the place either.

## [0.19.1] - 2026-12-31

### Changed

- **Shorter rows in Transfers that say which accounts they join** (PR #274, #254) — **Daniel Cózar** (`@dcozargrafia`):
  - Between two accounts of the same bank, the row leads with the accounts ("Checking → Savings") instead of the bank twice.
  - Tapping a row opens the transfer in full, with Edit, Delete and Undo. Mark received stays in the row.
  - On a phone a usual row is 76 px tall instead of 201, as tall as one of Movements.

### Fixed

- **A page opened from a link starts at its top** (PR #273, #270) — **Daniel Cózar** (`@dcozargrafia`):
  - Before, it opened at the height of the page you came from, with its title and filters out of sight.
  - Going back, or reloading, returns to where you were, also when the data takes a while.
  - Changing a filter of Movements keeps the page still: the list before stays, dimmed, until the new one comes.
  - On a phone, tapping a day of the calendar brings its detail into view again.
- **Transfers can be edited and conversions undone again** (PR #278, #276) — **Daniel Cózar** (`@dcozargrafia`):
  - Changing the amount or the accounts of a transfer, or undoing one converted from movements, failed with an error and changed nothing since v0.18.0. Both work again, in the app and for your AI agents, and a closed account still refuses them.
- **Notifications you turn off stay off** (PR #280, #277) — **Daniel Cózar** (`@dcozargrafia`):
  - Turning notifications off in Settings now lasts on that browser: they no longer come back when you reload, sign in again or change the password. Turning them on again is up to you, in Settings.
  - If you had turned them off before this version, turn them off once more.

### Security

- **A new password also disconnects your AI agents** (PR #275, #259) — **Daniel Cózar** (`@dcozargrafia`):
  - Changing the password in Settings or resetting it from the email signs out every other device, as before, and now disconnects every agent you authorized, at once. Both screens say so before you do it.
  - To use an agent again, authorize it again. Nothing changes for the agents already connected until you set a new password.
- **A new password also stops the notifications of your other devices** (PR #279) — **Daniel Cózar** (`@dcozargrafia`):
  - Changing the password in Settings or resetting it from the email now stops the push notifications of every other device, along with its session. The device you are using keeps them.
  - A device where you sign in again gets its notifications back by itself.

### Development

- **The test database refuses what D1 refuses in a compound `SELECT`** (PR #278, #276) — **Daniel Cózar** (`@dcozargrafia`):
  - D1 takes at most 5 terms joined by `UNION`, `INTERSECT` or `EXCEPT`, and `node:sqlite` 500, so a query over the limit passed every test. `test/fake-d1.ts` now fails it.

## [0.19.0] - 2026-12-30

### Added

- **The app asks what happened to an expected income** (PR #269, #247) — **Daniel Cózar** (`@dcozargrafia`):
  - When its day comes, it waits in To confirm, on the overview and in Recurring: It arrived, or Not coming. Both can be undone.
  - An income you record, import or accept from the bank that is clearly an expected one settles it by itself, and the app says so with an Undo.
  - Assistants can do the same through MCP, and see which incomes are late.
- **A month's amount in Spending opens the movements that make it up** (PR #267, #250) — **Daniel Cózar** (`@dcozargrafia`):
  - A purchase in installments made months before is in the list too, with the part that month counts and which of its months it is; movements that do not count or are in another currency are not. What the list shows adds up to the amount.
  - The detail of a movement in installments says over how many months it is split, which ones, and how much each one takes.

### Changed

- **The forecast always covers the next 30 days** (PR #269, #249) — **Daniel Cózar** (`@dcozargrafia`):
  - Its title and its text say the dates it covers, and the calendar shows it only under a month it reaches.
  - A line under the chart names what it leaves out: a card payment whose amount is not known yet, or an income that is late.
- **The bank's text can be read whole while reviewing or importing** (PR #268, #248) — **Daniel Cózar** (`@dcozargrafia`):
  - In the inbox and the import preview, the title of each movement takes the lines it needs instead of hiding the end of the text. It is still changed right there.
  - When the title is another one, or the line of the statement is longer than a title, the rest of what the bank said shows whole under it.

### Fixed

- **An expected income is no longer counted twice when it arrives early, nor lost when it is late** (PR #269, #247) — **Daniel Cózar** (`@dcozargrafia`).
- **A movement recorded with a future date now moves the forecast**, once, on its day (PR #269, #249) — **Daniel Cózar** (`@dcozargrafia`).

## [0.18.3] - 2026-12-30

### Changed

- **You stay signed in for 30 days without opening the app, instead of 7** (PR #265, #263) — **Daniel Cózar** (`@dcozargrafia`): each use, at most once a day, starts the 30 days again. Sessions already open get them the next time the app opens. A demo guest is still deleted about a week after its last use.

### Fixed

- **A transfer already recorded and its bank charge no longer count twice** (PR #264, #242) — **Daniel Cózar** (`@dcozargrafia`):
  - The import preview and the inbox say when a row is one side of a transfer you recorded. Leave it picked and no movement is added; pick "Another movement" when it is a different one.
  - Importing a statement again recognises the movements that became a transfer.
  - Recording by hand the transfer of a recurring one settles its due date, and the message says which. Deleting the transfer opens the date again.
- **A credit card's payment can be a transfer** (PR #264, #244) — **Daniel Cózar** (`@dcozargrafia`):
  - The "payment received" of the card and the charge of the account become one transfer, from the import, the inbox or Movements, so it counts neither as income nor as spending. Undo puts both back.
  - A payment in another currency than the card's debt works from Movements, by merging both.
  - A purchase with a card still cannot become a transfer, and the message says why.
- **Confirming after adjusting a balance** (PR #260, #243) — **Daniel Cózar** (`@dcozargrafia`):
  - A recurring transfer confirmed on the day a balance was adjusted moves both accounts. It was booked at the start of the day, so the adjustment absorbed it.
  - Joining a bill with its bank charge no longer undoes it in the balance when the account was adjusted that day. The expense takes the bank's day and stays as near as it can to its own time.
- **A confirmation is saved whole or not at all** (PR #260, #245) — **Daniel Cózar** (`@dcozargrafia`): if the database fails while a recurring expense or transfer is confirmed, it stays pending. Its date could move to the next one with nothing recorded.
- **Choosing a category in Spending shows its chart on a phone** (PR #261, #246) — **Daniel Cózar** (`@dcozargrafia`):
  - The page goes up to the chart, the figures and the budget buttons of the chosen category, instead of only shading its row. "Back to the list" returns to that row to choose another.
  - On a wide screen the page moves only when the chart is out of sight.
  - A screen reader hears the category's name and where its figures are.
- **The session no longer expires while the app is in use** (PR #262, #251) — **Daniel Cózar** (`@dcozargrafia`): loading data could renew the session on the server and not in the browser, which then asked to sign in again days later. The two are now renewed together, when the app opens, on moving between pages and on coming back to it.

## [0.18.2] - 2026-12-30

### Security

- **Bans and password resets apply everywhere** (PR #257) — **Daniel Cózar** (`@dcozargrafia`):
  - The ban of an account covers its AI agents too, for as long as it lasts. Until 0.18.2, an agent authorized before the ban could keep renewing its access and go on reading and writing that account's own data, never anyone else's.
  - Setting a new password through the reset email signs the account out on every device; sign in again with the new one. Until 0.18.2, a reset left the sessions already open working, including one held by somebody else.

## [0.18.1] - 2026-12-30

### Changed

- **Budgets and spending by category are one screen** (PR #238, #187) — **Daniel Cózar** (`@dcozargrafia`):
  - `/spending` shows the budget of each category beside what it spent, what is left or how far over it is, and the budget as a line in the chart. A category with a budget and no spending shows too, at zero.
  - A budget is set, changed and removed there. Budgets leaves the menu, and `/budgets` leads to `/spending`.
  - A budget push opens its category on `/spending`, with the budget in sight; it opened the home page.
  - Changing the amount of a budget lets its alerts fire again that month. It keeps its currency unless another is given, also through MCP (`set_budget`).
  - One word across the app: "presupuesto" in Spanish and "budget" in English, instead of "tope" and "limit".
- **Faster screens: two database reads fewer on every request** (PR #236, #227) — **Daniel Cózar** (`@dcozargrafia`):
  - Checking who is signed in no longer loads the OAuth server that AI agents use, so each request to the API makes two reads before its own instead of four, and so does the session check of every navigation.

### Fixed

- **The demo and agent authorization buttons no longer stay loading** (PR #237, #231) — **Daniel Cózar** (`@dcozargrafia`):
  - With no answer in 15 s, "Try the demo", Allow and Deny can be pressed again, and an error says to check the connection.
  - A second try at the demo goes on with the guest the first one made, instead of failing every time.
  - The authorization page says when it could not check which application asks for access, and offers to try again. Allow stays off until it knows; Deny always works.
- **The accounts page fits a phone again** (PR #235, #234) — **Daniel Cózar** (`@dcozargrafia`):
  - An account linked to a bank says only "Synced", instead of repeating the message of "Sync now" on one long line that made the page scroll sideways and hid the balance. In Spanish, an account waiting for its first sync now says "Pendiente de sincronizar", which fits beside the balance.
  - A long account name wraps, in the list and under bank connections, even when it is a single word.

### Development

- **A plan to take production back after a bad migration** (PR #239, PR #240, #183) — **Daniel Cózar** (`@dcozargrafia`):
  - A deploy writes the database bookmark and the live Worker version to its summary before it migrates, and does not migrate without the bookmark.
  - After deploying, it checks that the API and the home page answer. If not, it ends red and says what state production is in; it never rolls anything back.
  - `docs/git-and-deploy.md` says when to roll back the Worker, when to restore the database, in which order, and what is lost.

## [0.18.0] - 2026-12-29

### Added

- **Close an account, a cash wallet or a card** (PR #232, #178) — **Daniel Cózar** (`@dcozargrafia`):
  - "Close or delete", on the page of each one, closes what you no longer use. Its history, past net worth and charts stay as they were. An account closes its cards with it, and a card can close alone.
  - It closes only with nothing left to settle: a balance or a debt, a transfer in transit, a movement dated later, an active recurring expense or transfer, an open pocket or a connected bank. The dialog lists every reason at once, with a link to settle it.
  - Closed ones move to a Closed section at the end of Accounts, shown only when there is one, and reopen from there or from their page. They leave the pickers that record money and stay in the filter of Transactions.
  - On a closed one, the amount, date and account of a movement cannot change; its title, details and category can.
  - One created by mistake, with no history, can be deleted. The last account of a bank takes the bank with it, and the dialog says so before.
  - Agents see which ones are closed and cannot record money on them. Closing, reopening and deleting are only in the web app.
- **A failed section can be asked for again** (PR #230, #181) — **Daniel Cózar** (`@dcozargrafia`):
  - Every section that does not load shows its error with a small "Try again" button, which reloads only what failed. The rest of the page stays as it is.
  - A read that gets no answer ends with that same error after 15 seconds, instead of loading forever. Saving something has no such limit, so nothing is recorded twice.
  - When a refresh fails, the data already on screen stays, with the error beside it.
  - The texts are shorter: no answer says "No answer. Check your connection.", with no server address, and a failure with no explanation says "Could not load." beside its button.

### Removed

- **Savings goals** (PR #226, #186) — **Daniel Cózar** (`@dcozargrafia`):
  - The Savings screen, its menu entry and the confetti on reaching a goal are gone. `/savings` now answers "page not found".
  - The goals already saved, and what was put into them, are deleted from the database. The full export no longer has them.
  - The MCP tools `list_savings_goals`, `create_savings_goal`, `add_savings_contribution` and `delete_savings_goal` are gone.
  - Pockets and accounts of type Savings do not change, and the forecast gives the same numbers as before.

### Fixed

- **A balance that did not load no longer shows as 0 in the pickers** (PR #232, #178) — **Daniel Cózar** (`@dcozargrafia`):
  - When the balances fail to load, the account pickers show the accounts without an amount.
- **A failed read no longer looks like an empty section** (PR #230, #181) — **Daniel Cózar** (`@dcozargrafia`):
  - `/recurring` said there was nothing to confirm next to the error, settings said there were no categories, the calendar said a day was empty, `/accounts` asked for bank credentials that may exist, and a debit card's page said the card did not exist.
  - "Try again" on a page that did not load now repeats the session check when that is what failed; before, it only drew the same error again. Its text is always in the app's language.
  - An error that trying again cannot change (not found, not allowed) shows at once instead of being asked for twice.
- **A password reset answers without waiting for the email** (PR #229, #228) — **Daniel Cózar** (`@dcozargrafia`):
  - The answer no longer takes longer when the email has an account: the message is sent after it, and a failed send is still logged.
  - A send over SMTP stops after 20 seconds, connection included, so a server that does not answer no longer keeps it open.

## [0.17.0] - 2026-12-29

### Added

- **Credit card payments warn before their date** (PR #224, #177) — **Daniel Cózar** (`@dcozargrafia`):
  - With reminders on, each payment sends one push and one webhook call (`card_payment.due`) per payment date, with the same days of warning as the bills: the card, the date and what is left to pay. A statement already paid sends nothing.
  - When the last cut has passed and its statement is not recorded, the warning still goes out, with the date and that the statement is missing.
  - To confirm, on the overview and on `/recurring`, lists each payment from 7 days before its date until it is paid, and opens the transfer to the card, with what is left already filled in, or the statement to record.
  - `/calendar` and the `get_calendar` tool show card payments on their date and expected incomes from today on. Neither adds to what was spent, received or due.

### Changed

- **The first section of `/recurring` is now called To confirm** (PR #224, #177) — **Daniel Cózar** (`@dcozargrafia`):
  - It has the name of the overview's, because a card payment shows there before it is due.

### Fixed

- **A charge booked as a transfer from the inbox is not offered again after reconnecting its bank** (PR #223, #220) — **Daniel Cózar** (`@dcozargrafia`):
  - It comes back already inside its transfer, so the money counts once and Undo works again. It covers a single charge, a pair and a half that arrived later.
  - While the bank is disconnected the transfer can only be deleted, and the question says the charge does not go back to the inbox. It waits there if the bank is connected again.
  - Undoing a pair with one of its two banks disconnected asks first, because only the other half goes back to the inbox.
  - Transfers whose bank was already disconnected before this version stay as they were.

### Development

- **`check-types` leaves the route tree alone** (PR #222, #184) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm check-types` no longer drops the last lines of `routeTree.gen.ts`: it runs TanStack Start's own generator (`pnpm --filter @dqfinance/web generate-routes`), the one `dev` and `build` use, so none of them dirties `git status`. Two files for one route still fail it.
  - `@tanstack/router-cli` and `tsr.config.json` are gone: nothing uses them any more.
- **The docs point at the code for the import batch and the MCP tools** (PR #222, #185) — **Daniel Cózar** (`@dcozargrafia`):
  - `docs/domain.md` and `docs/mcp.md` name the constant and the list that decide instead of repeating their numbers, which went stale with each change.
  - `docs/mcp.md` lists every write that stays in the web app; it used to leave out the bank inbox and changing many movements at once, among others.

## [0.16.0] - 2026-12-28

### Added

- **Categories in the statement import, and for many movements at once** (PR #217, #175) — **Daniel Cózar** (`@dcozargrafia`):
  - The import preview proposes the category you gave earlier movements like each row, and lets you change it, one row or several ticked ones at a time. Until now every row was booked under "Other expenses".
  - On `/transactions`, the ticked movements can change category together. With expenses and incomes ticked, each kind takes its own; a transfer's fee and FX difference keep theirs.
  - `import_transactions` returns the proposed category (`suggestedCategoryId`) in its dry run.

### Changed

- **The proposed category learns from every movement** (PR #217, #175) — **Daniel Cózar** (`@dcozargrafia`): the inbox only learned from the bank charges you had accepted there; now a movement recorded by hand or imported from a statement teaches it too.
- **The monthly plan of Recurring stays near the top** (PR #218, #180) — **Daniel Cózar** (`@dcozargrafia`): the page shows the first three suggested subscriptions, and "View all" opens the rest. Answering one brings in the next.

### Fixed

- **A bank connected again no longer offers a charge that is already inside a transfer made from a movement** (PR #219, #191) — **Daniel Cózar** (`@dcozargrafia`):
  - Accepting it counted the money twice, in the movement and in the transfer. One that was already waiting in the inbox shows as recorded, and accepting it books nothing.
  - Undo on a transfer whose charge had been accepted again failed with a server error. Now the transfer goes, the movement you have stays, and the notice says so.
- **Deleting a transfer made from a bank movement no longer loses the bank's charge** (PR #219, #211) — **Daniel Cózar** (`@dcozargrafia`):
  - The charge goes back to the inbox, both of them when the transfer joined two movements. One you do not want is dismissed there and never comes back.
  - The question before deleting says where the charges go, also when their bank is no longer connected and they go nowhere. `delete_transfer` does the same over MCP, and `list_transfers` says it beforehand in `bankCharges`.
- **Two subscriptions of one merchant are answered one by one** (PR #218, #215) — **Daniel Cózar** (`@dcozargrafia`):
  - When a merchant charges two plans, dismissing one suggestion on Recurring, or turning it into a recurring expense, leaves the other. Before, both went.
  - A suggestion you converted does not come back after you rename the recurring expense or its price changes. Suggestions dismissed before this version show once more.

## [0.15.0] - 2026-12-28

### Added

- **Recurring expenses, recurring transfers, expected incomes and transfers can be edited** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`):
  - "Edit" opens the filled form in `/recurring`, in `/transfers` and in the costs of each account. Past movements keep their amount and their link.
  - Moving the next due date moves the later ones with it, and the reminder follows. A date already paid or skipped is refused, so nothing is asked for twice.
  - Assistants get `update_recurring`, `update_recurring_transfer` and `update_expected_income`.
- **Undo a recurring payment confirmed or skipped by mistake** (PR #209, #173) — **Daniel Cózar** (`@dcozargrafia`):
  - Confirming or skipping a recurring expense or transfer shows a notice with an Undo button for 10 seconds.
  - Deleting the movement or the transfer of a confirmation makes it pending again on its original date, and the dialog says so first. A bank charge accepted from the inbox goes back there.
  - The last skip can also be undone later, from its row in Recurring, until the next date is confirmed or skipped.
  - Movements recorded before this version do not know which date they paid, so deleting one does not bring it back.

### Fixed

- **A recurring expense and its bank charge are one expense** (PR #205, #171) — **Daniel Cózar** (`@dcozargrafia`):
  - The import and the inbox say when a charge may be a recurring expense, and let you choose: it pays the one that waits, it is the one you already recorded, or it is another expense. A line by the button counts them before you accept.
  - Paying one moves it to its next date, so the forecast stops subtracting it. Joining one already recorded keeps your title and category and takes the bank's amount and day.
- **`/recurring` fits on a phone** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`): the actions of each row have their own line, so "Delete" is no longer cut and the page does not scroll sideways.
- **A transfer that arrived at once moves whole to its new date** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`): moving it earlier left it days in transit, and moving it later was refused.
- **The actions for ticked rows are always in sight** (PR #213, #174) — **Daniel Cózar** (`@dcozargrafia`):
  - On Movements and To review, ticking a row anywhere in the list shows how many are ticked and what can be done with them in a row above the bottom bar, and nothing on the page moves. They used to sit above the list, thousands of pixels away in a long one.
  - The actions used less are under "More", which says in words why one is not available: on a phone that reason could not be read.
  - With the keyboard, "Go to the actions" follows the ticked checkbox, and Escape goes back to it.
- **The forecast no longer repeats a rent every day** (PR #204, #176) — **Daniel Cózar** (`@dcozargrafia`):
  - The daily pace is what a normal week costs, the median of the last 8 complete weeks, divided by 7, so one large payment barely moves it, on the first days of a month too.
  - Credit card purchases are out of the pace: they weigh through the card's statement. A purchase spread over months and paid from an account counts whole, in the week it was paid.
  - With fewer than 3 weeks of expenses there is no pace yet, and the calendar says so.
- **Choosing a day of the calendar shows it on a phone** (PR #203, #179) — **Daniel Cózar** (`@dcozargrafia`):
  - The day's movements and bills sat under the forecast, far below the screen, so tapping a day seemed to do nothing. They now come right after the month, and on a phone the page moves just enough to show them, with the month still in view.
  - On desktop the day comes before the forecast too.
- **Small visual and wording faults** (PR #210, #182) — **Daniel Cózar** (`@dcozargrafia`):
  - The labels at the side of the balance charts show whole: "19.5K" no longer reads "9.5K".
  - A credit card's amount on the overview lines up on the right like the others.
  - A notice ("Movement saved") no longer covers the "+" and the bottom bar: it takes a row of its own above them, and the page stays still when it comes and goes.
  - New account, new card and new pocket have one Create button, at the end of the form.
  - In Spanish, what is left of a budget is "Te quedan" everywhere, and "Añadir" replaces "Agregar".
  - The empty review inbox says what it is for, and how to connect a bank, to someone who has none connected.
  - Filters that match no movement say so and can be removed there, instead of asking to record the first one.
- **The import preview shows whole amounts on a phone** (PR #208, #206) — **Daniel Cózar** (`@dcozargrafia`):
  - The amount was cut at the right edge, and reading it took a sideways scroll that hid the date. The date now goes under the title, as in the inbox, and every row fits the screen, with its recurring expense picker or its duplicate mark too.
- **Deleting a movement no longer loses the bank's charge** (PR #212, #207) — **Daniel Cózar** (`@dcozargrafia`):
  - The charge of any movement accepted from the inbox goes back there when the movement is deleted, on the web and over MCP. Before, it was lost.
  - A charge you do not want is dismissed in the inbox, and no later sync brings it back.
  - The question before deleting says where the charge goes, also when its bank is no longer connected and it goes nowhere.

## [0.14.0] - 2026-12-27

### Added

- **The version in Settings** (PR #199, #196) — **Daniel Cózar** (`@dcozargrafia`):
  - The foot of Settings says which version of CZFinance is running, on the phone and on desktop. It is the version of the code loaded in that tab, so a tab left open since before a release still shows the old number.
  - The MCP server announces the version of the release, instead of a fixed `0.2.0`.

### Fixed

- **Adjust a balance with a future movement recorded** (PR #197, #169) — **Daniel Cózar** (`@dcozargrafia`):
  - With a movement dated in the future, adjusting that account or card always failed saying the balance had changed. The adjustment now starts from the balance on screen, and the future movement still counts when its date arrives.
  - Over MCP, `list_accounts` gives the balance on screen too; it included future movements.
  - An adjustment dated in the future is refused: it would erase the movements recorded until that date.
- **The history of a new account works back from its opening balance** (PR #201, #170) — **Daniel Cózar** (`@dcozargrafia`):
  - An account opened today and then given older movements showed a past that started from 0 and jumped on the day it was opened. The net worth chart, the account's own chart and `get_balance_history` now show what it held before, worked back from the balance you gave. Today's balance and later adjustments do not change.
  - The same goes for an account opened blank, synced with its bank or given a statement, and only then adjusted to its real balance.
  - It applies to balances given from this version on; an account that already has one keeps its history as it was.
- **A transfer made in the morning counts at once** (PR #200, #198) — **Daniel Cózar** (`@dcozargrafia`):
  - On the web, a transfer dated today was stored at 12:00, so before noon neither balance changed. It now takes the current time, like a new movement.
  - Moving an existing movement to today works the same way: its amount no longer leaves the balance until noon.
  - A transfer sent in the morning as still on its way can be marked as received before noon; it was refused.

## [0.13.0] - 2026-12-27

### Added

- **Every movement and transfer can be reached** (PR #188, #164) — **Daniel Cózar** (`@dcozargrafia`):
  - Movements and Transfers show 100 rows, say when there are more, and bring the next ones with "See more". Before, the list stopped at 100 without a word.
  - Rows ticked on Movements stay ticked when more load. A change of filter or search now clears them, so no action falls on a row out of sight.
  - Over MCP, `list_transactions`, `search_transactions` and `list_transfers` return a `nextCursor` while there are more rows, and take it as `cursor`. Reconnect the assistant if it does not see the new field.
  - `GET /api/transactions/page` and `GET /api/transfers/page` answer `{ items, nextCursor }`; the existing list routes do not change.
- **Movements says how many bank movements wait for review** (PR #194, #165) — **Daniel Cózar** (`@dcozargrafia`):
  - A link under the title gives the number and opens the inbox, whatever the filters. With none waiting, nothing shows.

### Fixed

- **The category filter on Movements shows and can be removed** (PR #192, #163) — **Daniel Cózar** (`@dcozargrafia`):
  - Opening a month's amount from Spending names the category among the filters, on a phone and on a computer. Removing it keeps the type, the dates and the rest.
  - The filters have a category field, so a category can be chosen on Movements too. It offers the ones of the type on screen.
  - A link to a category deleted or merged since says so instead of showing an empty list without a reason.
- **The setup wizard proposes the currency of your country** (PR #190, #166) — **Daniel Cózar** (`@dcozargrafia`):
  - Spain proposes EUR and Colombia COP, instead of Colombian pesos for everyone. Changing the country changes the proposal, unless you already chose a currency.
  - A country without a clear currency leaves the field empty, and the wizard cannot finish until you choose one.
- **Undoing a converted transfer works after its category or recurring expense is gone** (PR #189, #167) — **Daniel Cózar** (`@dcozargrafia`):
  - After merging its category, the movement returns in the category it was merged into. After deleting it, in "Other expenses" or "Other income", and the message says so. Both used to fail every time.
  - After deleting its recurring expense or recurring transfer, it returns without that link instead of failing.
  - A movement that came from the bank returns linked to its inbox row, so category suggestions keep learning from it.
- **The calendar's Spent matches the overview and Spending** (PR #193, #168) — **Daniel Cózar** (`@dcozargrafia`):
  - A purchase in installments counts only the month's share, in the month it was made and in each one that still pays for it. A day still shows the whole purchase, and a month with installments says so under the figures.
  - Over MCP, `summarize_transactions` and `get_calendar` now say that they count whole purchases, and point to `spending_by_category` for what a month spent.

### Development

- **The web's features no longer import each other in a cycle** (PR #162, #63) — **Daniel Cózar** (`@dcozargrafia`):
  - The accounts page moved to `balances/`, the new pocket page to `transfers/`, and the balance queries to `accounts/`. No screen or URL changes.
  - `boundaries.test.ts` has no allowed cycles left, and it now fails on an import that goes back along a documented exception.

## Older releases

Earlier releases are kept verbatim under [changelog/archive/](./changelog/archive/):

- [0.12.1](./changelog/archive/0.12.1.md) — 2026-12-26
- [0.12.0](./changelog/archive/0.12.0.md) — 2026-12-25
- [0.11.0](./changelog/archive/0.11.0.md) — 2026-12-24
- [0.10.1](./changelog/archive/0.10.1.md) — 2026-12-23
- [0.10.0](./changelog/archive/0.10.0.md) — 2026-12-21
- [0.9.0](./changelog/archive/0.9.0.md) — 2026-12-20
- [0.8.2](./changelog/archive/0.8.2.md) — 2026-12-19
- [0.8.1](./changelog/archive/0.8.1.md) — 2026-12-19
- [0.8.0](./changelog/archive/0.8.0.md) — 2026-12-19
- [0.7.0](./changelog/archive/0.7.0.md) — 2026-12-18
- [0.6.0](./changelog/archive/0.6.0.md) — 2026-12-17
- [0.5.0](./changelog/archive/0.5.0.md) — 2026-12-17
- [0.4.0](./changelog/archive/0.4.0.md) — 2026-12-17
- [0.3.0](./changelog/archive/0.3.0.md) — 2026-12-13
- [0.2.0](./changelog/archive/0.2.0.md) — 2026-12-11
- [0.1.0](./changelog/archive/0.1.0.md) — 2026-12-07
