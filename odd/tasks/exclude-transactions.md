# Movimientos que no cuentan en ingresos ni gastos

Feature `exclude-transactions`. Rama `feat/exclude-transactions`, worktree `.worktrees/exclude-transactions`, desde `develop`.
Definición cerrada con Dani en una entrevista `grilling` (Q1–Q10) el 2026-12-17; cada spec cita su pedido o su respuesta literal y la propuesta que aceptó.

## Specs

- **S1 Pedido.** «que pueda marcar movimientos para que no cuenten en los ingresos o gastos».
- **S2 Para qué** (Q1, Dani: «a b y c»). Una marca simple por movimiento para: (a) movimientos entre cuentas propias que la conversión a transferencia no cubre (importes o monedas distintos, cuenta no registrada); (b) reembolsos; (c) gastos de otra persona que se adelantaron. Se marca cada mitad que no debe contar. Sin vincular reembolso con gasto y sin modelar préstamos.
- **S3 El saldo no cambia** (Q2, Dani: «si»). Un movimiento marcado sigue moviendo el saldo de su producto o efectivo, la deuda de su tarjeta, el patrimonio y el punto de partida del disponible y del pronóstico (D1, D16), exactamente igual que hoy. Solo deja de contar como ingreso o gasto.
- **S4 Qué lo excluye** (Q3, Dani: «de acuerdo»). Regla: toda cifra que diga "ingreso" o "gasto" lo ignora; toda cifra que diga "saldo", "deuda" o "lo que hay" lo cuenta. Lo excluyen:
  - totales del periodo (`/api/transactions/summary`, la usa el overview);
  - presupuestos (gastado del mes y amortización de cuotas);
  - gasto por categoría (`/spending`);
  - el ritmo de gasto del disponible (gasto del mes y cuotas), no su punto de partida;
  - la proyección de gasto del pronóstico, no su saldo inicial;
  - calendario (gastado/recibido por día);
  - contactos: gastado, recibido y número de movimientos, en la lista y en la ficha (el movimiento sigue en la lista de movimientos del contacto).
  Lo siguen contando: saldos, deuda, patrimonio y los ciclos de tarjeta (`list-card-cycles.ts`, deuda real). Webhooks y push no llevan totales: nada que cambiar.
- **S5 Cómo se marca** (Q4, Dani: «ñme parece bien»). Un interruptor reversible «No contar en ingresos ni gastos» en el formulario del movimiento, para cualquier ingreso o gasto editable. Desmarcar lo devuelve a contar como antes; no borra ni reescribe nada. Los movimientos de una transferencia (comisión, diferencia en cambio) quedan fuera porque ya no son editables (`transaction_from_transfer`, 409).
- **S6 En bloque** (Q5, Dani: «me parece bien»). Desde la lista de movimientos, con la selección existente: botones «No contar» y «Volver a contar» para cualquier número de movimientos seleccionados, en una sola escritura. Cada acción de la barra se muestra solo cuando aplica (convertir en transferencia sigue exigiendo exactamente dos). La bandeja del banco no marca: se acepta y después se marca en la lista.
- **S7 Cómo se ve** (Q6, Dani: «perfecto»). Sigue apareciendo siempre: lista, búsqueda `q`, filtros (tipo, categoría, cuenta, contacto), lista del contacto, y las tools MCP de lista y búsqueda. En la fila y en la ficha: importe en gris neutro con su signo + o −, etiqueta «No cuenta» y texto para lectores de pantalla «No cuenta en ingresos ni gastos». Sin filtro nuevo. No hay exportación de movimientos en la app: nada que decidir.
- **S8 Datos** (Q7, Dani: «bien»). Columna `transaction.excluded` (`integer` booleano, `NOT NULL DEFAULT 0`), migración aditiva 0029 generada con `drizzle-kit generate`; los movimientos existentes quedan en 0. `guestOwnedTables` no cambia (el traspaso es un `UPDATE` de `userId`). El ledger de la demo no cambia.
- **S9 MCP** (Q8, Dani: «bien»). `create_transaction` y `update_transaction` aceptan `excluded: boolean`; `list_transactions` y `search_transactions` devuelven `excluded`; las tools de resumen, gasto, presupuesto y contactos lo excluyen por compartir las consultas. Sin tool en bloque. El interruptor también está en el formulario de alta.
- **S10 Nombre** (Q9, Dani: «bien»). Código: **Excluded transaction**, columna `excluded`. UI: etiqueta «No cuenta», interruptor «No contar en ingresos ni gastos» (en: "Not counted", "Don't count as income or expense"). Entrada nueva en `GLOSSARY.md` y D3 ampliada: "Transfers, balance adjustments and excluded transactions never count as income or expense in reports".
- **S11 Interacciones** (Q10, Dani: «bien»).
  1. Convertir en transferencia un movimiento marcado está permitido; «Deshacer» lo repone con su marca: la foto de `converted_from` guarda `excluded`, y una foto anterior sin ese campo se lee como `false`.
  2. Un gasto en cuotas marcado no cuenta en ninguno de los meses que reparte.
  3. Confirmar un gasto recurrente, importar un CSV y aceptar desde la bandeja crean movimientos sin marcar; la detección de duplicados de la importación no mira la marca.

## Decisions

- **D-A Reporting-only flag, como `installmentMonths`.** Lo leen los agregados de informe; `getLedger`/`compute-balances.ts` no lo miran (S3).
- **D-B `transactionFilters` no lleva la exclusión.** Lo comparten la lista (que debe mostrar los marcados, S7), el resumen y el calendario (que deben excluirlos, S4). El predicado `excluded = 0` va en cada consulta de informe, no en el filtro compartido.
- **D-C Endpoint en bloque** `POST /api/transactions/exclusion` con `{ ids (1–200), excluded }`; actualiza solo filas del `userId` de la sesión sin `transferId`, y devuelve cuántas cambió. D1 admite 100 parámetros por sentencia: los ids se parten en trozos (≤90 por UPDATE) dentro de un único `db.batch()`, atómico en D1. Su commit va solo, con `Risk: item 2` (escribe filas por ids que manda el cliente).

## API contract (T1–T3, consumed by T4)

- Every transaction view (`toTransactionView`, the `list_transactions`/`search_transactions` rows and `GET /api/transactions` rows) carries `excluded: boolean`.
- `createTransactionInput` gains `excluded: z.boolean().optional()` (omitted = `false`); `updateTransactionInput` accepts `excluded?: boolean` (omitted = unchanged). The MCP tools `create_transaction`/`update_transaction` inherit it.
- `POST /api/transactions/exclusion` body `{ ids: string[] (1–200, non-empty strings), excluded: boolean }` → `200 { updated: number }`. Only rows of the session user with `transferId IS NULL` change; unknown or foreign ids are ignored (not an error). Session only, no MCP tool.

## Files (the `docs/fork.md` D15 row points here; `fork.md` sits at the 20,000-byte commit limit)

- API `apps/api/src/features/`: `transactions/` (`transaction.schema.ts`, `create-transaction.ts`, `update-transaction.ts`, `merge-transaction-update.ts`, `list-transactions.ts`, `search-line.ts`, `summarize-transactions.ts`, `set-transactions-excluded.ts`, `transactions.routes.ts`), `calendar/get-calendar.ts`, `budgets/list-budgets.ts`, `spending/` (`get-category-spending.ts`, `get-safe-to-spend.ts`, `get-forecast.ts`), `counterparties/` (`list-counterparties.ts`, `get-counterparty.ts`), `transfers/converted-movements.ts`, with their tests; generated `apps/api/migrations/0029_blue_champions.sql` with its snapshot and journal entry.
- Web `apps/web/src/`: `features/transactions/` (`transactions-api.ts`, `new-transaction-form.tsx`, `transaction-row.tsx`, `transaction-detail-dialog.tsx`, `transactions-page.tsx`), `test/exclude-transactions.test.tsx`.
- Both i18n catalogs, `GLOSSARY.md`, design D3 and the data model, `docs/features.md`, `docs/mcp.md`.

## Later

- Marcar desde la bandeja del banco antes de aceptar (S6).
- Un filtro "solo excluidos" en la lista (S7).
- Un ejemplo de compra + reembolso marcados en la demo (S8).
- Vincular un reembolso con su gasto para que cuente neto; préstamos (S2).

## Tasks

| # | Task | Specs | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | API: columna `excluded` + migración 0029; `excluded` en create/update input, vista y tools MCP; foto de `converted_from` con default `false` | S5, S8, S9, S11.1, S11.3 | inline | `2fd825d` |
| T2 | API: excluir de resumen, calendario, presupuestos, gasto por categoría, disponible (gasto), pronóstico (gasto) y contactos; saldos y ciclos de tarjeta intactos | S3, S4, S11.2 | inline | `2fd825d` |
| T3 | API: endpoint en bloque | S6 | inline | `79f4e20` (native review approved, lineage review-6797587669c664cc) |
| T4 | Web: interruptor en el formulario, fila y ficha atenuadas con «No cuenta», acciones en bloque; ambos catálogos i18n | S5, S6, S7, S9, S10 | inline | `906eba2` |
| T5 | Docs: `GLOSSARY.md`, D3 y modelo de datos en la domain design, `docs/features.md`/`docs/mcp.md` si aplica, fila D15 en `docs/fork.md` | S10 | inline | `8464b05` |

Checks antes de cerrar: `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test && pnpm build`; ningún archivo staged > 20.000 bytes; render de la lista con agent-browser.

## Log

- **L1** (Dani, 2026-12-17, literal): «que pueda marcar movimientos para que no cuenten en los ingresos o gastos». Paso 1 definición sin rama ni código; paso 2 en worktree `.worktrees/<feature>` desde `develop`; push, PR y merge los decide Dani; avisar a la sesión coordinadora al cerrar la definición y al tener la rama lista.
- **L2** Entrevista Q1–Q10 cerrada; respuestas literales citadas en S2–S11. Dani aprobó la definición: «dale».
- **L3** Revisión de la sesión coordinadora: trocear el endpoint en bloque por el tope de 100 parámetros de D1 (test con >100 ids); un test por agregado de S4 más uno de que saldos, deuda, patrimonio y ciclos de tarjeta no cambian; revisar los parciales "vs mes anterior" del overview; commit del endpoint en bloque aparte con Risk item 2; el doc vive solo en el worktree.
- **L4** Cerrado. Gate: `pnpm check-types` 0, `NODE_OPTIONS=--no-warnings pnpm test` 786 api + 136 web node + 82 web vitest + 8 scripts, 0 fallos, `pnpm build` 0. Verificación independiente: S3–S11 cumplidas, render de `/transactions` con el arnés mock (etiqueta «No cuenta», barra en bloque). Revisión nativa del endpoint en bloque aprobada, con una sugerencia: limitar el largo de cada id. `search_transactions` agrega `| excluded` solo a los movimientos marcados, para no cambiar las demás líneas.
