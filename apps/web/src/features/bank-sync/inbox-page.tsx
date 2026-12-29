import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useBillPick } from '#/features/transactions/bill-pick';
import { useTitlePick } from '#/features/transactions/title-pick';
import { useRowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { SelectionTick } from '#/shared/ui/selection-actions';
import { Button } from '@dqfinance/ui/button';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import type { ConvertibleRow } from './inbox-conversion';
import { InboxEmpty } from './inbox-empty';
import {
  useAcceptIntoTransfer,
  useAcceptPair,
  useAcceptRows,
  useDismissRows,
  useInbox,
  type AcceptResult,
  type InboxGroup,
  type InboxPair,
  type SkipReason,
} from './inbox-api';
import { categorizableRows, InboxMovement, titleCandidate, titleOf, useInboxCategories } from './inbox-categories';
import { InboxSelection } from './inbox-selection';

/** The reason a row the user sent was left alone, in the reader's language. */
const reasonLabel: Record<SkipReason, () => string> = {
  not_pending: m.inbox_skip_not_pending,
  unmapped: m.inbox_skip_unmapped,
  currency_mismatch: m.inbox_skip_currency_mismatch,
  duplicate: m.inbox_skip_duplicate,
};

/** "Openbank •••• 1332": the account a group belongs to, the way every account is named. */
const accountOf = (group: InboxGroup) => (group.ibanLast4 ? `${group.bank} •••• ${group.ibanLast4}` : group.bank);

/** The suggestion: one transfer, one card, and the way to refuse it. */
function TransferCard({
  label,
  onAccept,
  onSplit,
  busy,
}: {
  label: string;
  onAccept: () => void;
  onSplit: () => void;
  busy: boolean;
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
  );
}

/** The pair card's label, two accounts and the money between them: "Openbank → CaixaBank, 200.00 EUR". */
const transferLabel = (from: string, to: string, amountCents: number, currency: string) =>
  m.inbox_pair_label({ from, to, amount: formatMoney(amountCents / 100, currency) });

/** A waiting leg whose other half is booked already: the transfer it completes, as the pair card shows one. */
type AbsorbedRow = {
  rowId: string;
  transferId: string;
  from: string;
  to: string;
  amountCents: number;
  currency: string;
};

/** #S12: what the banks sent, per account, waiting for the user to accept, dismiss or pair it. */
export function InboxPage() {
  const inbox = useInbox();
  const categories = useInboxCategories();
  const titles = useTitlePick();
  const bills = useBillPick(
    inbox.data?.groups.flatMap((group) => group.rows.map((row) => ({ rowKey: row.id, bills: row.bills }))) ?? [],
  );
  const accept = useAcceptRows();
  const dismiss = useDismissRows();
  const acceptPair = useAcceptPair();
  const acceptInto = useAcceptIntoTransfer();
  const selection = useRowSelection();
  const selected = selection.ids;
  const pageRef = useRef<HTMLElement>(null);
  const [split, setSplit] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<AcceptResult['skipped']>([]);

  if (isLoading(inbox)) {
    return (
      <div className="grid gap-10 py-10" aria-busy="true">
        <ListSkeleton rows={6} />
      </div>
    );
  }
  if (inbox.data === undefined) return <LoadError queries={[inbox]} className="py-10" />;

  const { pending, groups: allGroups, pairs: allPairs } = inbox.data;
  const pairs = allPairs.filter((pair) => !split.includes(pair.expenseRowId));
  const paired = new Set(pairs.flatMap((pair) => [pair.expenseRowId, pair.incomeRowId]));
  // A row whose other leg was booked in an earlier sync completes that transfer (S3): the account it
  // came from names the side the bank did not send, the way the pair card names both.
  const absorbed: AbsorbedRow[] = allGroups.flatMap((group) =>
    group.rows.flatMap((row) => {
      // Splitting the card says this row is not that leg, so it goes back to its account.
      if (!row.absorbedInto || split.includes(row.id)) return [];
      const other = row.absorbedInto;
      const leaving = row.type === 'expense';
      return [
        {
          rowId: row.id,
          transferId: other.transferId,
          from: leaving ? group.bank : other.bank,
          to: leaving ? other.bank : group.bank,
          amountCents: row.amountCents,
          currency: row.currency,
        },
      ];
    }),
  );
  const absorbedIds = new Set(absorbed.map((row) => row.rowId));
  // A paired or absorbed row is offered as its card until the user splits it; then it goes back to its account.
  const groups = allGroups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => !paired.has(row.id) && !absorbedIds.has(row.id)),
    }))
    .filter((group) => group.rows.length > 0);
  const rows = new Map(allGroups.flatMap((group) => group.rows.map((row) => [row.id, row] as const)));
  const titleById = (id: string) => {
    const row = rows.get(id);
    return row ? titleOf(row) : id;
  };
  // The ticked rows with the account each came from: what the conversion rules read (S1a, S1b).
  const picked: ConvertibleRow[] = allGroups.flatMap((group) =>
    group.rows
      .filter((row) => selected.includes(row.id))
      // The inbox keeps a recorded movement out of "select all", so it is never converted either.
      .map((row) => ({ ...row, linkId: group.linkId, productId: group.productId, duplicate: row.duplicate })),
  );
  // A row that is a bill takes the bill's category, so the bulk picker and the accept leave it out.
  const categoryPicked = categorizableRows(picked, rows).filter((row) => !bills.billOf(row.id));

  function onAccept() {
    setSkipped([]);
    const categoryIds = categories.categoryIdsFor(categoryPicked);
    // Only a title that is not the bank's text is sent: the rest keep what the bank said.
    const chosenTitles = Object.fromEntries(
      categoryPicked.flatMap((row) => {
        const title = titles.chosenTitle(row.id, titleCandidate(row));
        return title ? [[row.id, title]] : [];
      }),
    );
    const chosenBills = Object.fromEntries(
      picked.flatMap((row) => {
        const bill = bills.billOf(row.id);
        return bill ? [[row.id, bill]] : [];
      }),
    );
    accept.mutate(
      {
        rowIds: selected,
        ...(Object.keys(chosenBills).length > 0 ? { bills: chosenBills } : {}),
        ...(Object.keys(chosenTitles).length > 0 ? { titles: chosenTitles } : {}),
        ...(categoryIds ? { categoryIds } : {}),
      },
      {
        onSuccess: (result) => {
          setSkipped(result.skipped);
          selection.finish();
          if (result.accepted) toast.success(m.toast_inbox_accepted({ count: result.accepted }));
        },
      },
    );
  }

  function onDismiss() {
    dismiss.mutate(
      { rowIds: selected },
      {
        onSuccess: ({ dismissed }) => {
          setSkipped([]);
          selection.finish();
          if (dismissed) toast.success(m.toast_inbox_dismissed({ count: dismissed }));
        },
      },
    );
  }

  function onAcceptPair(pair: InboxPair) {
    acceptPair.mutate(
      { expenseRowId: pair.expenseRowId, incomeRowId: pair.incomeRowId },
      { onSuccess: () => toast.success(m.toast_inbox_pair()) },
    );
  }

  /** Carries the waiting leg into the transfer that already holds its other half (S3). */
  function onAbsorb(entry: AbsorbedRow) {
    acceptInto.mutate(
      { rowId: entry.rowId, transferId: entry.transferId },
      { onSuccess: () => toast.success(m.toast_inbox_pair()) },
    );
  }

  return (
    <>
      <PageHeader title={m.inbox_title()}>
        <p className="text-sm text-muted-foreground">{m.inbox_hint()}</p>
        {pending > 0 && <p className="label-mono text-ink tabular-nums">{m.inbox_count({ count: pending })}</p>}
      </PageHeader>

      <LoadError queries={[inbox]} />

      <section ref={pageRef} tabIndex={-1} aria-label={m.inbox_title()}>
        {pending === 0 ? (
          <InboxEmpty />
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
              <Section label={m.inbox_movements()}>
                <div className="grid gap-8">
                  <p className="text-sm text-muted-foreground">{m.inbox_tick_hint()}</p>
                  {groups.map((group) => {
                    const selectable = group.rows.filter((row) => !row.duplicate);
                    const allSelected = selectable.length > 0 && selectable.every((row) => selected.includes(row.id));
                    return (
                      <section key={group.linkId} className="grid gap-2">
                        <div className="flex items-center justify-between gap-4">
                          <h3 className="label-mono text-muted-foreground">{accountOf(group)}</h3>
                          {/* The duplicates stay out, so accepting never doubles a movement. */}
                          <SelectionTick
                            tickKey={group.linkId}
                            selection={selection}
                            checked={allSelected}
                            onChange={() =>
                              selection.toggleAll(
                                group.linkId,
                                selectable.map((row) => row.id),
                              )
                            }
                            aria-label={m.inbox_select_all({ account: accountOf(group) })}
                          />
                        </div>
                        <ul className={rowsClass}>
                          {group.rows.map((row) => (
                            <InboxMovement
                              key={row.id}
                              row={row}
                              selection={selection}
                              categories={categories}
                              titles={titles}
                              bills={bills}
                            />
                          ))}
                        </ul>
                        {!group.productId && (
                          <p className="max-w-prose text-sm text-muted-foreground">{m.inbox_unmapped_note()}</p>
                        )}
                      </section>
                    );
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
      </section>
      <InboxSelection
        selection={selection}
        picked={picked}
        rows={rows}
        categoryPicked={categoryPicked}
        categories={categories}
        bills={bills.pickedBills(selected)}
        listRef={pageRef}
        accept={{ run: onAccept, isPending: accept.isPending, error: accept.error }}
        dismiss={{ run: onDismiss, isPending: dismiss.isPending, error: dismiss.error }}
        acceptPair={acceptPair}
      />
    </>
  );
}
