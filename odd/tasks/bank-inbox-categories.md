# Bank inbox categories

Let the user pick the category of a bank-synced movement in the inbox before accepting it, and have the
inbox propose one learned from how the user categorized earlier bank movements. Branch
`feat/bank-inbox-categories`, worktree `.worktrees/bank-inbox-categories`. Definition agreed with Dani by
interview (grilling, two rounds) on 2026-12-17; every recommendation was accepted as proposed.

## Specs

- **S1 — Assign in the inbox.** Dani: «poder asignar categorías directamente a los movimientos que llegan de
  la sincronización del banco.» Agreed: «selector por fila y asignación en bloque, ambos en la bandeja». A
  per-row category selector, plus assigning one category to every ticked row. Accepting books each row with
  its category.
- **S2 — Guess by learning, no AI.** Dani: «lo ideal también sería que el propio sistema "intuya" las
  categorías». Agreed: «solo (a) en v1», meaning learned from the user's own history. Explicit user rules are a
  later step; an AI model is out of scope.
- **S3 — History source.** Agreed: «(a), solo lo que vino del banco, con la categoría actual del movimiento».
  Learn only from accepted bank-sync rows joined to their transaction, using the transaction's *current*
  category, so a later recategorization in Movements is learned.
- **S4 — Match key.** Agreed (Q7 «sí»): the counterparty name (`creditor`/`debtor`, stored as `description`),
  normalized: lowercase, collapsed whitespace, accents removed. Exact match. When the row has no counterparty,
  use the concept (`title`) with digits removed, so «COMPRA TARJ 1234 MERCADONA 12/03» and «COMPRA TARJ 5678
  MERCADONA 19/04» match. No partial or fuzzy matching in v1.
- **S5 — Suggestion rule.** Agreed (Q8 «sí»): one earlier occurrence is enough; propose the most used category
  for the key, and on a tie the most recent; the category must match the row's kind (expense or income);
  «Otros gastos» and «Otros ingresos» (system `other_expense`/`other_income`) are never suggested and are not
  counted as history.
- **S6 — Proposal, never automatic.** Agreed: «preseleccionada y marcada como sugerida. Nunca aceptar filas
  solas». The suggestion comes preselected in the selector with a "suggested" mark; accepting the row
  unchanged accepts it. Nothing is accepted without the user, and the duplicate verdict (the
  `importTransactions` dry run) still applies to every accepted row.
- **S7 — Transfers carry no category.** Agreed (Q4 «sí»): pair, absorbed and converted rows show no selector
  and no suggestion (design D3).
- **S8 — The choice lives on screen.** Agreed: «(a), solo en pantalla». No migration. A reload brings the
  suggestions back. Bulk assignment overrides the suggestion of the ticked rows.
- **S9 — No history, no block.** Agreed (Q10 «sí»): a new counterparty has no suggestion; the selector stays
  empty and the row books to «Otros», as today. Accepting never requires a category.
- **S10 — Not in this feature.** Agreed (Q5 «sí»): no MCP inbox tools. Logged as a possible follow-up.

## Tasks

| ID | Specs | Route | Work | Commit |
| --- | --- | --- | --- | --- |
| T1 | S3, S4, S5, S9 | inline | Pure `bank-sync/suggest-category.ts` (normalize key, most used, tie → most recent, kind match, system excluded) with tests, same shape as `suggest-pairs.ts`. | 6322ebf |
| T2 | S3, S6, S7 | inline | `get-inbox.ts` returns `suggestedCategoryId` per pending row from one history query (accepted rows ⋈ transaction ⋈ category, user-scoped); none on pair/absorbed rows. Tests. | 6322ebf |
| T3 | S1, S6, S9 | inline | `POST /inbox/accept` takes optional per-row `categoryId` and forwards it to `importTransactions`; the category must be the user's and match the kind; the duplicate dry run is unchanged. Tests, including a foreign or wrong-kind category leaving rows pending. | 5c3f5fa, 1edc2f8, e0efdb2 |
| T4 | S1, S6, S7, S8, S9 | worker | Inbox UI: per-row selector, bulk assign on ticked rows, "suggested" mark, en+es strings; render and screenshot. | see T5 commit |
| T5 | all | worker | Docs: `docs/features.md`, `docs/screens.md`, `docs/fork.md` row, CHANGELOG. | T4+T5 commit |

Commits: T1+T2, T3, T4+T5. Checks before closing: `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test
&& pnpm build`; no staged file over 20,000 bytes. Push, PR and merge are Dani's decisions.

Known constraint: the suggestion is computed on the inbox read (not the cron), so it does not touch the 50
query cron budget; `getInbox` already runs one dry run per account, so T2 adds one query, not one per row.

## Log

- **L1** (Dani, relayed by the coordinator session): «poder asignar categorías directamente a los movimientos
  que llegan de la sincronización del banco.» «lo primero será entrevistarme "grilling" para ver el alcance y
  la aproximación a la solucion que adoptaremos, porque lo ideal también sería que el propio sistema "intuya"
  las categorías»
- **L2** Facts from exploration (develop@deec79c): accepted rows always book to `other_expense`/`other_income`
  (`accept-rows.ts:144-152`); `importTransactions` already takes an optional per-row `categoryId`
  (`import-transactions.ts:36`); `transaction.categoryId` is NOT NULL; no mapping or learned rules exist; no
  Workers AI binding; the inbox has no MCP tools.
- **L3** Round 1 (Q1–Q5): Dani «las 5 respuestas SÍ».
- **L4** Round 2 (Q6–Q10): Dani «6 a / 7 sí / 8. Sí / 9 a / 10 sí».
- **L5** Shared understanding confirmed: Dani «sí».
- **L6** T3 native review (RDD, lineage review-2d0996975aeaebb5): approved; advisory R1 (a stale category refuses the whole accept, kept on purpose: no account books while another is refused) and R3-001 (second lookup page untested, fixed in 1edc2f8). Independent verify (Risk: item 2): PASS for S1, S6, S9 and ownership; its stray-category probe pinned in e0efdb2.
- **L7** T4 bulk decision: one bulk picker per kind among the ticked rows; each applies only to ticked rows of its kind. Rendered with the mock harness and read the screenshot.
