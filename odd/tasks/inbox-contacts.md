# Inbox contacts (#79)

Contacts get the same treatment categories already have in the review inbox (D14) and reach the CSV import preview. Branch `feat/79-inbox-contacts`, worktree `.worktrees/79-inbox-contacts`.

## Specs

- S1: «Al importar o sincronizar movimientos del banco, que sea muy fácil seleccionar el contacto y que la propia aplicación aprenda.»
- S2: Las superficies son la bandeja del banco (`GET /inbox`, `POST /inbox/accept`) y la vista previa de la importación CSV; el CSV no suma columna de contacto, y el formulario normal de nuevo movimiento queda como está.
- S3: La sugerencia aprende como las categorías: `keyOf` (nombre de contraparte normalizado, si no el concepto sin dígitos; prefijo `type|name|` / `type|concept|`), el más usado gana y en empate el más reciente; se calcula en la lectura (no en el cron) y solo sobre movimientos que llevan contacto.
- S4: Cuando no hay contacto que coincida, la fila ofrece «Crear "<nombre>"» con el nombre de la contraparte (description, si no title sin dígitos, recortado a 80) y lo crea con `kind: 'business'`; si ya existe uno con el mismo nombre normalizado (minúsculas, sin acentos, espacios simples), elige ese. El servidor nunca crea contactos solo.
- S5: Selección por fila (marcada «Sugerido» cuando viene del aprendizaje), asignación en bloque a las filas tildadas, excluyendo duplicadas, pares y absorbidas; nada nuevo en `bank_sync_row`.
- S6: `POST /inbox/accept` suma `counterpartyIds` por fila y el import `counterpartyId` por fila; todo contacto ajeno se rechaza como `counterparty_not_found` igual que uno inexistente y antes de registrar nada.
- S7: La divergencia es D22 en `docs/fork.md` y `docs/divergences/reports.md`, con `docs/features.md` y `docs/screens.md` al día.

## Tasks

- T1 (S3, S6): API — `suggest-key.ts` compartido, `suggest-contact.ts`, sugerencia y aceptación en la bandeja, contacto en el import y sus validaciones. Commit `509f01a`.
- T2 (S4, S5): web — selector de contacto por fila, sugerencia, «Sugerido», crear y asignación en bloque en la bandeja. Commit `f085e16`.
- T3 (S2, S4, S5): web — columna de contacto y selector en bloque en la vista previa del CSV. Commit `19c0295`.
- T4 (S7): docs — D22, fork, features, screens. Commit `cffa967`.

## Log

L1 (usuario, literal): «quiero que hagamos con los contactos algo muy parecido a lo que hacemos con las categorías. Al importar o sincronizar movimientos del banco, que sea muy fácil seleccionar el contacto y que la propia aplicación aprenda.»
L2 (coordinadora): OK para implementar en su propio worktree, rama `feat/79-inbox-contacts`, un PR único con `Closes #79`; ownership validado antes de guardar nada; el commit del contrato con `Risk: item 2` va solo; reuso por nombre normalizado en la lógica, no en una constraint; `keyOf`/`normalize`/tally extraídos a un módulo común; D22; sin push, avisar con commits, checks y Risk.
L3 (revisión nativa, lineage review-7e802992be984da5): aprobada tras una corrección (commit `ef806d2`): las elecciones de contacto de la vista previa se atan al extracto, su fuente y su mapa de columnas; «Sin contacto» explícito deja de leerse como no elegido; el selector usa un valor no vacío para «Sin contacto». Hallazgos informativos que quedan como trabajo futuro: el escaneo de historial por grupo de la bandeja (R1-suggestion-history-scan), reusar la misma regla de normalización en un módulo compartido (R2-003), y las carreras de la lista de contactos sin cargar (R3-004).
L4 (coordinadora): sin push; avisar con commits, checks y Risk; ella revisa y abre el PR con `Closes #79`.
