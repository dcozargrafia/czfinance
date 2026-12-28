import { useState } from 'react';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Badge } from '@dqfinance/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import type { ImportView } from './transactions-api';

/** A recurring expense a charge may be, as the import preview and the inbox return it. */
export type BillMatch = ImportView['rows'][number]['bills'][number];

export type BillRow = { rowKey: string; bills: BillMatch[] };

/**
 * Which recurring expense each charge is (#171), for the import preview and the inbox: the user's
 * pick, else the suggested one, else none ('': an expense of its own). `scope` works as in
 * `useTitlePick`. A pick the server no longer offers is dropped.
 */
export function useBillPick(rows: BillRow[], scope?: unknown) {
  const [state, setState] = useState<{ scope: unknown; overrides: Record<string, string> }>({
    scope,
    overrides: {},
  });
  const overrides = state.scope === scope ? state.overrides : {};
  const picks = new Map(
    rows.map(({ rowKey, bills }) => {
      const typed = Object.hasOwn(overrides, rowKey) ? overrides[rowKey] : undefined;
      const valid = typed === '' || bills.some((bill) => bill.key === typed);
      return [rowKey, valid ? typed! : (bills.find((bill) => bill.suggested)?.key ?? '')];
    }),
  );
  const billOf = (rowKey: string) => picks.get(rowKey) ?? '';
  /** One payment per due date: picking a bill takes it from the charge that had it. */
  const setBill = (rowKey: string, key: string) => {
    const released = key ? [...picks].filter(([other, picked]) => other !== rowKey && picked === key) : [];
    setState({
      scope,
      overrides: { ...overrides, ...Object.fromEntries(released.map(([other]) => [other, ''])), [rowKey]: key },
    });
  };
  /** The bills the rows about to be booked are: what the summary beside the button counts. */
  const pickedBills = (rowKeys: string[]) =>
    rows.flatMap(({ rowKey, bills }) =>
      rowKeys.includes(rowKey) ? bills.filter((bill) => bill.key === billOf(rowKey)) : [],
    );
  return { billOf, setBill, pickedBills };
}

export type BillPick = ReturnType<typeof useBillPick>;

/** The day is what tells two payments of one bill apart, so a long label wraps instead of losing it. */
const triggerClass = 'h-auto min-h-11 w-full py-2 whitespace-normal *:data-[slot=select-value]:line-clamp-none';

const labelOf = (bill: BillMatch) =>
  bill.dueOn
    ? m.bill_pays({ name: bill.name, day: formatDay(bill.dueOn) })
    : m.bill_recorded({ name: bill.name, day: formatDay(bill.recordedOn ?? '') });

/**
 * What booking does to the recurring expenses, to say before it is pressed. A preselected bill may
 * sit on a row out of sight, and joining the wrong charge loses a real expense.
 */
export function billSummary(bills: BillMatch[]): string {
  const pays = bills.filter((bill) => bill.dueOn).length;
  const joins = bills.length - pays;
  return [joins > 0 && m.bill_summary_joins({ count: joins }), pays > 0 && m.bill_summary_pays({ count: pays })]
    .filter(Boolean)
    .join(' ');
}

/** The same beside a button of the page. */
export function BillSummary({ bills }: { bills: BillMatch[] }) {
  // The live region stays mounted: a screen reader misses the first text of one that appears with it.
  return (
    <p role="status" className="w-full text-sm text-ink empty:absolute">
      {billSummary(bills)}
    </p>
  );
}

/** The choice of one charge that may be a recurring expense; the amount shows when it is another. */
export function BillField({
  id,
  row,
  title,
  amount,
  currency,
  picks,
}: {
  id: string;
  row: BillRow;
  title: string;
  amount: number;
  currency: string;
  picks: BillPick;
}) {
  const value = picks.billOf(row.rowKey);
  const picked = row.bills.find((bill) => bill.key === value);
  return (
    <div className="grid w-full max-w-96 min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
      <Select value={value} onValueChange={(key) => picks.setBill(row.rowKey, key)}>
        <SelectTrigger id={id} aria-label={m.bill_row({ title })} className={triggerClass}>
          <SelectValue placeholder={m.bill_none()} />
        </SelectTrigger>
        <SelectContent>
          {row.bills.map((bill) => (
            <SelectItem key={bill.key} value={bill.key}>
              {labelOf(bill)}
            </SelectItem>
          ))}
          <SelectItem value="">{m.bill_none()}</SelectItem>
        </SelectContent>
      </Select>
      {!picked && (
        <span>
          <Badge variant="outline">{m.bill_maybe()}</Badge>
        </span>
      )}
      {picked && picked.amount !== amount && (
        <p className="text-sm text-muted-foreground">
          {(picked.dueOn ? m.bill_amount : m.bill_amount_recorded)({ amount: formatMoney(picked.amount, currency) })}
        </p>
      )}
    </div>
  );
}
