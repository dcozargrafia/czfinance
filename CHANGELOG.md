# Changelog

All notable changes to CZFinance are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). A release's `### Development` section, after the others, holds what only contributors to the project see.

What is not released yet lives as one fragment per pull request in [changelog/unreleased/](./changelog/unreleased/README.md); a release folds them in here.

## [Unreleased]

## [0.18.2] - 2026-12-30

### Security

- **Bans and password resets apply everywhere** (PR #257) — **Daniel Cózar** (`@dcozargrafia`):
  - The ban of an account covers its AI agents too, for as long as it lasts.
  - Setting a new password through the reset email signs the account out on every device; sign in again with the new one.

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

## [0.12.1] - 2026-12-26

### Changed

- **Checkboxes follow the app's design** (PR #152, #134) — **Daniel Cózar** (`@dcozargrafia`): square and in the app's own colors in both themes, instead of the system's look, and easier to tap on a phone.
- **"Cantidad" instead of "Monto" in Spanish** (PR #154, #153) — **Daniel Cózar** (`@dcozargrafia`): the amount label and every sentence that said "monto" or "importe" now use the same word. English does not change.

### Fixed

- **No more empty parentheses in a new transfer** (PR #154, #153) — **Daniel Cózar** (`@dcozargrafia`): the amount label read "Amount ()" until a source was chosen. It now adds the currency only once there is one, as in "Amount (EUR)".
- **The whole currency code in New account** (PR #157, #155) — **Daniel Cózar** (`@dcozargrafia`): the currency selector next to the opening balance cut the last letter of the code, so "USD" read "USI". It now takes the width its code needs, on a phone and on a desktop.
- **Focus marks and the file field** (PR #160, #159) — **Daniel Cózar** (`@dcozargrafia`):
  - The text of a file field ("Choose file") sits in the middle of the field, not at its top.
  - A row of the desktop rail shows the same focus outline as every other control. The rows are a little further apart so it never touches the next one, and it is whole on the collapsed rail too.
  - Moving through an open list or menu, the active row has a complete outline inside its edge. Before, the panel cut its sides, and searchable lists marked the row with a background that was hard to see in the dark theme.

### Development

- **The shared components are a workspace package, `@dqfinance/ui`** (PR #156, #132) — **Daniel Cózar** (`@dcozargrafia`):
  - Any app of the workspace can import them (`@dqfinance/ui/button`) with their Tailwind mapping and base styles (`@dqfinance/ui/styles.css`). The app looks and behaves the same.
  - An app gives the components their words through `UiStringsProvider`; the text stays in `packages/i18n`.
  - The shell, the brand, the theme switch and the router states stay in `apps/web/src/shared/ui`; `docs/components.md` lists each with its reason. `shadcn add` now runs from `packages/ui`.
- **A catalogue of the shared components** (PR #158, #133) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm catalogue` opens a Storybook with every component of `@dqfinance/ui`, its variants and its states, in both themes and both languages, without an account or the API. It is never deployed.
  - A new component needs its stories: `pnpm test` fails when one is missing or does not render, and CI builds the catalogue.
- **Shared `Checkbox` and `AmountField`** (PR #152, #134) — **Daniel Cózar** (`@dcozargrafia`): the five native checkboxes and the three copies of the large amount field now come from the shared components, and Sign out in the menu is a `Button`. Both have a row in `docs/components.md`.

## [0.12.0] - 2026-12-25

### Added

- **A credit card's page shows its cycle and statement** (PR #146, #141) — **Daniel Cózar** (`@dcozargrafia`):
  - The new Statement section says when the card last cut, when to pay, what is left to pay and what was charged since. The statement is recorded and corrected there; before, only Budgets could do it.
  - When the statement of the last cut is not recorded, the section says the forecast does not count it yet, and keeps an unpaid earlier statement in sight.
  - The new MCP tool `list_card_cycles` gives an assistant the same figures.
- **Spending shows what is normal in each category** (PR #147, #142) — **Daniel Cózar** (`@dcozargrafia`):
  - `/spending` is now one bar chart above one table per currency: the current month so far, the average of the complete months before it, and each of those months. A selector chooses 3, 6 or 12.
  - Choosing a category shows it in the chart; choosing an amount opens its movements of that month. The choices stay in the link.
  - A category with no spending this month no longer disappears. A month without spending counts as zero in the average, and the months before the first expense do not count.
  - The new MCP tool `spending_history` gives an assistant the same figures.
- **The overview says which spending needs a look** (PR #148, #143) — **Daniel Cózar** (`@dcozargrafia`):
  - "To watch" replaces the five biggest categories. A category with a limit appears when a fifth or less is left, or it is over; one without appears when it is more than 20% and at least 20 € above its average. In other currencies the 20 € is 1% of what you usually spend a month in that currency.
  - Each category says why it is there and opens on `/spending`. With nothing to watch, it says so.
  - The month's spending shows what you usually spend beside it, per currency: the average of up to 12 complete months.

### Changed

- **The monthly summary notification opens `/spending`** (PR #147, #142) — **Daniel Cózar** (`@dcozargrafia`): the page no longer moves month by month, and the month summed up is its last complete one.
- **Spent and net on the overview count installments month by month** (PR #148, #143) — **Daniel Cózar** (`@dcozargrafia`): a purchase in installments weighs only each month's share, as on `/spending` and `/budgets`, in past months too. A note under the figures says so in the months that have installments.

### Removed

- **Safe to spend and the monthly target** (PR #146, #141) — **Daniel Cózar** (`@dcozargrafia`):
  - Budgets no longer opens with "What you can spend today": it holds only the limits per category.
  - The monthly target is gone from the settings and from the full export, and the saved one is deleted from the database.
  - The MCP tool `safe_to_spend` is gone. For the cards it listed, use `list_card_cycles`.
  - The forecast gives the same numbers as before.

### Fixed

- **The "Spread over" hint says what installments do** (PR #150, #149) — **Daniel Cózar** (`@dcozargrafia`): the movement form no longer says that only the budget sees the purchase in parts. The movement keeps its date and amount, and your monthly spending counts only each month's share.

## [0.11.0] - 2026-12-24

### Added

- **Readable titles for bank and imported movements** (PR #136, #131) — **Daniel Cózar** (`@dcozargrafia`):
  - In the review inbox and the CSV import preview, each row's title can be changed before accepting, and the movement is booked with it.
  - When a movement comes from a merchant the user already renamed, both screens propose that title; with nothing learned, the bank's text stays.
  - The bank's text is kept beside the title, so the duplicate check, the category suggestions and the subscription suggestions give the same results whether a title was changed or not.
  - The `import_transactions` MCP tool takes an optional `statementTitle` per row, the statement's own text when `title` is a name given to it.
- **Start over without deleting the account** (PR #138, #135) — **Daniel Cózar** (`@dcozargrafia`):
  - Settings → Data and account has "Start over": it deletes the ledger, the settings, the webhooks and the uploaded files, revokes the bank consents, and goes back to onboarding.
  - The sign-in, the role, the authorized MCP clients, the bank provider credentials and the devices that get notifications stay, so the only administrator can do it too.
  - It asks for the password and the email, like deleting the account, and both share one limit of failed attempts.

### Removed

- **Contacts** (PR #139, #130; PR #144, #140) — **Daniel Cózar** (`@dcozargrafia`):
  - The Contacts screen, its menu entry and every contact picker are gone: recording, importing or reviewing a movement never asks who it was with. A movement says it through its title and the bank's text.
  - A movement recorded by hand without a title now shows its category where it showed the contact.
  - The MCP tools `list_contacts`, `get_contact`, `create_contact`, `update_contact` and `delete_contact` are gone. The other tools ignore a contact sent to them: `list_transactions` and `summarize_transactions` filtered by one now answer with every movement.
  - The movements CSV no longer has the `counterparty` column. The full export no longer has contacts either.
  - The contacts already saved are deleted from the database. Movements, recurring expenses and expected incomes stay, without their contact. The link between a bill confirmed before this release and its recurring expense is lost.

## [0.10.1] - 2026-12-23

### Fixed

- **No trace of the previous account after switching accounts** (PR #127, #125) — **Daniel Cózar** (`@dcozargrafia`):
  - Signing out and then in with another account in the same tab no longer shows the first account's balances, movements or settings for a moment. Signing out empties what the app had loaded, and a session that ended another way (it expired, or changed in another tab) is caught before the next screen opens.
- **A browser stops receiving the previous account's notifications** (PR #128, #126) — **Daniel Cózar** (`@dcozargrafia`):
  - Signing out turns off that browser's notifications for the account, so the next person on the device sees none of its bills, reminders or monthly summary. Whoever signs in next can turn notifications on there instead of being told the browser belongs to another account, also when the previous session expired without signing out.

## [0.10.0] - 2026-12-21

### Added

- **Monthly summary push** (PR #121, #60) — **Daniel Cózar** (`@dcozargrafia`):
  - On day 1 of each month, on the user's own clock, one push sums up the month before: what it spent, the change against the month before and the category that rose the most (or the largest when none rose). Tapping it opens `/spending` on that month. A month with no spending sends nothing.
  - It goes to every signed-up user with notifications on, once per month; the daily run makes room for it only on the first days of a month.

### Changed

- **Charts animate again, and stay still under reduced motion** (PR #120, #62) — **Daniel Cózar** (`@dcozargrafia`):
  - The balance, forecast and contact charts draw their lines in when they appear and move to their new shape when the range or the comparison changes, with the motion tokens' reveal timing.
  - With `prefers-reduced-motion` on, they paint their final state at once, and dashed lines keep their dash.

### Security

- **Dependencies past their security advisories** (PR #123, #122) — **Daniel Cózar** (`@dcozargrafia`):
  - The server runs on Hono 4.13.27 and Seroval 1.6.12, past their advisories on route middleware, form validation, CSRF and page serialization. None of the Hono middleware bypasses was reachable in this app: every protected route kept asking for a session.
  - Better Auth moves to 1.7.31, with 21 releases of fixes to sessions and OAuth tokens, among them a refresh token granted without `offline_access` that kept working after the user's session ended.
  - MCP clients may need to authorize again once after the update: access tokens issued before it lack a claim Better Auth now requires.

### Development

- **A summary line per cron job** (PR #119, #108) — **Daniel Cózar** (`@dcozargrafia`):
  - Each job of the daily run logs one `scheduled.job_summary` line to Workers Logs: the users it handled against its cohort cap, what it processed (guests and rows deleted, bills, transfers, webhook calls, pushes, bank accounts, pages, movements), whether it failed or is off, and how long it took.
  - Counts and durations only: no amount, name, endpoint or id. The summary is built from what the jobs already return, so the run spends no extra D1 query.
- **`pnpm format:check` ignores what git ignores** (PR #118, #112) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm format` and `pnpm format:check` now run Prettier on the files git would commit, so local tool state hidden by a nested or global git ignore (`.atl/`, `.claude/settings.local.json`) no longer fails the check on one machine while CI passes.
- **Vite 8.3.8 and a route guard test** (PR #123, #122) — **Daniel Cózar** (`@dcozargrafia`):
  - Vite moves past the advisory that let a dev server exposed on the network run remote code.
  - A test sends every protected API route, with an encoded line break in each part of its path, without a session, and fails if any answers past its guard.
  - The MCP route no longer passes a key loader through `jwksUrl`: Better Auth now reads the signing keys in-process by default.

## [0.9.0] - 2026-12-20

### Added

- **Pending count on the Movements tab** (PR #116, #61) — **Daniel Cózar** (`@dcozargrafia`):
  - On mobile, the Movements tab carries how many bank movements wait in the inbox, so the daily review shows without opening the menu.

### Changed

- **Grouped navigation** (PR #116, #61) — **Daniel Cózar** (`@dcozargrafia`):
  - The desktop rail and the menu group their destinations under *Money* and *Plan*, with Contacts, Admin and Settings at the bottom. Collapsed to icons, a dot on To review says something waits.
  - Import leaves the navigation: it stays as the button on Movements.

### Fixed

- **"Sync now" tells what it brought, and what the bank has not confirmed yet** (PR #114, #113) — **Daniel Cózar** (`@dcozargrafia`):
  - The toast counts only the movements new to the inbox, not every one the bank sent again.
  - A booked movement the bank sends without an id yet (Santander does this for the current day's movements until it assigns them one, usually by the next day) is not stored, and the toast now says it arrives in a later sync.
  - A sync that found no live consent shows an error instead of "nothing new".

## [0.8.2] - 2026-12-19

### Changed

- **At most five push devices per account** (PR #107, #76) — **Daniel Cózar** (`@dcozargrafia`):
  - Turning on notifications in a sixth browser removes the oldest one, so every push and the daily reminders call a bounded number of devices. To get notifications again in a removed browser, turn them off and on in its settings.

### Development

- **Prettier formats the code** (PR #102, #93) — **Daniel Cózar** (`@dcozargrafia`):
  - `.prettierrc.json` holds the style (single quotes, semicolons, two-space indent, 120 columns) and `.prettierignore` leaves out Markdown, generated files and third-party skills. `pnpm format` writes it and CI's `check` job runs `pnpm format:check`.
  - The codebase was reformatted in one commit, listed in `.git-blame-ignore-revs` so `git blame` skips it.
- **The release bump reads who the change is for** (PR #101, #100) — **Daniel Cózar** (`@dcozargrafia`):
  - Fragments gain a `### Development` section for what only contributors see (skills, tooling, CI, contributor docs). Before 1.0 only `### Added` or `### Removed` proposes a minor; a release made only of `### Development` and fixes is a patch.
- **Worker sessions report back to their coordinator** (PR #104, #103) — **Daniel Cózar** (`@dcozargrafia`):
  - `issue-work` tells a session that was handed its issue to send the handing session a few lines (pull request URL, what changed, what is unverified) once the pull request is open or when it stops blocked, when its harness can message other sessions. A coordinator names its own session in the hand-off brief.
- **Merged branches clean themselves up** (PR #106, #105) — **Daniel Cózar** (`@dcozargrafia`):
  - GitHub deletes a pull request's head branch when it merges, and `develop` is protected against deletion and force pushes (no pull request required, so merging `main` back stays a direct push). `docs/git-and-deploy.md` describes both.
- **The sweep frees worktrees held by finished sessions** (PR #110, #109) — **Daniel Cózar** (`@dcozargrafia`):
  - A finished worker session can keep its agent process alive inside its worktree (T3 Code does until the thread is archived). The `issue-work` sweep now tells such a session from a live one and ends it before removing the worktree.

## [0.8.1] - 2026-12-19

### Added

- **Workflow skills and changelog fragments** (PR #96, #95) — **Daniel Cózar** (`@dcozargrafia`):
  - Three project skills carry an issue from idea to production: `issue-write` defines the problem, `issue-work` takes one issue from claimed to closed in its own worktree, resumable from any session, and `release` runs a full deploy or a hotfix, started only by hand. Each pull request now leaves a fragment in `changelog/unreleased/`, which `pnpm version:bump` folds into `CHANGELOG.md`.

### Changed

- **Docs restructured for any agent** (PR #94, #92) — **Daniel Cózar** (`@dcozargrafia`):
  - `AGENTS.md` is the one entry point (`CLAUDE.md` imports it, `.claude/skills` links `.agents/skills`). Shipped plans, `odd/` task logs and the divergence register are gone; `docs/domain.md` keeps the design decisions and `docs/upstream.md` the fixes worth proposing back. `architecture.md` gains code and deployment diagrams; `features.md`, `screens.md` and the README are slimmed; `mcp.md` lists all 67 tools.
  - React Doctor leaves the pre-commit hook and runs on demand with `pnpm lint:react`.
- **One home for the docs** (PR #98, #97) — **Daniel Cózar** (`@dcozargrafia`):
  - The root keeps only `README`, `LICENSE`, `TRADEMARKS`, `CHANGELOG`, `AGENTS` and `CLAUDE`. The coding standards, the glossary and the design guide move to `docs/` (`coding-standards.md`, `glossary.md`, `design.md`), indexed by `docs/README.md`; the archived releases move to `changelog/archive/`. The unlinked design-system snapshot `design/system.*` is gone.

## [0.8.0] - 2026-12-19

### Added

- **Due bills and recurring transfers reach the phone** (PR #80, #55) — **Daniel Cózar** (`@dcozargrafia`):
  - The daily cron announces due recurring expenses and transfers by **web push**, not only by webhook, once per due date and per channel (`push_notified_on`, migration 0030). Opening the app never silences the day's push. The lead-days setting moves from Webhooks to Notifications and governs both channels.
- **Contacts in the bank inbox, learned like categories** (PR #85, #79) — **Daniel Cózar** (`@dcozargrafia`):
  - Pending bank rows and the CSV import preview propose the contact used before for the same counterparty (marked «Sugerido»), per row or in bulk, with a one-click `Crear "X"` (business) that never creates silently. The choice teaches the next suggestion; `POST /inbox/accept` and the import validate the contact against the session user (D22).
- **A faster new-movement form** (PR #86, #56) — **Daniel Cózar** (`@dcozargrafia`):
  - The form proposes the last source used on the device (per type) and that source's most-used category; only amount, source and category stay up front, the rest folds under «Más detalles». Editing shows everything; a late suggestion never overwrites a manual choice (D24).
- **Budget alerts at 80% and when over** (PR #87, #57) — **Daniel Cózar** (`@dcozargrafia`):
  - An expense that makes its category budget cross 80% or 100% of the month sends a push, once per threshold, budget and month (`notified_80_for`/`notified_100_for`, migration 0031), checked when the expense is written — including imports and inbox accepts, one alert per import. No devices means no stamp, so enabling notifications later still alerts on the next crossing (D25).
- **Export all my data and delete my account** (PR #89, #58) — **Daniel Cózar** (`@dcozargrafia`):
  - `GET /api/user-data/export` (JSON of everything, secrets never included) and `…/transactions.csv` (Excel-ready, formula-injection guarded); `POST /api/user-data/delete` asks the password and the typed email, is capped at 5 attempts an hour, protects the last super admin, revokes the bank session, and deletes every owned row in one atomic batch — R2 documents after, best effort. The privacy page now says the app has in-account deletion (D26).
- **Subscriptions you never registered, detected** (PR #88, #59) — **Daniel Cózar** (`@dcozargrafia`):
  - `/recurring` asks «¿Es esto una suscripción?» for repeated unlinked charges (same counterparty, ±15% amount, monthly or yearly cadence, active streak), prefills the recurring-expense form with the median and links the past charges in one atomic batch. Dismissals are remembered per user (`subscription_dismissal`, migration 0032) (D27).

### Changed

- **Notifications explain themselves** (PR #84, #81) — **Daniel Cózar** (`@dcozargrafia`):
  - On iPhone/iPad in a Safari tab the Notifications section gives the Add to Home Screen steps instead of «this browser cannot»; a Worker without its VAPID keys is named as a server configuration problem; Brave gets its Google-services hint (D23).
- **Deploying this instance documents the web push keys** (PR #83, #82) — **Daniel Cózar** (`@dcozargrafia`): the README's deployment section now explains the `VAPID_*` Worker secrets, how to generate them and what rotation costs.


## [0.7.0] - 2026-12-18

### Added

- **The overview, redesigned** (PR #77, #72) — **Daniel Cózar** (`@dcozargrafia`):
  - `/overview` keeps the balance band, «Por confirmar» when it has items, the new **Gastos** block (the top 5 spending categories against their budget, on one shared scale) and the last five movements; the period control is reduced to the month, titles are short, and a block with no data renders nothing.
  - Nothing is lost: the month forecast moved to `/calendar`, safe-to-spend to `/budgets`, and net worth with its per-currency breakdown and the 3M/12M chart to `/accounts`. The precedent «Budgets never appear on the overview» is revoked; `/budgets` keeps its full detail.
  - The design canvas is part of the repo: `design/system.md` and `design/system.html` are tracked, artboard folders are ignored.
- **The web app is installable** (PR #73, #52) — **Daniel Cózar** (`@dcozargrafia`):
  - A Web App Manifest (`display: standalone`, `start_url: /overview`, CZFinance name and kit icons) makes it installable from Safari. On iOS 16.4–17 this is also what lets web push reach the installed app.

### Changed

- **Work flows through GitHub issues** (PR #71) — **Daniel Cózar** (`@dcozargrafia`): the backlog lives in the repository's issues with priority labels; `AGENTS.md` documents the flow (one issue, one branch, one pull request), and closed `wontfix` issues record the decisions against.
- **One TypeScript version** (PR #75, #53) — **Daniel Cózar** (`@dcozargrafia`): `apps/web` pins `typescript@7.0.2` like the root and `apps/api`; the web type-checks on 7 with no code changes.
- **A new account opens in EUR** (PR #51) — **Daniel Cózar** (`@dcozargrafia`): the currency of the new-account form defaults to EUR when the user has it enabled, otherwise the primary currency.
- **A two-tier pre-commit size check** (PR #50) — **Daniel Cózar** (`@dcozargrafia`): code keeps 5,000 tokens; `*.md` and the root `design/` folder get 12,000.
- **The docs no longer ask for a monthly upstream merge** (PR #74, #54) — **Daniel Cózar** (`@dcozargrafia`): the Standing in `docs/fork.md` (no scheduled sync, parity is not a goal) is now the only rule.
- **`docs/fork.md` is an index** (PR #47) — **Daniel Cózar** (`@dcozargrafia`): each divergence row links to its full entry under `docs/divergences/`, one file per area.


## Older releases

Earlier releases are kept verbatim under [changelog/archive/](./changelog/archive/):

- [0.6.0](./changelog/archive/0.6.0.md) — 2026-12-17
- [0.5.0](./changelog/archive/0.5.0.md) — 2026-12-17
- [0.4.0](./changelog/archive/0.4.0.md) — 2026-12-17
- [0.3.0](./changelog/archive/0.3.0.md) — 2026-12-13
- [0.2.0](./changelog/archive/0.2.0.md) — 2026-12-11
- [0.1.0](./changelog/archive/0.1.0.md) — 2026-12-07
