import { Link } from '@tanstack/react-router';
import type * as React from 'react';
import { sourceKey, type SourceRef } from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { rowsClass } from '@dqfinance/ui/page';
import type { CloseBlocker } from './closing-api';

const linkClass = 'label-mono shrink-0 text-muted-foreground hover:text-ink';

type Line = { key: string; text: string; fix: (onNavigate: () => void) => React.ReactNode };

const toTransfers = (label: string) => (onNavigate: () => void) => (
  <Link to="/transfers" onClick={onNavigate} className={linkClass}>
    {label} →
  </Link>
);

/** Each reason in words, with the screen that settles it. */
function linesOf(blocker: CloseBlocker, source: SourceRef): Line[] {
  switch (blocker.reason) {
    case 'balance': {
      const amount = formatMoney(Math.abs(blocker.amount), blocker.currency);
      const text = blocker.amount > 0 ? m.closing_blocker_balance({ amount }) : m.closing_blocker_overdraft({ amount });
      return [{ key: 'balance', text, fix: toTransfers(m.closing_fix_money()) }];
    }
    case 'debt': {
      const values = {
        card: blocker.card.name,
        amount: formatMoney(Math.abs(blocker.amount), blocker.currency),
      };
      const text = blocker.amount > 0 ? m.closing_blocker_debt(values) : m.closing_blocker_credit(values);
      const key = `debt-${blocker.card.id}-${blocker.currency}`;
      return [{ key, text, fix: toTransfers(m.closing_fix_money()) }];
    }
    case 'in_transit':
      return [
        {
          key: 'in_transit',
          text: m.closing_blocker_in_transit({ count: blocker.count }),
          fix: toTransfers(m.closing_fix_transfers()),
        },
      ];
    case 'future':
      return [
        {
          key: 'future',
          text: m.closing_blocker_future({ count: blocker.count }),
          fix: (onNavigate) => (
            <Link to="/transactions" search={{ source: sourceKey(source) }} onClick={onNavigate} className={linkClass}>
              {m.closing_fix_movements()} →
            </Link>
          ),
        },
      ];
    case 'recurring':
      return [
        {
          key: 'recurring',
          text: m.closing_blocker_recurring({ names: blocker.names.join(', ') }),
          fix: (onNavigate) => (
            <Link to="/recurring" onClick={onNavigate} className={linkClass}>
              {m.closing_fix_recurring()} →
            </Link>
          ),
        },
      ];
    case 'pockets':
      return blocker.pockets.map(({ id, name }) => ({
        key: `pocket-${id}`,
        text: m.closing_blocker_pocket({ name }),
        fix: (onNavigate) => (
          <Link to="/accounts/$type/$id" params={{ type: 'product', id }} onClick={onNavigate} className={linkClass}>
            {m.closing_fix_pocket()} →
          </Link>
        ),
      }));
    case 'bank_link':
      return [
        {
          key: 'bank_link',
          text: m.closing_blocker_bank_link(),
          fix: (onNavigate) => (
            <Link to="/accounts" hash="bank-connections" onClick={onNavigate} className={linkClass}>
              {m.closing_fix_bank_link()} →
            </Link>
          ),
        },
      ];
  }
}

/** Everything that stops the closing, at once: settling one reason never uncovers another. */
export function CloseBlockers({
  blockers,
  source,
  onNavigate,
}: {
  blockers: CloseBlocker[];
  source: SourceRef;
  onNavigate: () => void;
}) {
  return (
    <div className="grid gap-2">
      <p className="text-ink">{m.closing_blocked()}</p>
      <ul className={rowsClass}>
        {blockers
          .flatMap((blocker) => linesOf(blocker, source))
          .map(({ key, text, fix }) => (
            <li key={key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
              <span className="min-w-0 text-soft">{text}</span>
              {fix(onNavigate)}
            </li>
          ))}
      </ul>
    </div>
  );
}
