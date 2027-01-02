# Components

The generic components live in `packages/ui` (`@dqfinance/ui`): shadcn/ui primitives restyled with
the tokens. The palette, both themes, the type scale, spacing, radius, the cut and motion come from
`@cozardev/tokens` (its own `DESIGN.md` has the values); how CZFinance uses them, the layout and the
shell stay in [design.md](./design.md).

## See them: the catalogue

`pnpm catalogue` opens a Storybook with every component of `packages/ui`, one page per component with
its variants and states. It needs no account, API or database. The toolbar switches the theme, the
language of the texts and the viewport (390 or 1440 px). Look there before writing markup by hand.

The pages live in `apps/catalogue/src/`, one `<name>.stories.tsx` per file of `packages/ui/src/`. They
show the rules below and do not repeat them. How the workspace is wired:
[architecture.md](./architecture.md#workspaces).

## Where a component lives

A component goes in `packages/ui/src/` when another app could use it as it is: it knows no route, no
feature, no catalog and no brand. Import it by its own entry, `@dqfinance/ui/button`. How the package
is wired: [architecture.md](./architecture.md#workspaces).

These stay in `apps/web/src/shared/ui/`, because each one is CZFinance:

| File | Why it stays |
| --- | --- |
| `app-sidebar.tsx` | The app's destinations (`shared/navigation.ts`), its router links and its logo. The rail it is built on is the package's `Sidebar`. |
| `route-state.tsx` | The not-found and error states: bound to the router, with the app's own sentences. |
| `logo.tsx`, `brand/` | The CZFinance lockup, a trademark ([TRADEMARKS.md](../TRADEMARKS.md)). |
| `focus-layout.tsx` | The signed-out layout: it carries the logo and the app's tagline. |
| `theme-switch.tsx` | The theme cookie and its labels. It also tells the package's `Toaster` which theme is on screen. |
| `plan-row.tsx` | A row of the monthly plan: name and amount, details, and the actions on their own line, which wraps. |
| `next-due-field.tsx` | The next due date in the edit forms of a recurring expense or transfer. |
| `list-more.tsx` | The end of a list that shows in parts ("See more"): `ListMore` for one read page by page, bound to its query, and `SeeMore` for one whose rows are all in the browser already, like the inbox. Both read the catalog. |
| `load-error.tsx` | What failed to load in a section and a small button that asks again only for that: `LoadError` takes every query the section reads. Pages decide the skeleton with `isLoading` (`shared/load-state.ts`), not `isPending`, which is also true while a failed read is retried. Bound to its queries and to the catalog. An error of a form or an action is not one: it stays by its button. |
| `selection-actions.tsx` | What joins a list, its ticked rows and the shell: `SelectionActions` draws the package's `SelectionBar` in the shell's `SelectionSlot`, `SelectionTick` is the checkbox with its way to the actions (`SelectionSkip`, alone for a row that is itself the checkbox's label), `SelectionMore` the sheet for the rest. Bound to the shell and to the catalog. |
| `app-ui-strings.tsx` | Hands the package its words from the app's catalog. |

## Adding a component

1. From `packages/ui`, run `pnpm dlx shadcn@latest add <name>`. It writes to `packages/ui/src/`. When it asks to overwrite a component that is already there, answer no: ours is restyled.
2. Run the checklist below and add its row to the table.
3. Add it to the catalogue, `apps/catalogue/src/<name>.stories.tsx`: a `Specimen` for each variant and for each state it has (hover, focus, disabled, invalid, pending, empty). `force` holds hover and focus without a pointer. What opens over the page (a dialog, a list) gets a story of its own, already open. Texts are real messages of `packages/i18n`. `pnpm test` fails while the file is missing; it cannot tell a missing state, so the review does.
4. A word the component says on its own goes in `UiStrings` (`packages/ui/src/ui-strings.tsx`), in the app's `app-ui-strings.tsx` and in the catalogue's `.storybook/preview.tsx`. Text that changes per use is a prop.

Checklist for every added component:

- No `rounded-*`; `rounded-full` only for dots. The square comes from the tokens' `--radius` (0), which every `--radius-*` reads.
- No `shadow-*`.
- No `ring-*` focus styles and no `outline-none`: focus is the global 1px `signal` outline with a 4px offset (the package's `styles.css`) plus the amount field's bottom line.
- Colors only by token: `ink`, `soft`, `muted-foreground`, `faint`, `canvas`, `raised`, `surface`, `line`, `line-strong`, `signal`, `income`, `destructive`, `warning`. Both themes come from the tokens, except `income` and `expense`, which are the app's own in `apps/web/src/styles.css` (a component of `packages/ui` never uses them), so the same class works in light and dark; a `dark:` variant is a bug, and so is a raw hex.
- The cut (`btn-cut`) reads the tokens' `--cut` scale: a component sets `--cut` on itself, never a number.
- Form labels, metadata and the `■ 0X` section markers are `label-mono`; a section's label is `type-heading` in `ink`; weights stay 400 or 500.
- Lists stay hairline rows (`rowsClass`), not a box per item.
- Every string comes from `packages/i18n`, both catalogs, and reaches `packages/ui` through `UiStrings` or a prop; hyphens, never em or en dashes.

| Component | Notes |
| --- | --- |
| `Button` | `default`: `ink` on `canvas`, hover `signal`, one per view at most (the top bar or the "+" holds it). `outline`: page actions ("Adjust balance", Confirm). `ghost`: icon buttons, Cancel, Skip. `link`: inline text with a drawn underline, for actions inside a section rail; it takes no box size. |
| `Input` | Filled `surface`, square, 44px, 16px text (no iOS zoom). Border appears on hover/focus. |
| `WrappingInput` | An `Input` for a one-line value that must be read whole, like a movement's title in the inbox and the import: it wraps and grows with its text, on load and when the width changes too. The value never holds a line break: a pasted one becomes a space, and Enter leaves the field. For text of several lines, `Textarea`. |
| `AmountField` | The amount a form is about, first and large: mono label, a `type-title` number without spin buttons, the currency or its picker at the right as `children`, an optional `description`. Focus is its bottom line in `signal`. `step` is `0.01`; each form passes its own `name`, `min` and `autoFocus`. A secondary amount stays an `Input`. |
| `Checkbox` | A native checkbox with the system paint removed (`appearance-none`), so the form value, reset, space bar and label stay the browser's. 16px square, `muted-foreground` hairline (`line-strong` is too faint for a control), `ink` with a `canvas` tick when checked, never `signal`. Its touch area is 44px and takes no space, so keep 16px between it and another control. Always inside a `<label>` or with an `aria-label`. No bare `<input type="checkbox">`: the system paints it. |
| `Select`, `Combobox`, `Autocomplete` | The trigger or input looks like `Input`; the list is a `raised` hairline panel under it, as wide as it, with `soft` rows marked as every [open list](#states) when highlighted, a check on the chosen one, and `label-mono` group labels. `Select` (Radix) for short fixed lists; `CodeCombobox` (Base UI) to search long `{ code, label }` lists like countries and currencies; `Autocomplete` for free text with suggestions, like a bank's name. A select's "None" is the item `""` plus the same text as placeholder. No native `<select>` or `<datalist>`: Windows paints their lists with the system theme. |
| `Label`, `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup` | Forms are `FieldGroup` + `Field`: mono label above, control, description or error below. Validation sets `data-invalid` on the field and `aria-invalid` on the control; errors are `role="alert"`. |
| `ToggleGroup` | Square mono chips with a hairline frame; the chosen one is inverted (`bg-ink text-canvas`). Expense/income, periods, filters. A single-select group never empties: the empty value of a second click is dropped. |
| `Badge` | Mono tag with a hairline border: product type, currency, frequency, role. A state is a `Status`, never a tag. |
| `Counter` | How many things wait: a figure in `canvas` on a square `ink` fill, `99+` past 99, never `signal`. Its `label` is required and is what a screen reader hears instead of the figure, so it says what is counted ("3 to review"). It sits in a row or, with `absolute` from its `className`, on an icon's corner. A count is not a state: a state is a `Status`. |
| `Status` | The state of a thing inside a row: its text in `label-mono` and the mark of its `kind`, with no border. `on` (a full `StatusDot`), `pending` (a hollow one), `off` (only the text), `warning` and `error` (an `aria-hidden` icon, with the text in `warning` or `destructive`). Which state takes which kind: [States of the data](#states-of-the-data). |
| `StatusDot` | The mark of a state, round and `--status-size` across, right before the text that names it: full in `ink` for what is in force or happening now, hollow with a 1px `muted-foreground` border (`pending`) for what has not happened yet. What is over is only its text, and a problem is an icon and text, so neither has a dot. Never `signal` or green, and it never moves. It is `aria-hidden`: the text says the state. |
| `Card` | Only for raised surfaces: the auth and consent panels. |
| `Dialog`, `DialogPanel`, `AlertDialog` | Bottom sheet on mobile, centered square panel from `sm`. Overlay `canvas` at 90 %, no blur. `AlertDialog` confirms what runs immediately, like deleting a recurring expense. |
| `Empty` | Empty states, left aligned, hairlines above and below, with an optional action. |
| `Avatar`, `DropdownMenu` | The account: a square avatar with initials (mono), its dropdown names the user and offers Settings and Sign out. |
| `Sidebar` | The desktop rail (from `xl`): shadcn `Sidebar` primitives, square, shadowless and token-only, `canvas` with a hairline on its right edge. Destinations in titled `SidebarGroup` blocks (`role="group"`, the title in `label-mono` `faint`), the last one pushed to the bottom. Mono labels, the current row in `ink` with a 1px `signal` mark at its left edge; collapsed to the 3rem icon rail, each row shows its label in a tooltip. Focus is the global outline, so the rail keeps room for it: 6px between rows, 8px under a block title, and 8px at the sides when collapsed. |
| `Tooltip` | The label of a collapsed rail row, on its right. A square `raised` panel with a `line` hairline and `label-mono` text, no arrow and no shadow. |
| `Skeleton`, `ListSkeleton` | Loading states shaped like what they replace: `Skeleton` is a bare `surface` block, `ListSkeleton` is hairline rows. |
| `Spinner` | Only inside a pending button, next to its text; the button also gets `disabled`. |
| `Separator` | A lone divider line, where a `border-t` used to be. List rows keep `divide-y` through `rowsClass`. |
| `Toaster` (sonner) | Mounted once in the signed-in shell, which passes it the theme on screen. It does not float: while there is a toast it takes a row of its own, as tall as the front one, so it covers no control, and an open dialog covers it. Fire it after closing the dialog. An action a wrong tap can trigger and the app can take back uses `undoToast` (`shared/undo-toast.ts`): the message, an Undo button of 44px, 10 s. Alt+T takes the keyboard to the list. A successful create confirms with `toast.success(...)`; never for reads. |
| `SelectionBar` | The actions for the ticked rows of a list, as a row between the page and the bottom bar: how many, Clear selection, an optional note and error, and the buttons. It stays mounted with `open` off, so its two live regions are heard. A page uses it through `SelectionActions` with `useRowSelection`, rendered after the list. Where picking rows is a mode (`mode`, on `/transactions`), the bar stays while it lasts, says what to do with nothing ticked, its actions off, and its one button is Cancel; `closed` tells a screen reader that it ended. The bar keeps the actions used most (at 390px, three short buttons); the rest go in `SelectionMore`, where `ExplainedAction` says in text why one is off, never in a `title`. |
| `PageHeader`, `Sections`, `Section`, `Eyebrow` | `packages/ui/src/page.tsx`: the page h1, the rail sections and the `■ 0X` marker (the section LED). A page wraps its sections in `<Sections>`; each `<Section>` takes the next number (`01`, `02`, …) in render order, so pages never write an index and a section that renders only sometimes leaves no gap. A section heading is two lines: the LED and `0X` index above the label in `type-heading`. |
| `FocusLayout` | `shared/ui/focus-layout.tsx`, in the app: the signed-out layout (two-tone statement + panel). |
| `TransactionRow` | `features/transactions`: title in `ink`, mono metadata (`date / source / category`), the signed amount on the right. Every movement list uses it. The whole row is one control: a button that opens the movement, or, with a `mode` that is on, the label of its checkbox. |
| `Chart` | `packages/ui/src/chart.tsx` wraps Recharts (the only chart dependency). Lines for a balance over time, bars for amounts that belong to a month, nothing else. Lines: assets solid in `ink`, liabilities dashed in `muted-foreground`, so the dash tells them apart without relying on tone. A mono legend beside the title, a `line` grid, mono ticks with compact amounts on the Y axis (`150 mil`), whose width is `auto` because the labels change with the language and the amount, a `line-strong` cursor, no area fills, no lilac. Every series spreads `useChartMotion()`: the line draws in with the tokens' reveal timing and none under reduced motion ([design.md](./design.md#motion)). Bars (`/spending`): solid `ink`, the month that has not ended hatched with an outline, the average a dashed `signal` line across them and the budget of a category a solid one, named in the legend and never on the line, and the amounts over the bars instead of a Y axis (past seven bars, only the unfinished month keeps its own); for the total, a line of text above says the average and why a bar is hatched; for a category, its figures under the chart do. The tooltip is a square hairline panel with the month, then each series label beside its `formatMoney` value; the region carries an `aria-label` and the same points sit in an `sr-only` table beside it. |
| `Table` | Data with more than two columns, like the statement import preview: mono headers, hairline rows, no box, no zebra. |
| `Textarea` | Pasted statement rows: filled `surface`, mono, grows with what it holds. A movement's description uses it too, in sans. |
| `CardFace` | `features/accounts/card-face.tsx`: the 1.586 square-cornered face on a product's card page, with its color, brand (`label-mono`) and masked last 4. |

## States

Hover changes tone or moves a row title 4px right, never size. Focus is a 1px `signal`
outline with a 4px offset (global); the amount field shows focus on its bottom line. Disabled is
`opacity-50`.

The active row of an open list or menu (`Select`, `Combobox`, `Autocomplete`, `DropdownMenu` and its
submenu, checkbox and radio rows) turns `surface` and `ink` and gets a 1px `signal` outline inside its
edge (`-outline-offset-1`), from the keyboard and the pointer alike. The background alone is not enough:
`surface` on `raised` is 1.15:1 in light and 1.06:1 in dark. The outline goes inside because the panel
clips whatever leaves the row. A destructive row keeps its `destructive` text.

## States of the data

The same state looks the same on every screen. Each one is a `Status`, with the kind its row gives it:

| Kind | States |
| --- | --- |
| `on` | A connected bank, a synced account, an active invite, a transfer in transit |
| `pending` | A bank the app waits for, an account before its first sync, a payment to make, an expected income |
| `off` | An invite used up, expired or revoked; a blocked user, because an administrator did it on purpose; an inactive recurring item |
| `warning` | An expired bank connection, a late income, a card payment whose statement is missing |
| `error` | A bank connection that did not finish |

A bank account nobody linked says so in text only: nothing is waiting. A warning on its own, outside a
row, is an icon and text with a `warning` border on `card` and square corners, like the invite whose
email could not be sent: the cut is for what is pressed.
