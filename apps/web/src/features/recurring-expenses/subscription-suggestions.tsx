import { useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { findSource, sourceKey, useSources, type SourceOption } from '#/features/accounts/sources';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { frequencies } from '#/shared/recurring-form';
import { sourceLabel } from '#/shared/source-label';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError } from '@dqfinance/ui/field';
import { rowsClass } from '@dqfinance/ui/page';
import { RecurringExpenseForm } from './new-recurring-form';
import { useDismissSubscriptionSuggestion, type SubscriptionSuggestion } from './recurring-expenses-api';

/** The rest wait behind "View all", so the monthly plan below stays within reach on a phone (#180). */
const SHOWN_FIRST = 3;

/**
 * Unlinked charges that repeat on a cadence: nothing is created until the user turns one into a
 * recurring expense, and Dismiss remembers the answer for good.
 */
export function SubscriptionSuggestions({ items }: { items: SubscriptionSuggestion[] }) {
  const { sources } = useSources();
  const [showsAll, setShowsAll] = useState(false);
  const firstHiddenRow = useRef<HTMLLIElement>(null);
  const shown = showsAll ? items : items.slice(0, SHOWN_FIRST);

  const showAll = () => {
    flushSync(() => setShowsAll(true));
    // The button is gone, so the keyboard goes on from the first row it brought.
    firstHiddenRow.current?.focus();
  };

  return (
    <div className="grid content-start gap-5">
      <p className="text-sm text-muted-foreground">{m.recurring_suggestions_note()}</p>
      <ul className={rowsClass}>
        {shown.map((item, index) => (
          <SubscriptionSuggestionRow
            key={item.key}
            ref={index === SHOWN_FIRST ? firstHiddenRow : undefined}
            item={item}
            sources={sources}
          />
        ))}
      </ul>
      {shown.length < items.length && (
        <Button variant="outline" className="justify-self-start" onClick={showAll}>
          {m.recurring_suggestions_view_all({ count: items.length })}
        </Button>
      )}
    </div>
  );
}

function SubscriptionSuggestionRow({
  ref,
  item,
  sources,
}: {
  ref?: Ref<HTMLLIElement>;
  item: SubscriptionSuggestion;
  sources: SourceOption[];
}) {
  const dismiss = useDismissSubscriptionSuggestion();
  const source = findSource(sources, sourceKey(item.source));
  const sourceName = source
    ? sourceLabel({ name: source.label, bankName: source.ref.type === 'cash_wallet' ? null : source.group })
    : undefined;

  return (
    <li ref={ref} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-center gap-2 text-ink">
          {item.name}
          <Badge variant="secondary">
            {frequencies.find((frequency) => frequency.value === item.frequency)?.label() ?? item.frequency}
          </Badge>
        </p>
        {sourceName && <p className="label-mono text-muted-foreground">{sourceName}</p>}
        <p className="label-mono text-muted-foreground">
          {m.recurring_suggestions_charges({ count: item.chargeCount, date: formatDay(item.lastChargeOn) })}
        </p>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink tabular-nums">{formatMoney(item.amount, item.currency)}</span>
        <DialogPanel
          trigger={
            <Button variant="outline" size="sm">
              {m.recurring_suggestions_convert()}
            </Button>
          }
          title={m.recurring_suggestions_convert()}
        >
          {(close) => (
            <RecurringExpenseForm
              close={close}
              defaultSourceKey={sourceKey(item.source)}
              defaultCategoryId={item.categoryId}
              defaultCurrency={item.currency}
              name={item.name}
              amount={item.amount}
              frequency={item.frequency}
              startsOn={item.startsOn}
              linkMovements={item.movementIds}
            />
          )}
        </DialogPanel>
        <Button
          variant="ghost"
          size="sm"
          disabled={dismiss.isPending}
          onClick={() => dismiss.mutate({ key: item.key })}
        >
          {m.action_dismiss()}
        </Button>
      </div>
      <FieldError className="w-full">{dismiss.error?.message}</FieldError>
    </li>
  );
}
