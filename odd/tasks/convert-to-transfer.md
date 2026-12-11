# Convertir un movimiento en transferencia

Feature branch `feat/convert-to-transfer`, worktree `.worktrees/convert-to-transfer`, desde `origin/develop` (3615b8a).

## Specs

Requirement source: Dani's form decision of 2026-12-11, relayed by the coordinating session. The quoted lines are verbatim.

- **S1** Cuatro sitios de conversión:
  - (a) «bandeja bancaria, una fila suelta cuando la otra pata no está sincronizada»;
  - (b) «bandeja, emparejar a mano dos filas que la sugerencia no detectó»;
  - (c) «tabla de movimientos, un movimiento ya registrado»;
  - (d) «tabla de movimientos, fusionar dos (gasto en A + ingreso en B)».
- **S2** «Destino del otro lado: producto propio, efectivo o tarjeta de crédito.»
- **S3** «Si el otro lado también está sincronizado y su pata llega DESPUÉS, la bandeja la reconoce y la absorbe en la transferencia sola.»
- **S4** «Importes: v1 SOLO mismo importe y misma moneda. Comisión y divisa, después.»
- **S5** «Reversible: sí, con "Deshacer" en la transferencia.»
- **S6** «NO se pueden convertir: compras en cuotas, movimientos ligados a un gasto recurrente, cargos de tarjeta de crédito (son deuda, no salida de dinero), y comisiones o diferencias de cambio que ya cuelgan de una transferencia.»
- **S7** «También como tool MCP.»
- **S8** «Regla D3: una transferencia nunca es ingreso ni gasto.»
- **S9** «transfer tiene from/to con exactlyOne y el check transfer_one_destination (producto, efectivo o tarjeta). sentAmountCents y receivedAmountCents existen, así que la divisa futura no exige migrar el modelo ahora.»

Out of scope, another session owns it: a movement linked to a recurring expense stays unconvertible until that feature lands (S6 third clause is only the guard here).

## Decisions

- **D-A La conversión borra los movimientos y escribe la transferencia.** Es la única forma de cumplir S8 sin tocar `compute-balances.ts` ni los otros agregados (spending, budgets, dashboard, calendar): un movimiento que sigue en el libro cuenta como ingreso o gasto en todos ellos. La transferencia entra donde ya se leen las transferencias. Verificado: `balances/get-balances.ts:73-87` suma la tabla `transfer`.
- **D-B Deshacer necesita la fila exacta.** Se guarda el movimiento borrado (y las filas de bandeja que lo apuntaban) en `transfer.converted_from`, JSON validado con zod. Sin esa copia, deshacer perdería título, categoría, contraparte y `external_id`.
- **D-C La transferencia conserva el título del movimiento como `note`** cuando entra en 200 caracteres. `note` no tiene límite en el modelo pero `createTransferInput` limita a 200.
- **D-D Deshacer se ofrece mientras `converted_from` exista**, aunque la transferencia se haya editado después: restaurar los movimientos descarta las ediciones. Decidido así por ser el camino más chico y reversible.
- **D-E Origen de una conversión de (c)/(d) = producto o efectivo** (la fuente del movimiento). Una tarjeta no puede ser origen; queda excluida por S6.
- **D-F La carrera se resuelve en el batch.** El insert de la transferencia se guarda con `exists (movimiento sin transfer_id)` y el delete de los movimientos con `exists (transferencia con ese id)`, el mismo patrón que `accept-pair.ts:61-99`.

## Tasks

| # | Task | Specs | Route |
| --- | --- | --- | --- |
| T1 | `transfer.converted_from` + migración generada | S5, S9 | inline |
| T2 | `convert-to-transfer.ts`: un movimiento → transferencia, con los cuatro rechazos | S1c, S2, S4, S6, S8, S9 | inline |
| T3 | `convert-to-transfer.ts`: fusionar dos movimientos (gasto en A + ingreso en B) | S1d, S4 | inline |
| T4 | `undo-converted-transfer.ts`: restaurar los movimientos y borrar la transferencia | S5 | inline |
| T5 | Rutas + códigos de error + catálogos i18n | S1, S5, S6 | inline |
| T6 | Tool MCP `convert_to_transfer` y `undo_converted_transfer` | S7 | writer |
| T7 | Web: tabla de movimientos, convertir y fusionar, con Deshacer | S1c, S1d, S5 | writer |
| T8 | Bandeja: (a) fila suelta con destino elegido, (b) emparejar a mano; absorber la pata tardía | S1a, S1b, S3 | bloqueada por PR #28 |
| T9 | `docs/fork.md`, `docs/architecture.md`, `GLOSSARY.md` | — | inline |
| T10 | `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test && pnpm build` | — | inline |

## Log

**L1** — Encargo verbatim de la sesión coordinadora:

> ## Convertir un movimiento en transferencia
> Decidido por Dani (formulario, 2026-12-11):
>
> - Se puede convertir desde CUATRO sitios: (a) bandeja bancaria, una fila suelta cuando la otra pata no está sincronizada; (b) bandeja, emparejar a mano dos filas que la sugerencia no detectó; (c) tabla de movimientos, un movimiento ya registrado; (d) tabla de movimientos, fusionar dos (gasto en A + ingreso en B).
> - Destino del otro lado: producto propio, efectivo o tarjeta de crédito.
> - Si el otro lado también está sincronizado y su pata llega DESPUÉS, la bandeja la reconoce y la absorbe en la transferencia sola.
> - Importes: v1 SOLO mismo importe y misma moneda. Comisión y divisa, después.
> - Reversible: sí, con "Deshacer" en la transferencia.
> - NO se pueden convertir: compras en cuotas, movimientos ligados a un gasto recurrente, cargos de tarjeta de crédito (son deuda, no salida de dinero), y comisiones o diferencias de cambio que ya cuelgan de una transferencia.
> - También como tool MCP.
>
> ## Cómo trabajar
> 3. COLISIÓN: hay un PR abierto (#28, fix/first-sync-survives-reload) que toca apps/api/src/features/bank-sync/{update-link.ts,sync-bank-accounts.ts,bank-sync.routes.ts,list-connections.ts}. No los edites al principio: arrancá por el modelo de transferencias, el lado de movimientos y la UI, y cuando #28 esté mergeado rebaseás para tocar la bandeja.
> 4. docs/fork.md: si el cambio es una divergencia, actualizá su fila en el mismo commit.
> 5. No pushees ni abras PR: commit en tu rama e informe (plan, archivos, checks, hash) a la coordinadora.

**L2** — PR #28 toca además `shared/log.ts`, `test/app.ts`, `accounts-page.tsx`, `docs/fork.md` y los dos catálogos i18n (`git diff --stat 3615b8a origin/fix/first-sync-survives-reload`). T5 y T9 se commitean después del rebase, o al menos se revisa el conflicto.

**L3** — Verificado que `transaction.transfer_id` sólo apunta a comisiones y diferencias de cambio (`create-transfer.ts:105`); las patas de una transferencia no son transacciones, viven en la tabla `transfer`. La frase del encargo «Una pata es un transaction con transferId» describe el vínculo auxiliar, no la pata. Confirma D-A.

**L4** — `bank_sync_row.transaction_id` es `on delete set null` (`bank-sync-row.schema.ts:35`), así que convertir un movimiento importado del banco deja la fila de bandeja sin apuntar a nada; el snapshot guarda los ids para devolverlos al deshacer (D-B).

**L5** — Slice boundaries on `feat/convert-to-transfer`:
- `4db9086` `feat(transfers): turn a movement into a transfer` — T1-T5: migración `0026`, `converted-movements.ts`, `convert-to-transfer.ts` con sus 15 tests, `undo-transfer-conversion.ts`, rutas, códigos de error, catálogos, `converted` en `list-transfers.ts`. 650 tests de API en verde (635 + 15).
- `255b4fb` `feat(mcp): convert a movement into a transfer from a tool` — T6.
- T7 y T9 van en un commit del lado web, delegado a un writer por el backstop de contexto.
- Checks de las dos primeras slices: `pnpm check-types`, `NODE_OPTIONS=--no-warnings pnpm test` (650 api + 123 vitest + 8 scripts, 0 fallos), `pnpm build`.

**L6** — Red por regla, comprobado antes de cerrar T2: desactivar las guardas deja en rojo las seis pruebas que las cubren (cuotas, recurrente, ya cuelga de una transferencia, tipos, importe, moneda, tarjeta-origen). La del cargo de tarjeta sigue en verde sin su guarda explícita porque `movementSource` lanza el mismo código: la regla queda clavada por el camino real, no por la línea redundante.

**L7** — El primer test que corrió en rojo encontró un bug: el rechazo de tarjeta-origen se aplicaba también cuando la tarjeta era el destino, así que ningún gasto podía convertirse en pago de tarjeta. Corregido en `convert-to-transfer.ts`.

**L8** — Rebase sobre `origin/develop` (`1d1dda9`, merge de #28): limpio, sin conflictos. #28 tocó la fila D6 de `docs/fork.md` y una clave ajena en los catálogos; mis cambios viven en la fila D10 y en las claves de conversión. Hashes rebaseados: `93c33f8` (API), `6221d0b` (MCP), `56d317f` (web).

**L9** — T8a en `705c879`: fila suelta de la bandeja → transferencia, emparejar a mano (el flag `manual` afloja sólo la ventana de un día; la regla quedó partida en `isPairShape` + `isSuggestedPair`), y `bank_sync_row.transfer_id` para poder absorber la pata tardía en T8b. La migración `0027` necesitó `ON DELETE set null` escrito a mano: drizzle-kit no emite la acción de FK en `ALTER TABLE … ADD COLUMN`, y sin ella borrar una transferencia rompería por la FK.

**L10** — Hueco que encontró el writer de T8a y que era un defecto, no una nota: `accept-rows.ts` se niega a aceptar una fila que el usuario ya registró («accepting never doubles a movement»), pero la conversión no, así que convertir una fila marcada `duplicate` dejaba el movimiento en el libro Y sumaba una transferencia. Cerrado en los dos caminos con `bank_sync_row_duplicate`. El veredicto se reusa desde el dry run de `importTransactions` (`alreadyRecorded` en `pending-row.ts`), el mismo que `getInbox` pide por cuenta: una sola definición de «ya registrado», verificada contra `get-inbox.ts:183-192`.

**L11** — Checks sobre el árbol commiteado, después del rebase y con la bandeja dentro: `pnpm check-types` limpio · **663 tests de API** · 129 node:test de web · 46 vitest en 10 archivos · 8 scripts · `pnpm build` OK. react-doctor marca 6 avisos de `js-set-map-lookups` en `inbox-page.tsx`; cuatro de esas llamadas existen tal cual en `1d1dda9`, así que son el patrón previo del archivo y no una regresión: arreglarlas es cambiar `selected` a un `Set` en toda la página, fuera de este cambio.

**L12** — T8b en `9407a7c`: absorber la pata tardía (S3) y deshacer una transferencia que vino de la bandeja (S5).

- **Decisión de fronteras.** El writer se detuvo, como le pedí, porque `feature-boundaries.test.ts` rechaza `transfers/list-transfers.ts -> bank-sync/bank-sync-row.schema`. Aprobé la arista al verificar el precedente: `ALLOWED_BACKWARD_EDGES` ya tenía 17 entradas de esa clase, entre ellas `balances/get-balances.ts -> transfers/transfer.schema` (leer una tabla posterior para enriquecer una vista) y `categories/delete-category.ts -> transactions/transaction.schema` (leer para guardar un borrado). Es el mecanismo documentado funcionando, no una frontera doblada. La escritura de esas filas sigue siendo sólo de bank-sync.
- **Hueco del Delete, también mío.** `bank_sync_row.transfer_id` es `ON DELETE SET NULL`, así que `deleteTransfer` sobre una transferencia de la bandeja dejaba sus filas `accepted` sin transferencia y sin movimiento: la plata desaparecía del libro *y* de la bandeja. En vez de que `transfers/` escriba una tabla ajena, ahora **se niega** (`transfer_from_inbox_use_undo`, 409), igual que `update-transaction.ts` niega un movimiento creado por una transferencia. La página ofrece Deshacer en lugar de Borrar.
- **Incidente con el hook de tamaño.** El commit fue rechazado: `docs/architecture.md` quedó en 20,315 bytes con un límite de 20,000 (venía en 19,029, mis adiciones eran 1,286). No usé `--no-verify` (la regla del repo lo prohíbe): apreté **mi propio** texto en las dos viñetas que agregué y quedó en 19,704. Aviso para quien venga: ese archivo está contra el techo, la próxima adición necesita mover una sección a otro documento.
- **Cuarto sitio completo.** Los cuatro sitios de S1 funcionan: bandeja una fila suelta, bandeja emparejar a mano, tabla convertir, tabla fusionar.

**L13** — Checks sobre el árbol commiteado con la feature completa: `pnpm check-types` limpio · **671 tests de API** · 129 node:test de web · 51 vitest en 11 archivos · 8 scripts · `pnpm build` OK · `feature-boundaries.test.ts` 2/2 con las dos aristas registradas.

react-doctor marca 8 avisos y **ninguno es una regresión mía**: el `await` dentro del bucle está en `1d1dda9:175` (prexistente, `systemCategoryId` por grupo) y los 7 de `js-set-map-lookups` son el patrón `selected.includes(...)` del archivo, del que confirmé cuatro en la base. Arreglarlos es cambiar `selected` a un `Set` en toda la página: cambio aparte, no se mete acá.

**L14** — Decisiones de Dani sobre los pendientes (2026-12-12), en `f25a718`:
- (a) **Deshacer tras editar**: sigue disponible. Ya se comportaba así; sin cambios.
- (b) **Avisar al convertir**: ambos diálogos dicen, sobre los botones, que el movimiento pierde su categoría y su contacto (el importe no cambia). Clave `transactions_convert_warning` en ambos catálogos.
- (c) **Filtrar el picker**: `withoutSource` en `accounts/sources.ts` quita la cuenta donde ya está el dinero, comparando por `sourceKey` (tipo + id). La hoja de bandeja pasa el producto mapeado en lugar de una segunda copia del mismo dato (`mapped` → `productId` en `inbox-conversion.ts`).

**L15** — Verificación visual sigue bloqueada, por una causa nueva: `wrangler dev` ya no aborta con `miniflare-email-store` (lo documentado), ahora falla el bundle del Worker con `Could not resolve "#tanstack-router-entry"` — el alias de tanstack-start que wrangler no conoce. Es infraestructura de dev ajena a la feature. El harness `apps/web/mock/` está gitignored y no existe en este worktree; recrearlo para bandeja/movimientos/transferencias es tarea aparte.
