# Domain

The finance domain: its goals, the decisions D1–D17 and the data model. Terms are defined in [glossary.md](./glossary.md).

## Goals

- Track where the user's money lives (bank products, cash, credit cards) and every movement between them.
- Work for any country and currency, with first-class support for Colombia (bank catalog, COP, `es-CO` formatting, dual-currency credit cards).
- Every operation is reachable by the web app and by AI agents (MCP) through the same use cases, except the writes that [stay in the web app](./mcp.md#only-in-the-web-app).
- Spanish and English from day one, in the API and the web.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | Balances and debts are **computed** from movements, never stored or overwritten. | One source of truth; editing a past movement can never desync a stored balance. |
| D2 | "Edit balance" in the UI creates a **balance adjustment** (observed balance + computed delta). | Fixes the balance without rewriting history; the correction stays visible and explainable. The first balance given to a source that nothing precedes, or that already moved before it was added to the app, is its **opening**: the history works back from it instead of starting at 0. Only the opening can be **corrected** (#252); every other adjustment is listed, never edited or deleted. |
| D3 | Transfers, balance adjustments and excluded transactions never count as income or expense in reports. A **refund** is an income the user marked as money back: it lowers the spending of its expense category in the month it arrives, and is never income ([below](#refunds-253)). | The first ones move or correct the user's own money, or the user marked them as not theirs to count (an expense paid for someone else); they are not spending. A refund undoes a purchase, so as income it would raise both what the month spent and what it earned. An excluded transaction and a refund still move their source's balance or debt (D1). |
| D4 | A **credit card** has its own debt balance; a **debit card** spends from its product. | Buying on credit does not reduce the savings balance; it increases debt. |
| D5 | Products and cash wallets hold **one currency**. A transaction on them uses that currency (not chosen). | Balances always add up without exchange rates. |
| D6 | A credit card's limit is in its product's currency; its **debt can be in several currencies**. A foreign-currency charge also stores its value in the card currency **on the purchase day**. | Matches dual-currency cards (common in Colombia) and single-currency cards alike. |
| D7 | Paying foreign-currency card debt records the **money sent and the units settled**. The difference against the average purchase-day cost is booked automatically as an **FX difference** expense or income. | The extra pesos paid at a worse rate are real money; reports must show them. |
| D8 | Transfer type (same bank, other bank, withdrawal, deposit, card payment) is **derived** from origin and destination, not stored. | A stored type can contradict the data after a correction. |
| D9 | Transfers have an optional **fee** (creates a linked expense in "Bank fees") and an optional **received date** (empty = in transit). | Interbank transfers cost money and can take a day to arrive. |
| D10 | A movement says who it was with through its **title** and its statement text (D15), not through a contact. | Bank and imported movements already carry the name, so a contact list was a second copy to maintain. |
| D11 | Recurring expenses **remind and wait for confirmation**; they never create transactions on their own. | No records of things that did not happen; variable bills get the real amount. |
| D12 | The user's **currencies** (chosen in the onboarding wizard) limit every currency picker. | A user in Colombia does not scroll through 300 currencies. |
| D13 | i18n lives in one shared package (`packages/i18n`, Paraglide) used by the API and the web. | One message catalog; the API translates errors and system category names. |
| D14 | A **pocket** is a product with `type = 'pocket'` and a `parent_product_id`: the product it sets money aside from. Its rules: the parent is a non-pocket product of the same user, the same bank account and the same currency, one level only; cards cannot belong to a pocket; a product with pockets cannot become a pocket, and a pocket's type cannot change. Every product also has a `yield_payout` (`daily` \| `monthly`), how often its interest is paid. | Colombian accounts let people set money aside inside one account ("home services", "transport"), each with its own effective annual rate. |
| D15 | A transaction has a **title** (≤ 120 characters, the short label that names it in every list) and a **description** (≤ 2 000 characters, the details shown in its detail sheet). An empty title falls back to the category name. The title is what a statement gives a movement; a statement line longer than a title keeps its full text as the description. A bank movement keeps the other party's name there, so its full text has a column of its own, `statement_full_text`. | One field doing both jobs forces a long title to name a movement, or details with nowhere to go. |
| D16 | The forecast starts from what the **accounts and cash wallets hold**, not from net worth. A credit card weighs through its **statement**: the payment the user records for a cut (the minimum, or more), less the transfers that reached the card after that cut, on its payment day. The app never derives that payment from the debt. | A card's debt is paid in installments, each purchase with its own months and the rate of its day, and extra payments change them; the bank's statement already folds all of that into one number. Subtracting the whole debt would sink the forecast with money the bank does not ask for yet. |
| D17 | An account, cash wallet or card is **closed**, not deleted, once it has history. Closing takes nothing out of the past: every balance, chart and total stays as it was. It needs nothing left to settle (balance and debt at 0, nothing in transit or dated later, no active recurring row, no open pocket, no bank account mapped to it), and every reason shows at once. A closed source takes no money: nothing is recorded on it, and the amount, date and source of what it holds stay as they are, while titles, notes and categories can still change. Its cards close with an account and reopen with it. Only a source with **no history** can be deleted; its opening adjustment (D2) is not history. | A bank account ends but its movements happened, and deleting them would change past net worth. A source closed with money on it would hide that money. The delete is for the one created by mistake. |

## Data model

All tables have `id` (text UUID, except where noted), `user_id` (FK → `user`, cascade), and `created_at`. Money columns are integer cents (`*_cents`). Currency columns are ISO 4217 codes.

| Table | Columns | Notes |
| --- | --- | --- |
| `user_settings` | `user_id` (PK), `country`, `locale`, `timezone`, `primary_currency`, `reminder_lead_days?`, `onboarded_at` | Written by the onboarding wizard. `reminder_lead_days` is how many days before a bill or a card payment falls due the app warns (null: no warning). |
| `user_currency` | (`user_id`, `code`) PK | The user's currencies; always includes `primary_currency`. |
| `bank` | `name` | Colombian users pick from a catalog; others type the name. |
| `bank_account` | `bank_id`, `name`, `last4?` | |
| `product` | `bank_account_id`, `type` (`savings` \| `checking` \| `payroll` \| `investment` \| `other` \| `pocket`), `name`, `currency`, `annual_rate_bps?`, `parent_product_id?`, `yield_payout?` | A **source**. `annual_rate_bps` is the effective annual rate (E.A.) in basis points (10000 = 100%); it only feeds an estimate, never a balance. A **pocket** (`type = 'pocket'`) sets money aside inside its `parent_product_id`: same bank account, same currency, one level (D14). `yield_payout` is `daily` \| `monthly`, how often the interest is paid. |
| `cash_wallet` | `name`, `currency` | A **source**. Several allowed (COP wallet, USD wallet). |
| `card` | `product_id`, `kind` (`debit` \| `credit`), `name`, `last4?`, `credit_limit_cents?`, `statement_day?`, `due_day?`, `brand?`, `interest_rate_bps?`, `interest_rate_period?`, `color?` | A **source**. Currency = its product's currency. `brand` is `visa` \| `mastercard` \| `amex` \| `diners` \| `other`; `interest_rate_period` is `monthly` (MV) or `annual` (EA), and the rate belongs to a credit card. `color` is presentation only. |
| `card_statement` | `card_id`, `closed_on`, `due_on`, `payment_cents` | What a credit card's statement asks for after one cut (D16), in the card's currency. `card_id` + `closed_on` is unique: recording the same cut again replaces the payment. |
| `card_payment_notice` | `card_id`, `due_on` | A card payment date already announced: having the row is the stamp. `card_id` + `due_on` is the key. It does not hang from `card_statement`, because a payment is announced while its statement is missing too, and recording it later must not repeat the date. |
| `category` | `name?`, `kind` (`expense` \| `income`), `system_key?` | System categories (`fx_loss`, `fx_gain`, `bank_fees`, `other_expense`, `other_income`) have a key and no stored name; the name is translated on read. An import row without a category is booked in `other_expense` / `other_income`. |
| `transaction` | `type` (`income` \| `expense`), `amount_cents`, `currency`, **source** (`product_id?` \| `cash_wallet_id?` \| `card_id?`), `primary_amount_cents?`, `category_id`, `recurring_expense_id?`, `expected_income_id?`, `paid_due_on?`, `transfer_id?`, `title?`, `statement_title?`, `statement_full_text?`, `description?`, `installment_months?`, `excluded`, `refund`, `occurred_at` | `primary_amount_cents` only for a credit-card charge in a foreign currency. `transfer_id` links the fee and FX entries a transfer created. `paid_due_on` is the due date of the recurring expense it paid (#173); null when it paid none. On an income, `expected_income_id` is the one it was expected as and `paid_due_on` the date it was expected on (#247). `title` names the transaction in a list, `description` holds the details (D15). `statement_title` is the statement text of an imported or bank movement, kept when the user renames its title (#131); null for one recorded by hand. `statement_full_text` is the bank's whole text (up to 2 000 characters) when `statement_title` cuts it, null otherwise: it is only shown, and every rule that compares text reads the cut one, so movements stored before it are still recognised (#271). `installment_months` spreads an expense over the months it belongs to: what a month spent counts only its share, while the movement keeps its date and its amount. `refund` only on an income: its `category_id` is then an expense category (#253). |
| `transfer` | **from** (`from_product_id?` \| `from_cash_wallet_id?`), **to** (`to_product_id?` \| `to_cash_wallet_id?` \| `to_card_id?`), `sent_amount_cents`, `sent_currency`, `received_amount_cents`, `received_currency`, `fee_cents?`, `cost_basis_cents?`, `bank_charge_ids?`, `bank_lines?`, `note?`, `sent_at`, `received_at?` | `cost_basis_cents` = purchase-day value released when paying foreign card debt. `bank_charge_ids` = the bank ids of the inbox charges booked as this transfer (#220): the inbox rows go with the bank's connection, these stay. `bank_lines` = the bank's line of each side (day, amount, text), so the same line is recognised again (#242); a line says whether its id is in `bank_charge_ids`, never the id itself. |
| `balance_adjustment` | **source** (one of three), `currency`, `observed_balance_cents`, `delta_cents`, `is_opening`, `note?`, `adjusted_at` | For a card, the balance is the debt in that currency. `is_opening` is decided when the row is written (see Opening balances); a later import or edit would make it impossible to tell. `delta_cents` is the difference when the row was written; balances and lists work it out again from `observed_balance_cents`. |
| `recurring_expense` | `name`, `amount_cents`, `currency`, **source**, `category_id`, `frequency` (`weekly` \| `monthly` \| `yearly`), `starts_on`, `next_due_on`, `skipped_on?`, `active` | Dates are calendar dates (`YYYY-MM-DD`) in the user's timezone. `skipped_on` is the last due date skipped, so the skip can be undone. |
| `budget` | `category_id`, `amount_cents`, `currency` | One budget per category: `user_id` + `category_id` is unique. What the category may spend in a month; the spent is read from that month's expenses and refunds. |
| `expected_income` | `name`, `amount_cents`, `currency`, `frequency` (`weekly` \| `biweekly` \| `monthly` \| `irregular`), `next_on`, `settled_on?`, `active` | The money the user expects. `next_on` is the anchor the occurrences count from (`YYYY-MM-DD`): an edit moves it only with a new date or frequency, and the forecast adds each one on its day. `settled_on`: every occurrence up to that day is answered, skipped or older than the question (#247); the ones that arrived are read from the movements. |
| `document` | **source**, `name`, `content_type`, `size_bytes`, `r2_key` | A file attached to a source (contract, terms, fee table), stored in the R2 bucket `DOCUMENTS` under a key namespaced by `user_id`. PDF or image, up to 10 MB. |

**Source columns.** A source is stored as three nullable foreign keys plus a `CHECK` that exactly one is set. This keeps referential integrity in the database (no "type + id" text pairs).

**Editing a transfer.** One that arrived the moment it left moves whole to its new date; an arrival recorded apart keeps its own, and the money cannot leave after it.

**Closed sources (D17).** `product`, `cash_wallet` and `card` have `closed_at?`, null while open. Cards closed together with their account share its instant, which is how reopening the account knows which ones to reopen; one closed earlier on its own stays closed. A card or a pocket cannot reopen while its account is closed. Every batch that moves money starts with `openSourcesGuard` (`accounts/open-guard.ts`), and closing compares a fingerprint of what it checked inside its own write, so a movement and a close at the same moment cannot both win. Deleting the last account of a bank deletes its bank account and the bank too, and the dialog says so.

**Currency rules.**

- Transaction on a product, cash wallet, or debit card: `currency` = the source's currency (derived; input ignored).
- Transaction on a credit card: `currency` ∈ the user's currencies. If it differs from the card's currency, `primary_amount_cents` is required.
- Transfer: `sent_currency` = origin currency. `received_currency` = destination currency, except for a credit card, where it is the debt currency being paid (any of the user's currencies).

## Balance rules

For a **product** or **cash wallet** `S` (single currency):

```
balance(S) = Σ income − Σ expense        (transactions on S, plus on S's debit cards)
           − Σ sent_amount               (transfers from S, from sent_at)
           + Σ received_amount           (transfers to S, only when received_at is set)
           + Σ delta                     (balance adjustments on S)
```

For a **credit card** `C`, debt per currency `k` (positive = owed):

```
debt(C, k) = Σ expense − Σ income        (transactions on C in k)
           − Σ received_amount           (received transfers to C in k)
           + Σ delta                     (adjustments on C in k)
```

Card total in its own currency = debt in its currency + Σ over foreign currencies of their **outstanding cost basis**.

**In transit** = Σ `sent_amount` of transfers with no `received_at`, shown per currency on the overview.

**History.** The same rules, applied to a ledger seen from a date: `computeBalancesAt` drops every movement after it (a transfer's `sent_at` and `received_at` are two dates, so in-transit money stays at the origin), and `assetsAndLiabilities` sums the result per currency. Month ends are calendar month ends in UTC, and the current month's point is "now".

**Opening balances.** The history (`get-balance-history.ts`) replays the ledger that `workBackOpenings` returns. A balance with an opening starts from `observed − Σ movements dated before it`, taken at its earliest adjustment, so an account opened today with 1,000 and then given −200 in October and −117 in November held 1,317 before them. That start is computed on every read (D1) and shown flat before the first movement. From the opening on, every balance is the same as without it. An adjustment is an opening when nothing on that balance is dated before it, or when it is the balance's first adjustment and the source has a movement dated before the day it was added to the app (in the user's timezone): it existed already, as an account opened blank and then synced with its bank did. Any other adjustment is a correction and stays on its date. An account opened with 0 or a blank balance writes no adjustment, so it starts from 0. An incomplete import can give a negative past, and it is shown as it is.

**Correcting an opening (#252).** `correct-opening.ts` changes the observed balance of one row, and everything else follows because an adjustment replays as `observed − what the ledger held`. The opening of a balance is one adjustment, the earliest dated on it (`openingAdjustments`), the same for the history, the list and the correction.

- **A later adjustment on that balance** keeps what the user saw then: the past changes and today's balance does not. 100,000 typed instead of 1,000, with −150 in October, −200 in November and an adjustment to 1,000, goes from 100,200 / 100,000 / 1,000 (October, November, today) to 1,200 / 1,000 / 1,000.
- **Without one,** today's balance moves by what was corrected.
- **The exception is a card's debt in another currency.** A card has one opening per currency. With a later adjustment the debt itself stays, but its average cost can change, and with it today's total in the card's own currency. The screen announces both figures before saving; freezing the total would mean storing it (D1).
- **Announced first.** The preview and the write share one calculation. The web sends back the figures it announced, and the write answers `balance_changed` when they are no longer right, when the row changed or when the balance got another adjustment. A movement that lands in the instant between the read and the write is not refused: it counts on top, as in an adjustment.
- **Not covered:** a source opened blank or with 0 has no opening row to correct. A pocket's first amount is a transfer, corrected there. A closed source takes no correction (D17).

**Yield estimate.** `balance × ((1 + rate)^(1/12) − 1)` a month and `balance × ((1 + rate)^(1/365) − 1)` a day, from `annual_rate_bps`. An estimate shown as "≈": the real interest arrives as an income or an adjustment (D2), never from this field.

**Forecast window (#249).** The forecast covers today and the next 30 days, whatever the day of the month; the days already lived start with the month. A movement already recorded with a date ahead moves the line once, on the day it changes what the accounts hold:

- **Counts:** an income or an expense, excluded or not, one later today included; a transfer leaves on `sent_at` and arrives on `received_at`, so one between the user's own accounts is 0. A purchase with a credit card is debt, and leaves with its statement (D16). A correction dated ahead moves nothing (D2).
- **A bill it paid** is already settled, so it is not projected again.
- **A payment to a card** that has not arrived, dated ahead or in transit, is taken from what the statement asks for, never below 0: the money leaves by the transfer. One that arrives after the next cut pays the next statement.
- **An expected income** counts on each date that waits, today included. One whose real income is recorded is answered and never counts again; a late one does not count, and `lateIncomes` names it ([below](#expected-incomes-247)).
- **Two card payments** can fall in the window, and one recorded statement gives one amount. The other is not counted and never derived from the debt (D16): `uncountedCardPayments` names it, when the card owes more than its statement asks for. Its statement is `missing` (the user can record it) or `open` (its cut is still to come).

**Forecast pace.** What the forecast subtracts each day from tomorrow on, for the spending nobody can date (`normal-week.ts`): the **normal week** divided by 7. The normal week is the median of the last 8 complete weeks, counted back from yesterday in the user's timezone, and a week without spending is zero.

- **Counts:** expenses in the primary currency paid from a product, a cash wallet or a debit card. One spread over months counts whole, in the week it was paid, because the money left then; budgets and spending still see it in parts.
- **Does not count:** a recurring expense's movements (projected on their dates), credit card purchases (the statement carries them, D16), excluded transactions, transfers and adjustments (D3).
- **A refund does not lower it.** It is the one place where a refund is not less spending: money back from one purchase says nothing of what a usual week costs. The forecast still starts from a balance that holds it.
- **A large payment** made by hand, a rent for example, makes its own week large and leaves the one in the middle nearly alone. It is not lost: today's balance already lacks it. The next one is only projected if it is a recurring expense.
- **Fewer than 3 complete weeks** since the first expense paid that way: there is no pace (`null`), the screen says so, and the line moves by what is known alone.
- **Known limit:** an expense recorded with a date ahead is on the line and the pace is still subtracted that day: the pace cannot know that it is part of the usual spending.
- **Known limit:** whoever spends in fewer than half of the weeks has a pace of 0.

## FX difference on card payments (D7)

For a payment of `paid_units` of foreign currency `k` on card `C`, sent from a source in the card's currency:

```
outstanding_basis = Σ primary_amount (charges in k) − Σ primary_amount (refunds in k) − Σ cost_basis (earlier payments in k)
outstanding_units = debt(C, k)
released_basis    = round(outstanding_basis × min(paid_units, outstanding_units) / outstanding_units)
difference        = sent_amount − released_basis
```

- `difference > 0` → expense in `fx_loss`; `difference < 0` → income in `fx_gain`; `0` → nothing.
- The transfer stores `cost_basis_cents = released_basis`. The transfer, its fee, and its FX entry are written in one `db.batch` (atomic on D1).
- Known limit: paying from a source whose currency differs from the card's currency books no FX difference. An adjustment on foreign debt scales the cost basis at the average rate of the debt already outstanding **at the adjustment's own instant**, so a later charge never re-values it; with no debt in that currency at that instant there is no rate, and the units stay in their own currency, out of the card total.

## Transfer types (D8)

| From → To | Type |
| --- | --- |
| product → product, same bank | `own_same_bank` |
| product → product, different bank | `own_other_bank` |
| product → cash wallet | `withdrawal` |
| cash wallet → product | `deposit` |
| cash wallet → cash wallet | `cash_exchange` |
| product or cash wallet → credit card | `card_payment` |

## Recurring expenses (D11)

- Pending = `active` and `next_due_on ≤ today` (in the user's timezone).
- **Confirm** creates a transaction (amount and date editable, defaults from the recurring expense), links it, and advances `next_due_on`, in one batch: all of it or nothing (#245). Of two confirmations at once, the second one's batch fails. Without a date it is booked now, and a recurring transfer always is: the start of the day would fall before an adjustment made today, which would absorb it (D2, #243).
- **Skip** advances `next_due_on` and keeps the date in `skipped_on`.
- **Undo** (#173): only the last due date settled goes back, whether it was paid or skipped (`reopenedDueDate` in `recurring-expenses/next-due-date.ts`). With a later one settled, going back would ask for that one twice, so the schedule stays.
  - **A confirmation** is undone by deleting its movement, from the toast, its details or MCP. The movement knows the date it paid (`paid_due_on`); one linked to the bill afterwards, or recorded before #173, has none and moves nothing.
  - **A skip** leaves no movement, so it is undone from the toast or from its row in `/recurring`, until the next due date is settled. Of several skips in a row only the last one comes back.
  - **A charge accepted from the inbox** goes back there when its expense is deleted, also when it had joined an expense recorded by hand. One from a statement is imported again.
  - The reminder already sent for that date is not sent again: the announced dates only move forward.
  - **Recurring transfers** follow the same rule, by deleting the transfer or undoing it to the inbox.
- **Edit** (#172): name, amount, source, currency (credit cards), category, frequency and the next due date. Only what is still to come changes: past movements keep their amount and their link. The rule for the dates is `recurring-expenses/edit-schedule.ts`, and a recurring transfer follows it too:
  - **A new date is the new day.** `starts_on` moves to it, so the later ones repeat from there. With the date untouched it stays (a Feb 28 may stand for the 31st), except when leaving weekly.
  - **Never a date already settled:** the next due date stays after the last one paid or skipped, or it would be asked for twice.
  - **Undo still works** when paying that date again leads to the same next due date; otherwise the schedule stays, and the user corrects the date by hand.
  - **Reminders:** a date earlier than the announced one is announced too; a new price alone announces nothing. A date moved away and back may be announced twice.
  - **Two devices:** a date or a frequency edited over a due date settled elsewhere is refused (`recurring_changed`); any other field goes in.
  - **Another currency** needs the amount again.
- **A bank charge may be the bill** (#171). The import preview and the inbox say so, and the row is that bill only when the user leaves it picked:
  - **Match:** the same account (a debit card's bill counts as its account's, where the bank brings the charge) and currency, at most 3 days away, and the exact amount or up to 15% off. An expense already recorded is measured from its own day and from the due date it paid (`paid_due_on`), since a late confirmation carries the day it was made. A bill in another currency than its account is not matched.
  - **Preselected** when the amount is exact or the bank's text has the bill's name. The exact amount wins, then the name, then, within one bill, the nearest day; two bills that tie are offered with none preselected. A similar amount alone is offered and never preselected.
  - **Pays a due date:** the charge is booked with the bill's name, category and link, and `next_due_on` advances. A due date takes one charge, and an earlier one still waiting has to be paid or skipped first.
  - **Joins an expense already recorded:** no second expense. It takes the bank's amount, day, statement text and id, and keeps its title and category, so importing again finds a duplicate.
    - **Its time** (#243, `joined-at.ts`): the instant of the bank's day nearest to the time it had, never later than now. On the same day it keeps its time, so an adjustment made that day stays on the side it was, and only a different amount moves the balance.
    - **An adjustment between the bank's day and the expense** does move the balance, and that is right. Seen 1,000 today, then a bill of 50 confirmed (950), and the bank says it was paid yesterday: those 1,000 already lacked it (D2), so the balance is 1,000 again.
- **Detected subscriptions** (#59): unlinked charges of one merchant, at a similar amount and a monthly or yearly rhythm, are suggested in `/recurring`. Dismissing or converting one is an answer, and it is about one plan (#215, `recurring-expenses/answered-subscriptions.ts`):
  - **Two plans of one merchant** are told apart by being charged side by side: at least twice closer together than one plan would charge. Answering one leaves the other.
  - **A price change** brings nothing back, however large. An answer hides the suggestion nearest in amount unless that one is proven to be another plan, so a plan that replaces the answered one, or shares a single period with it, counts as its new price.
  - **A converted one** is known by its linked charges, so renaming it brings nothing back either.
- Monthly and yearly advances keep the day of `starts_on`, clamped to the month's last day (Jan 31 → Feb 28 → Mar 31).

## Expected incomes (#247)

An expected income has dates, and each one **waits until it is answered**: it arrived, or it is not coming. Nothing is assumed when a date passes. The rules are pure, in `expected-incomes/income-schedule.ts`.

- **Arrived** is not stored on the expected income: it is the income movement that carries `expected_income_id` and `paid_due_on` (D1). So deleting that movement, turning it into a transfer or making it an expense opens its date again, and undoing the conversion closes it. This holds for an old income too, not only the last, unless a later date was skipped.
- **Not coming** moves `settled_on` to that date. Only the first date that waits can be skipped, because the mark covers everything before it.
- **Late** is a first date before today. It stays in To confirm, in the calendar (once, today) and under the forecast's chart, out of the balance: it may never come, and counting it would hide the day the money runs out. Only the first late date is asked about at a time.
- **The app answers by itself** when it is clear (`income-match.ts`), in a form, an import, the inbox or MCP, and says so with an Undo:
  - **Match:** the same currency, not excluded, not on a card, and the exact amount, or the expected income's name in the text with an amount up to 15% off.
  - **Days:** from 7 before the date (3 when it is weekly or biweekly) to 7 after it, and the nearest date that waits.
  - **Only one:** two expected incomes that fit are a guess, so neither is answered. Two incomes of one batch never take the same date: the exact amount wins, then the nearest day.
  - **Only new movements:** importing a statement again answers nothing, and an income recorded before is never matched backwards; the user can still point at it.
- **Two devices:** the link is written in the batch that records the income, guarded by the date still waiting. The income that comes second is recorded without a link. When the user named the date, that batch fails instead (`expected_income_settled`).
- **Undo** takes back the last skip, or unlinks the last income that arrived; the income stays in the ledger.
- **Edit:** a new date or frequency counts from there, and never a date already answered. A date in the past given to a new regular income only says the day it falls on, so it asks about nothing older than today.

## Refunds (#253)

Money back from a purchase is an income the user **marks** as a refund, with the expense category it came from. The app never guesses one, and keeps no link to the purchase.

- **It counts as less spending** in its category, whole and in the month it arrives, even when the purchase was in another month or spread over several. A category, a day or a month with more back than spent goes below zero.
- **One rule for every figure:** `transactions/counted-movement.ts` says which side a movement counts on and how much it adds. Overview, Spending, budgets, the calendar, the monthly summary and the MCP tools read it from there, never from `type`. The [forecast's pace](#balance-rules) is the only exception.
- **Its `type` stays `income`**, so balances, card debts and the cost basis need no rule of their own. The category's kind is the side it counts on, `expense`.
- **Filters:** "Expense" includes refunds and "Income" leaves them out, in Movements, in the links from Spending and in the MCP tools.
- **Never** spread over months, the payment of a recurring expense, a side of a transfer, or the arrival of an expected income: marking an income that was one opens its date again. Making it an expense takes the mark away.
- **Excluded wins:** a refund that does not count lowers nothing.
- **Budget alerts** look again at a category when a refund leaves it or changes in an edit. Deleting one, excluding it, or changing the category of many at once does not: the next expense there does.
- **The monthly summary** is not sent for a month that ends at zero or below.

## Statement import

One source, up to 500 rows, and a `dryRun` flag. Each row is `{ type, amount, occurredAt, title?, statementTitle?, description?, categoryId?, refund?, bill?, transfer? }`; `occurredAt` is a calendar date or an ISO datetime.

- **Statement text:** `statementTitle` is the statement's own text when `title` is a name given to it; without it, the title is the statement text. Every imported movement stores it in `statement_title`, and the duplicate check reads it (for a recorded movement, `statement_title`, else its title), so a renamed row is still recognised.
- **Duplicate:** same source, same type, same amount in cents, the same calendar day in the user's timezone (`user_settings.timezone`), and a statement text or a description both rows carry matches. Existing movements on those days and earlier rows of the same batch both count; the first occurrence wins.
- **Category:** the row's `categoryId` when given (its kind must match the type, and is expense for a refund), else the system `other_expense` / `other_income`, translated on read.
- **Refund:** only on an income, and never with `bill` or `transfer`. The user ticks it, in the import and in the inbox; a file whose type column says it, as the app's own CSV export does, comes ticked.
- **dryRun:** returns every row with `duplicate`, `possibleDuplicate`, its resolved category and `suggestedTitle`, the title the user gave earlier movements of the same counterparty (`transactions/suggest-title.ts`), `suggestedCategoryId`, the category the user gave them (`transactions/suggest-category.ts`; null when the row names its own), and `bills`, the recurring expenses it may be, each with the `key` a row's `bill` takes ([Recurring expenses](#recurring-expenses-d11)), and `transfers`, the transfers it may be a side of, each with the `key` a row's `transfer` takes ([below](#a-line-that-is-already-a-transfer-242-244)). A row takes one of the two, never both. It writes nothing.
- **Write:** the non-duplicate rows in one atomic `db.batch` of INSERTs of `ROWS_PER_STATEMENT` rows (`import-transactions.ts`), as many as fit in the 100 bound parameters D1 allows per statement, with the bills it pays or joins and the transfers it is, so it applies entirely or not at all. Returns `{ created, joined, matched, skipped, rows }`. A row that only looks like one — nothing both rows carry says it is the same movement or a different one — is imported and flagged `possibleDuplicate`.

Agents parse the statement themselves and always preview first (`docs/mcp.md#importing-a-statement`).

Bank sync (`importTransactions` only, never the CSV route or the MCP tool) passes an internal `externalId` per row, the bank's movement id; a row whose id the user already has, on any source and any day, or earlier in the same batch, is a duplicate before the fingerprint check, and the id is stored in `transaction.external_id`.

### A line that is already a transfer (#242, #244)

The money of a transfer counts once, so a bank's line that is one of its sides must not be booked beside it. The import preview and the inbox offer it, and the row is that transfer only when the user leaves it picked: two real movements of the same amount and day can both be recorded.

- **Match** (`transfers/transfer-match.ts`): the same source and direction, the exact amount (what left the origin, with or without its fee; what arrived at the destination), at most 3 days from the day it left, the day it arrived or the due date it paid. A side takes one line; a movement typed by hand and then converted leaves its side free for the bank's.
- **Preselected** only when it is the one candidate and at most 1 day away. When a row may be a bill too, neither is.
- **Joining** books no movement. The transfer keeps the line in `bank_lines` and its id in `bank_charge_ids`, so importing it again, or syncing it, finds a duplicate. The side of a converted transfer is recognised by the movement it replaced (`converted_from`).
  - **The transfer keeps its amounts and its dates.** They already produced its fee, its FX difference and the basis it released (D7), and a second side may already hang from them.
  - **Known limit:** with an adjustment between the day recorded and the bank's, the adjustment may have counted the money already, and the balance can be off by that amount. A bill moves to the bank's day in that case (#243); a transfer does not. Changing its date by hand fixes it.
  - **In transit:** the line of the destination receives it on the bank's day, never before it left, and after an adjustment made there that same day (D2).
- **A card payment** (#244): an income on a credit card and the expense of an account or a wallet, of the same amount in the card's currency, become one transfer. It is offered and never preselected, because a refund looks the same; one the user already marked as a refund is not offered. A payment in another currency is merged from Movements, where the two amounts are the two sides of the exchange (D7). A purchase with a card is debt and never converts.
- **Recurring transfers:** recording the real transfer by hand, or converting movements into it, settles the due date it paid, by the inbox's rule, and says so. Deleting or undoing it opens the date again.
- **Undo and delete:** deleting a transfer recorded by hand sends the charges that joined it back to the inbox; a statement's lines are imported again. Undoing a card payment puts both movements back.
- **Merging two movements** never changes a balance: the money leaves on the expense's day and arrives on the income's.
- **Editing:** a new amount or date keeps the lines, which are still what the bank said. A new source on one side drops the line of that side, so the line is offered again; the bank id stays, so the same synced charge does not come back.
- **Not matched:** another amount, or a fee the bank charges on its own line.

## Documents

A file attached to a source: contract, terms, or fee table. PDF or a common image, up to 10 MB, in the R2 bucket `DOCUMENTS` under `user_id/random-id` (the object key never comes from the uploaded name). Rows live in `document` with the same three-nullable-FK source shape. The download route streams the object with its `Content-Type` and an attachment `Content-Disposition`, after the ownership check. Upload and download stay in the web app; agents only list them.

## Internationalization (D13)

- `packages/i18n`: Paraglide catalog, locales `en` (base) and `es`. Message functions take the locale explicitly on the server (`m.key({}, { locale })`), so no per-request global state on Workers.
- API locale per request: `Accept-Language` (the web always sends its current locale), falling back to `en`. MCP uses the user's saved `locale`.
- API errors: `{ code, message }`. `code` is stable for logic; `message` is translated.
- Default categories are created in the user's language during onboarding and are editable data. System categories are translated on every read.
- MCP tool descriptions stay in English (models handle it best); tool output is user data.
- Money and dates are formatted with `Intl` in the user's locale.
