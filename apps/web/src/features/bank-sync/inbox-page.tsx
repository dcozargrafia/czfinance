import { useState } from 'react'
import { toast } from 'sonner'
import { SourceSelect } from '#/features/accounts/source-select'
import { cashAndProducts, findSource, transferDestinations, useSources, withoutSource, type SourceRef } from '#/features/accounts/sources'
import { formatDay } from '#/shared/dates'
import { m } from '#/shared/i18n'
import { formatMoney, formatSignedAmount } from '#/shared/money'
import { Badge } from '#/shared/ui/badge'
import { Button } from '#/shared/ui/button'
import { DialogPanel } from '#/shared/ui/dialog-panel'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/shared/ui/empty'
import { FieldError, FieldGroup } from '#/shared/ui/field'
import { ListSkeleton } from '#/shared/ui/list-skeleton'
import { PageHeader, Section, Sections, rowsClass } from '#/shared/ui/page'
import { Spinner } from '#/shared/ui/spinner'
import {
  convertProblem,
  pairProblem,
  type ConvertProblem,
  type ConvertibleRow,
  type PairProblem,
} from './inbox-conversion'
import {
  useAcceptIntoTransfer,
  useAcceptPair,
  useAcceptRows,
  useAcceptTransfer,
  useDismissRows,
  useInbox,
  type AcceptResult,
  type InboxGroup,
  type InboxPair,
  type InboxRow,
  type SkipReason,
} from './inbox-api'

/** The reason a row the user sent was left alone, in the reader's language. */
const reasonLabel: Record<SkipReason, () => string> = {
  not_pending: m.inbox_skip_not_pending,
  unmapped: m.inbox_skip_unmapped,
  currency_mismatch: m.inbox_skip_currency_mismatch,
  duplicate: m.inbox_skip_duplicate,
}

const titleOf = (row: InboxRow) =>
  row.title || row.description || (row.type === 'income' ? m.label_income() : m.label_expense())

/** "Openbank •••• 1332": the account a group belongs to, the way every account is named. */
const accountOf = (group: InboxGroup) => (group.ibanLast4 ? `${group.bank} •••• ${group.ibanLast4}` : group.bank)

/** One staged movement: a tick, what the bank said, and the amount. */
function Movement({ row, checked, onToggle }: { row: InboxRow; checked: boolean; onToggle: () => void }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4">
      <input
        type="checkbox"
        className="size-4 accent-signal"
        checked={checked}
        onChange={onToggle}
        aria-label={m.inbox_select_row({ title: titleOf(row) })}
      />
      <div className="grid min-w-0 gap-1">
        <p className="text-ink">{titleOf(row)}</p>
        <p className="label-mono flex flex-wrap items-center gap-2 text-muted-foreground">
          <time dateTime={row.bookedOn}>{formatDay(row.bookedOn)}</time>
          {row.duplicate && <Badge variant="outline">{m.import_duplicate()}</Badge>}
          {row.possibleDuplicate && <Badge variant="outline">{m.import_possible_duplicate()}</Badge>}
        </p>
      </div>
      <p className={row.type === 'income' ? 'text-right font-medium text-income tabular-nums' : 'text-right font-medium tabular-nums'}>
        <span className="sr-only">{row.type === 'income' ? m.label_income() : m.label_expense()}: </span>
        {formatSignedAmount(row.type, row.amountCents / 100, row.currency)}
      </p>
    </li>
  )
}

/** The suggestion: one transfer, one card, and the way to refuse it. */
function TransferCard({
  label,
  onAccept,
  onSplit,
  busy,
}: {
  label: string
  onAccept: () => void
  onSplit: () => void
  busy: boolean
}) {
  return (
    <li className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <p className="text-ink">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onSplit}>
          {m.inbox_pair_split()}
        </Button>
        <Button disabled={busy} onClick={onAccept}>
          {busy && <Spinner data-icon="inline-start" />}
          {m.inbox_pair_accept()}
        </Button>
      </div>
    </li>
  )
}

/** The pair card's label, two accounts and the money between them: "Openbank → CaixaBank, 200.00 EUR". */
const transferLabel = (from: string, to: string, amountCents: number, currency: string) =>
  m.inbox_pair_label({ from, to, amount: formatMoney(amountCents / 100, currency) })

/** A waiting leg whose other half is booked already: the transfer it completes, as the pair card shows one. */
type AbsorbedRow = {
  rowId: string
  transferId: string
  from: string
  to: string
  amountCents: number
  currency: string
}

/** Why "Convert to a transfer" is still off: the rule the ticked rows miss. */
const convertProblems: Record<ConvertProblem, () => string> = {
  count: m.inbox_convert_pick_one,
  unmapped: m.inbox_convert_unmapped,
  duplicate: m.inbox_convert_duplicate,
}

/** Why "Pair into one transfer" is still off: the rule the two ticked rows miss (S1b). */
const pairProblems: Record<PairProblem, () => string> = {
  count: m.transactions_merge_pick_two,
  types: m.transactions_merge_types,
  amount: m.transactions_merge_amount,
  currency: m.transactions_merge_currency,
  same_account: m.inbox_pair_same_account,
  unmapped: m.inbox_convert_unmapped,
  duplicate: m.inbox_convert_duplicate,
}

/** One waiting row becomes a transfer: the sheet asks for the side the bank did not send (S1a). */
function ConvertRowDialog({
  row,
  ownProductId,
  trigger,
  onConverted,
}: {
  row: InboxRow
  /** The product the row's account is mapped to: the picker never offers it as the other side. */
  ownProductId: string | null
  trigger: React.ReactNode
  onConverted: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <DialogPanel open={open} onOpenChange={setOpen} trigger={trigger} title={m.inbox_convert()}>
      {(close) => <ConvertRowForm row={row} ownProductId={ownProductId} close={close} onConverted={onConverted} />}
    </DialogPanel>
  )
}

function ConvertRowForm({
  row,
  ownProductId,
  close,
  onConverted,
}: {
  row: InboxRow
  ownProductId: string | null
  close: () => void
  onConverted: () => void
}) {
  const { sources } = useSources()
  const accept = useAcceptTransfer()
  const [otherKey, setOtherKey] = useState('')
  // An expense left this account, so the picker asks where the money arrived; an income arrived at
  // it, so it asks where the money came from. Only the first offers credit cards: a card is debt
  // taken on, never an origin, and the API refuses one on the other side.
  const leaving = row.type === 'expense'
  const other = findSource(sources, otherKey)
  // The row already sits on its account's product, so the other side can never be that one.
  const own: SourceRef | null = ownProductId ? { type: 'product', id: ownProductId } : null
  const options = withoutSource(leaving ? transferDestinations(sources) : cashAndProducts(sources), own)

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!other) return
    accept.mutate(
      { rowId: row.id, otherSide: other.ref },
      {
        onSuccess: () => {
          close()
          onConverted()
          toast.success(m.toast_transfer_converted())
        },
      },
    )
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <SourceSelect
          id="inbox-convert-other-side"
          label={leaving ? m.transactions_convert_to() : m.transactions_convert_from()}
          options={options}
          value={otherKey}
          onChange={setOtherKey}
        />
        <FieldError>{accept.error?.message}</FieldError>
        <p className="text-sm text-muted-foreground">{m.transactions_convert_warning()}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={accept.isPending || !other}>
            {accept.isPending && <Spinner data-icon="inline-start" />}
            {m.inbox_convert()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}

/** #S12: what the banks sent, per account, waiting for the user to accept, dismiss or pair it. */
export function InboxPage() {
  const inbox = useInbox()
  const accept = useAcceptRows()
  const dismiss = useDismissRows()
  const acceptPair = useAcceptPair()
  const acceptInto = useAcceptIntoTransfer()
  const [selected, setSelected] = useState<string[]>([])
  const [split, setSplit] = useState<string[]>([])
  const [skipped, setSkipped] = useState<AcceptResult['skipped']>([])

  if (inbox.isPending) {
    return (
      <div className="grid gap-10 py-10" aria-busy="true">
        <ListSkeleton rows={6} />
      </div>
    )
  }
  if (inbox.error) {
    return (
      <p role="alert" className="py-10 text-sm text-destructive">
        {inbox.error.message}
      </p>
    )
  }

  const { pending, groups: allGroups, pairs: allPairs } = inbox.data
  const pairs = allPairs.filter((pair) => !split.includes(pair.expenseRowId))
  const paired = new Set(pairs.flatMap((pair) => [pair.expenseRowId, pair.incomeRowId]))
  // A row whose other leg was booked in an earlier sync completes that transfer (S3): the account it
  // came from names the side the bank did not send, the way the pair card names both.
  const absorbed: AbsorbedRow[] = allGroups.flatMap((group) =>
    group.rows.flatMap((row) => {
      // Splitting the card says this row is not that leg, so it goes back to its account.
      if (!row.absorbedInto || split.includes(row.id)) return []
      const other = row.absorbedInto
      const leaving = row.type === 'expense'
      return [
        {
          rowId: row.id,
          transferId: other.transferId,
          from: leaving ? group.bank : other.bank,
          to: leaving ? other.bank : group.bank,
          amountCents: row.amountCents,
          currency: row.currency,
        },
      ]
    }),
  )
  const absorbedIds = new Set(absorbed.map((row) => row.rowId))
  // A paired or absorbed row is offered as its card until the user splits it; then it goes back to its account.
  const groups = allGroups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => !paired.has(row.id) && !absorbedIds.has(row.id)),
    }))
    .filter((group) => group.rows.length > 0)
  const rows = new Map(allGroups.flatMap((group) => group.rows.map((row) => [row.id, row] as const)))
  const titleById = (id: string) => {
    const row = rows.get(id)
    return row ? titleOf(row) : id
  }
  // The ticked rows with the account each came from: what the conversion rules read (S1a, S1b).
  const picked: ConvertibleRow[] = allGroups.flatMap((group) =>
    group.rows
      .filter((row) => selected.includes(row.id))
      // The inbox keeps a recorded movement out of "select all", so it is never converted either.
      .map((row) => ({ ...row, linkId: group.linkId, productId: group.productId, duplicate: row.duplicate })),
  )
  const convertIssue = convertProblem(picked)
  const pairIssue = pairProblem(picked)

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]))
  /** Select all of one account: the duplicates stay out, so accepting never doubles a movement. */
  const toggleGroup = (group: InboxGroup) => {
    const ids = group.rows.filter((row) => !row.duplicate).map((row) => row.id)
    const all = ids.length > 0 && ids.every((id) => selected.includes(id))
    setSelected((current) => (all ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]))
  }

  function onAccept() {
    setSkipped([])
    accept.mutate(
      { rowIds: selected },
      {
        onSuccess: (result) => {
          setSkipped(result.skipped)
          setSelected([])
          if (result.accepted) toast.success(m.toast_inbox_accepted({ count: result.accepted }))
        },
      },
    )
  }

  function onDismiss() {
    dismiss.mutate(
      { rowIds: selected },
      {
        onSuccess: ({ dismissed }) => {
          setSkipped([])
          setSelected([])
          if (dismissed) toast.success(m.toast_inbox_dismissed({ count: dismissed }))
        },
      },
    )
  }

  function onAcceptPair(pair: InboxPair) {
    acceptPair.mutate(
      { expenseRowId: pair.expenseRowId, incomeRowId: pair.incomeRowId },
      { onSuccess: () => toast.success(m.toast_inbox_pair()) },
    )
  }

  /** Carries the waiting leg into the transfer that already holds its other half (S3). */
  function onAbsorb(entry: AbsorbedRow) {
    acceptInto.mutate(
      { rowId: entry.rowId, transferId: entry.transferId },
      { onSuccess: () => toast.success(m.toast_inbox_pair()) },
    )
  }

  /** Two rows the suggestion missed become one transfer between their two accounts (S1b). */
  function onPair() {
    const [first, second] = picked
    if (!first || !second) return
    acceptPair.mutate(
      {
        expenseRowId: first.type === 'expense' ? first.id : second.id,
        incomeRowId: first.type === 'expense' ? second.id : first.id,
        manual: true,
      },
      {
        onSuccess: () => {
          setSelected([])
          toast.success(m.toast_inbox_pair())
        },
      },
    )
  }

  return (
    <>
      <PageHeader title={m.inbox_title()}>
        <p className="text-sm text-muted-foreground">{m.inbox_hint()}</p>
        {pending > 0 && <p className="label-mono text-ink tabular-nums">{m.inbox_count({ count: pending })}</p>}
      </PageHeader>

      {pending === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.inbox_empty()}</EmptyTitle>
            <EmptyDescription>{m.inbox_empty_hint()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Sections>
          {pairs.length > 0 && (
            <Section label={m.inbox_pairs()}>
              <p className="max-w-prose text-sm text-muted-foreground">{m.inbox_pair_hint()}</p>
              <ul className={rowsClass}>
                {pairs.map((pair) => (
                  <TransferCard
                    key={pair.expenseRowId}
                    label={transferLabel(pair.from.bank, pair.to.bank, pair.amountCents, pair.currency)}
                    busy={acceptPair.isPending}
                    onAccept={() => onAcceptPair(pair)}
                    onSplit={() => setSplit((current) => [...current, pair.expenseRowId])}
                  />
                ))}
              </ul>
            </Section>
          )}

          {absorbed.length > 0 && (
            <Section label={m.inbox_absorbed()}>
              <p className="max-w-prose text-sm text-muted-foreground">{m.inbox_absorbed_hint()}</p>
              <ul className={rowsClass}>
                {absorbed.map((entry) => (
                  <TransferCard
                    key={entry.rowId}
                    label={transferLabel(entry.from, entry.to, entry.amountCents, entry.currency)}
                    busy={acceptInto.isPending}
                    onAccept={() => onAbsorb(entry)}
                    onSplit={() => setSplit((current) => [...current, entry.rowId])}
                  />
                ))}
              </ul>
            </Section>
          )}

          {groups.length > 0 && (
            <Section
              label={m.inbox_movements()}
              action={
                // One row at every width: two buttons that wrap inside this box stack into a column
                // above the heading. Tighter padding below lg keeps both inside a 390px phone and
                // the 44px height keeps them a thumb target.
                <div className="flex gap-2">
                  <Button className="max-lg:px-3" variant="outline" disabled={!selected.length || dismiss.isPending} onClick={onDismiss}>
                    {m.inbox_dismiss({ count: selected.length })}
                  </Button>
                  <Button className="max-lg:px-3" disabled={!selected.length || accept.isPending} onClick={onAccept}>
                    {accept.isPending && <Spinner data-icon="inline-start" />}
                    {m.inbox_accept({ count: selected.length })}
                  </Button>
                </div>
              }
            >
              <div className="grid gap-8">
                {picked.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3">
                    {convertIssue === null ? (
                      <ConvertRowDialog
                        row={rows.get(picked[0]!.id)!}
                        ownProductId={picked[0]!.productId}
                        trigger={<Button variant="outline">{m.inbox_convert()}</Button>}
                        onConverted={() => setSelected([])}
                      />
                    ) : (
                      <Button
                        variant="outline"
                        disabled
                        title={convertIssue ? convertProblems[convertIssue]() : undefined}
                      >
                        {m.inbox_convert()}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      disabled={pairIssue !== null || acceptPair.isPending}
                      title={pairIssue ? pairProblems[pairIssue]() : undefined}
                      onClick={onPair}
                    >
                      {m.inbox_pair_manual()}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
                      {m.action_clear()}
                    </Button>
                  </div>
                )}
                {groups.map((group) => {
                  const selectable = group.rows.filter((row) => !row.duplicate)
                  const allSelected = selectable.length > 0 && selectable.every((row) => selected.includes(row.id))
                  return (
                    <section key={group.linkId} className="grid gap-2">
                      <div className="flex items-center justify-between gap-4">
                        <h3 className="label-mono text-muted-foreground">{accountOf(group)}</h3>
                        <input
                          type="checkbox"
                          className="size-4 accent-signal"
                          checked={allSelected}
                          onChange={() => toggleGroup(group)}
                          aria-label={m.inbox_select_all({ account: accountOf(group) })}
                        />
                      </div>
                      <ul className={rowsClass}>
                        {group.rows.map((row) => (
                          <Movement
                            key={row.id}
                            row={row}
                            checked={selected.includes(row.id)}
                            onToggle={() => toggle(row.id)}
                          />
                        ))}
                      </ul>
                      {!group.productId && (
                        <p className="max-w-prose text-sm text-muted-foreground">{m.inbox_unmapped_note()}</p>
                      )}
                    </section>
                  )
                })}
              </div>

              {skipped.length > 0 && (
                <div role="status" className="pt-6 text-sm text-muted-foreground">
                  <p>{m.inbox_skipped()}</p>
                  <ul>
                    {skipped.map((row) => (
                      <li key={row.id}>
                        {titleById(row.id)} / {reasonLabel[row.reason]()}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="max-w-prose pt-6 text-sm text-muted-foreground">{m.inbox_duplicate_note()}</p>
            </Section>
          )}
        </Sections>
      )}
    </>
  )
}
