import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { LoadError } from '#/shared/ui/load-error';
import { Section, rowsClass } from '@dqfinance/ui/page';
import type { useSourceAdjustments, SourceAdjustment } from './adjustments-api';
import { CorrectOpeningDialog } from './correct-opening-dialog';

const difference = ({ delta, currency }: SourceAdjustment) =>
  delta === 0
    ? formatMoney(0, currency)
    : formatSignedAmount(delta > 0 ? 'income' : 'expense', Math.abs(delta), currency);

/**
 * The balances the user gave a source (design D2). Only the opening can be corrected.
 * The page reads them: a section that appears late takes its number when the page renders again.
 */
export function BalanceAdjustments({
  adjustments,
  closed,
}: {
  adjustments: ReturnType<typeof useSourceAdjustments>;
  closed: boolean;
}) {
  // Most sources have none, so there is no section until there is something to show or a failure to say.
  if (!adjustments.data?.length && !adjustments.isError) return null;

  return (
    <Section label={m.source_adjustments()}>
      <LoadError queries={[adjustments]} />
      <ul className={rowsClass}>
        {adjustments.data?.map((adjustment) => (
          <li key={adjustment.id} className="flex items-baseline justify-between gap-4 py-4">
            <div className="grid min-w-0 gap-1">
              <p className="text-ink">{adjustment.isOpening ? m.adjustment_opening() : m.adjustment_correction()}</p>
              <p className="label-mono text-muted-foreground">
                <time dateTime={adjustment.adjustedAt}>{formatDate(adjustment.adjustedAt)}</time>
              </p>
              {adjustment.note && <p className="text-sm break-words text-muted-foreground">{adjustment.note}</p>}
              {adjustment.isOpening && !closed && <CorrectOpeningDialog opening={adjustment} />}
            </div>
            <div className="grid shrink-0 gap-1 text-right tabular-nums">
              <p className="font-medium text-ink">{formatMoney(adjustment.observedBalance, adjustment.currency)}</p>
              {!adjustment.isOpening && (
                <p className="label-mono text-muted-foreground">
                  {m.adjustment_difference({ amount: difference(adjustment) })}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
