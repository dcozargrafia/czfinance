# Glossary

Domain terms used in code, docs, and reviews. Code uses the English term; the Spanish UI label is in parentheses.

| Term | Meaning |
| --- | --- |
| **Bank** (Banco) | A financial institution the user has accounts with. |
| **Bank account** (Cuenta bancaria) | The user's contract with a bank. Groups products. It holds no money itself, so it is not a **source**. |
| **Product** (Producto) | A savings, checking, payroll, or investment product inside a bank account. Holds money in one currency. A **source**. |
| **Bank connection** (Conexión bancaria) | A bank the user authorized through their own Enable Banking application, with the consent's expiry and the accounts it shares. A **bank account link** is one of those accounts, mapped to a **product** or left unmapped (then it is never fetched). The link's identity is the bank's `identification_hash`, so a reconnect keeps the mapping. |
| **Review inbox** (Por revisar) | The staged bank movements (`bank_sync_row`) waiting for the user: nothing is in the ledger until they are accepted. Accepting books them as **transactions**; dismissing leaves them out for good. Deleting an accepted movement, or the transfer it was converted into, sends its charge back here. A **suggested pair** is the two halves of one transfer between the user's own accounts — an expense and an income of the same amount and currency, on two different accounts, booked within a day of each other — offered so accepting it writes one **transfer** instead of an income and an expense (D3). |
| **Pocket** (Bolsillo) | A product that sets money aside inside another product of the same bank account and currency. One level only; it has its own annual rate and no cards. |
| **Annual rate** (Tasa efectiva anual, E.A.) | The effective annual rate of a product, stored in basis points. Feeds an estimate of what the balance earns; never a balance. |
| **Yield estimate** (Rendimiento estimado) | What a balance would earn in a month or a day at its annual rate. An "≈" figure, not money the user has. |
| **Yield payout** (Pago del rendimiento) | How often a product's interest is paid: daily or monthly. The rate is the same either way. |
| **Cash wallet** (Efectivo) | Physical money the user holds, in one currency. A **source**. |
| **Card** (Tarjeta) | A debit card (spends from its product) or a credit card (has its own debt). A **source**. Carries a brand, an interest rate with its period (MV = monthly, EA = annual), and a presentation color. |
| **Source** (Cuenta) | Where money moves from or to: a product, a cash wallet, or a card. Stored as three nullable foreign keys with exactly one set. The app shows it as "Account" / "Cuenta"; "source" stays in the code, the API, the MCP tools and the database, where "account" would be confused with a **bank account**. |
| **Closed source** (Cerrada) | An account, cash wallet or card the user no longer uses. It keeps its history and its place in past figures, takes no new movements, and can be reopened (D17). |
| **Balance** (Saldo) | Money in a product or cash wallet. Always computed from movements. |
| **Debt** (Deuda) | What is owed on a credit card, per currency. Always computed. |
| **Cut** (Corte) | The day a credit card's statement closes: what was charged until then goes on that statement. |
| **Statement** (Extracto) | What a credit card asks the user to pay after a cut, by its payment day. The user records it (the minimum, or more); the app never derives it from the debt. |
| **Transaction** (Movimiento) | An income or an expense on one source. Changes the user's net worth. |
| **Excluded transaction** (No cuenta) | A transaction the user marked so no income or expense figure counts it: an expense paid for someone else, or money between the user's own accounts that could not become a transfer. It still moves its source's balance or debt, and still shows in every list and search. |
| **Refund** (Devolución) | Money back from a purchase, whole or in part: an income the user marked, in the expense category of the purchase. It lowers that category's spending and budget use in the month it arrives and is never income; its source's balance or debt moves as with any income. It is not an **excluded transaction**, which counts nowhere. |
| **Title** (Título) | The short label that names a transaction in every list, at most 120 characters. Empty falls back to the category name. |
| **Statement text** (Texto del banco) | What the bank or the imported statement called a movement, kept in `statement_title` beside the title the user gave it. The duplicate check, subscription suggestions and learning read it, so renaming a title changes none of them. Empty when the statement sent none; null for a movement recorded by hand. A bank text longer than a title is cut there, and kept whole in `statement_full_text` only to be read. |
| **Description** (Descripción) | The long free text of a transaction, with the details its title has no room for. Shown only in the transaction's detail sheet. |
| **Transfer** (Transferencia) | Moving the user's own money between two of their sources. Not income or expense. |
| **Transfer type** | Derived from origin and destination: own same bank, own other bank, withdrawal, deposit, cash exchange, card payment. |
| **In transit** (En tránsito) | A transfer that left its origin but has no received date yet. |
| **Fee** (Comisión) | Optional cost of a transfer, booked as a linked expense in "Bank fees". |
| **Primary amount** | Value of a foreign-currency credit card charge in the card's currency on the purchase day. |
| **Cost basis** | Purchase-day value of foreign card debt released by a payment. |
| **FX difference** (Diferencia en cambio) | Money gained or lost because foreign card debt was paid at a different rate than it was charged. Booked automatically. |
| **Balance adjustment** (Ajuste de saldo) | A correction to match the real balance. Stores the observed balance and the delta; never rewrites movements. |
| **Opening balance** (Saldo inicial) | The first balance given to a source that nothing precedes, or that already moved before it was added to the app. A **balance adjustment** whose past is worked back from it. |
| **Category** (Categoría) | What a transaction was for. System categories have a `system_key` and a translated name. |
| **Import** (Importación) | Recording a whole bank or card statement at once. Rows that already exist on the source are skipped; the preview is dry-run only. |
| **Document** (Documento) | A file attached to a source: contract, terms, or fee table. A PDF or an image, up to 10 MB, stored in R2. |
| **Counterparty** (Contraparte) | The name a bank or a statement gives for who a movement was with. Text the suggestions learn from, never an entity of its own. |
| **Recurring expense** (Gasto recurrente) | A repeating expense that appears in the "to confirm" inbox when due. |
| **Budget** (Presupuesto) | What a category may spend in a month, in one currency. One per category. Never "limit" nor "tope" in the app; the API's field for its amount is `limit`. |
| **Pace** (Ritmo) | What the forecast expects the user to spend a day: the median of their last complete weeks of everyday spending, divided by 7. Unknown with fewer than 3 weeks. |
| **User currencies** (Monedas) | Currencies the user chose in onboarding; they limit every currency picker. |
| **Primary currency** (Moneda principal) | The user's main currency, chosen in onboarding. |
| **Guest** (Invitado) | A user with no email the person owns, created by the "Try the demo" button. Explores the app with the demo ledger; cannot connect an AI agent. Becomes a real account when it signs up, and keeps what it recorded. |
| **Demo ledger** (Demo) | The sample data a guest finds: six months of movements, a bank with two products, a cash wallet, a credit card, and three recurring expenses. Fixed, so every guest sees the same numbers. |
| **Landing** | The signed-out home at `/`: the promise, how it works, an assistant connected over MCP, the feature list, the real screens, and the way in. |
| **Super admin** (Administrador) | The instance operator (`role = 'super_admin'`). Controls registration mode, demo availability, invites, and user access from `/admin`. |
| **Registration mode** (Modo de registro) | Instance policy controlling who can create an account: `open`, `invite_only`, or `closed`. |
| **Invite** (Invitación) | A revocable, optionally expiring and use-limited token (stored as a SHA-256 hash) that allows sign-up in `invite_only` mode. |
