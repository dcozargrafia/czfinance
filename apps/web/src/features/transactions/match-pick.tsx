import { useState } from 'react';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Badge } from '@dqfinance/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import type { ImportView } from './transactions-api';

type PreviewRow = ImportView['rows'][number];

/** A recurring expense a charge may be, as the import preview and the inbox return it. */
type BillMatch = PreviewRow['bills'][number];
/** A transfer a movement may be a side of, from the same two places. */
type TransferMatch = PreviewRow['transfers'][number];

export type MatchRow = { rowKey: string; bills: BillMatch[]; transfers: TransferMatch[] };

/** What some rows were picked to be: what the summary beside the button counts. */
export type PickedMatches = { bills: BillMatch[]; transfers: TransferMatch[] };

/**
 * What each movement of a statement already is (#171, #242, #244), for the import preview and the inbox:
 * the user's pick, else the suggested one, else none ('': a movement of its own). `scope` works as in
 * `useTitlePick`. A pick the server no longer offers is dropped.
 */
export function useMatchPick(rows: MatchRow[], scope?: unknown) {
  const [state, setState] = useState<{ scope: unknown; overrides: Record<string, string> }>({
    scope,
    overrides: {},
  });
  const overrides = state.scope === scope ? state.overrides : {};
  const picks = new Map(
    rows.map(({ rowKey, bills, transfers }) => {
      const options = [...bills, ...transfers];
      const typed = Object.hasOwn(overrides, rowKey) ? overrides[rowKey] : undefined;
      const valid = typed === '' || options.some((option) => option.key === typed);
      return [rowKey, valid ? typed! : (options.find((option) => option.suggested)?.key ?? '')];
    }),
  );
  const matchOf = (rowKey: string) => picks.get(rowKey) ?? '';
  /** One movement per due date and per side of a transfer: picking one takes it from the row that had it. */
  const setMatch = (rowKey: string, key: string) => {
    const released = key ? [...picks].filter(([other, picked]) => other !== rowKey && picked === key) : [];
    setState({
      scope,
      overrides: { ...overrides, ...Object.fromEntries(released.map(([other]) => [other, ''])), [rowKey]: key },
    });
  };
  const pickedMatches = (rowKeys: string[]): PickedMatches => {
    const chosen = rows.filter(({ rowKey }) => rowKeys.includes(rowKey));
    return {
      bills: chosen.flatMap(({ rowKey, bills }) => bills.filter(({ key }) => key === matchOf(rowKey))),
      transfers: chosen.flatMap(({ rowKey, transfers }) => transfers.filter(({ key }) => key === matchOf(rowKey))),
    };
  };
  /** The field that carries a row's pick to the server, or null when it is a movement of its own. */
  const sentMatch = (rowKey: string): { bill: string } | { transfer: string } | null => {
    const { bills, transfers } = pickedMatches([rowKey]);
    if (bills[0]) return { bill: bills[0].key };
    return transfers[0] ? { transfer: transfers[0].key } : null;
  };
  return { matchOf, setMatch, pickedMatches, sentMatch };
}

export type MatchPick = ReturnType<typeof useMatchPick>;

/** The day is what tells two payments of one bill apart, so a long label wraps instead of losing it. */
const triggerClass = 'h-auto min-h-11 w-full py-2 whitespace-normal *:data-[slot=select-value]:line-clamp-none';

const billLabel = (bill: BillMatch) =>
  bill.dueOn
    ? m.bill_pays({ name: bill.name, day: formatDay(bill.dueOn) })
    : m.bill_recorded({ name: bill.name, day: formatDay(bill.recordedOn ?? '') });

function transferLabel({ kind, other, on, inTransit }: TransferMatch, type: PreviewRow['type']) {
  const text = { other, day: formatDay(on) };
  if (kind === 'payment')
    return type === 'income' ? m.transfer_match_card_paid(text) : m.transfer_match_pays_card(text);
  if (type === 'expense') return m.transfer_match_to(text);
  return inTransit ? m.transfer_match_receives(text) : m.transfer_match_from(text);
}

/**
 * What booking does to the recurring expenses and the transfers, to say before it is pressed. A
 * preselected match may sit on a row out of sight, and joining the wrong movement loses a real one.
 */
export function matchSummary({ bills, transfers }: PickedMatches): string {
  const pays = bills.filter((bill) => bill.dueOn).length;
  const joins = bills.length - pays;
  const payments = transfers.filter(({ kind }) => kind === 'payment').length;
  const recorded = transfers.length - payments;
  return [
    joins > 0 && m.bill_summary_joins({ count: joins }),
    pays > 0 && m.bill_summary_pays({ count: pays }),
    recorded > 0 && m.transfer_summary_recorded({ count: recorded }),
    payments > 0 && m.transfer_summary_payments({ count: payments }),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The same beside a button of the page. */
export function MatchSummary({ matches }: { matches: PickedMatches }) {
  // The live region stays mounted: a screen reader misses the first text of one that appears with it.
  return (
    <p role="status" className="w-full text-sm text-ink empty:absolute">
      {matchSummary(matches)}
    </p>
  );
}

/** What the picked match does with the movement: which amount stays, or that nothing is added. */
function pickedHint({ bills, transfers }: PickedMatches, amount: number, currency: string): string | null {
  const [bill] = bills;
  const [transfer] = transfers;
  if (transfer) return transfer.kind === 'payment' ? m.transfer_match_payment_hint() : m.transfer_match_recorded_hint();
  if (!bill || bill.amount === amount) return null;
  return (bill.dueOn ? m.bill_amount : m.bill_amount_recorded)({ amount: formatMoney(bill.amount, currency) });
}

/** The choice of one movement that may be a recurring expense or a transfer. */
export function MatchField({
  id,
  row,
  type,
  title,
  amount,
  currency,
  picks,
}: {
  id: string;
  row: MatchRow;
  type: PreviewRow['type'];
  title: string;
  amount: number;
  currency: string;
  picks: MatchPick;
}) {
  if (row.bills.length + row.transfers.length === 0) return null;
  const value = picks.matchOf(row.rowKey);
  const onlyBills = row.transfers.length === 0;
  const none = onlyBills ? m.bill_none() : m.match_none();
  const hint = pickedHint(picks.pickedMatches([row.rowKey]), amount, currency);
  return (
    <div className="grid w-full max-w-96 min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
      <Select value={value} onValueChange={(key) => picks.setMatch(row.rowKey, key)}>
        <SelectTrigger
          id={id}
          aria-label={onlyBills ? m.bill_row({ title }) : m.match_row({ title })}
          className={triggerClass}
        >
          <SelectValue placeholder={none} />
        </SelectTrigger>
        <SelectContent>
          {row.bills.map((bill) => (
            <SelectItem key={bill.key} value={bill.key}>
              {billLabel(bill)}
            </SelectItem>
          ))}
          {row.transfers.map((transfer) => (
            <SelectItem key={transfer.key} value={transfer.key}>
              {transferLabel(transfer, type)}
            </SelectItem>
          ))}
          <SelectItem value="">{none}</SelectItem>
        </SelectContent>
      </Select>
      {!value && (
        <span className="flex flex-wrap gap-2">
          {row.bills.length > 0 && <Badge variant="outline">{m.bill_maybe()}</Badge>}
          {row.transfers.length > 0 && <Badge variant="outline">{m.transfer_maybe()}</Badge>}
        </span>
      )}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
