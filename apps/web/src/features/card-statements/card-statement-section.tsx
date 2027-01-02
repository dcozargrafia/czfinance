import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Section, rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { CardStatementDialog } from './card-statement-dialog';
import { useCardCycles, type CardCycle } from './card-statements-api';

type Statement = NonNullable<CardCycle['statement']>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-4">
      <dt className="label-mono text-muted-foreground">{label}</dt>
      <dd className="font-medium text-ink tabular-nums">{children}</dd>
    </div>
  );
}

/** What the recorded statement of the last cut still asks for. */
function AmountLeft({ statement, currency }: { statement: Statement; currency: string }) {
  if (statement.remaining === 0) return <p className="type-heading font-medium text-ink">{m.statement_paid()}</p>;
  return (
    <>
      <p className="label-mono text-muted-foreground">{m.statement_remaining()}</p>
      <p className="type-heading font-medium break-words text-ink tabular-nums">
        {formatMoney(statement.remaining, currency)}
      </p>
    </>
  );
}

/** Why there is no amount yet, and the earlier statement the forecast still takes when it is unpaid. */
function MissingStatement({ cycle, hasDates }: { cycle: CardCycle; hasDates: boolean }) {
  const previous = cycle.statement;
  return (
    <>
      {hasDates && <Status kind="warning">{m.card_payment_missing()}</Status>}
      <p className="max-w-prose text-soft">{hasDates ? m.statement_missing() : m.statement_no_days()}</p>
      {previous && previous.remaining > 0 && (
        <p className="max-w-prose text-soft tabular-nums">
          {m.statement_previous({
            cut: formatDay(previous.closedOn),
            amount: formatMoney(previous.remaining, cycle.currency),
          })}
        </p>
      )}
    </>
  );
}

/** What was paid of the statement and what the card was charged since the cut; nothing when both are zero. */
function CycleFigures({ cycle, current }: { cycle: CardCycle; current: Statement | null }) {
  const money = (amount: number) => formatMoney(amount, cycle.currency);
  const paid = current?.paid
    ? m.statement_paid_of({ paid: money(current.paid), payment: money(current.payment) })
    : null;
  if (!paid && cycle.cycleCharges === 0) return null;
  return (
    <dl className={rowsClass}>
      {paid && <Row label={m.statement_paid()}>{paid}</Row>}
      {cycle.cycleCharges > 0 && <Row label={m.statement_charges()}>{money(cycle.cycleCharges)}</Row>}
    </dl>
  );
}

function CycleBody({
  cycle,
  current,
  record,
}: {
  cycle: CardCycle;
  current: Statement | null;
  record: React.ReactNode;
}) {
  const closedOn = current?.closedOn ?? cycle.lastCutOn;
  const dueOn = current?.dueOn ?? cycle.dueOn;
  const dates = closedOn && dueOn ? m.statement_cycle({ cut: formatDay(closedOn), due: formatDay(dueOn) }) : null;

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        {current && <AmountLeft statement={current} currency={cycle.currency} />}
        {dates && <p className="label-mono text-muted-foreground">{dates}</p>}
        {!current && <MissingStatement cycle={cycle} hasDates={dates !== null} />}
      </div>
      {!current && <div>{record}</div>}
      <CycleFigures cycle={cycle} current={current} />
    </div>
  );
}

/** A credit card's cycle and what its last statement asks for, recorded and corrected here (design D16). */
export function CardStatementSection({ cardId }: { cardId: string }) {
  const cycles = useCardCycles();
  const cycle = cycles.data?.find((item) => item.id === cardId);
  // The statement of the last cut, once the user recorded it.
  const current = cycle && !cycle.statementMissing ? cycle.statement : null;
  const dialog = (trigger: React.ReactNode) =>
    cycle && (
      <CardStatementDialog
        cardId={cycle.id}
        cardName={cycle.name}
        closedOn={current?.closedOn ?? cycle.lastCutOn}
        dueOn={current?.dueOn ?? cycle.dueOn}
        payment={current?.payment}
        trigger={trigger}
      />
    );

  return (
    <Section label={m.statement_title()} action={current && dialog(<Button variant="link">{m.action_edit()}</Button>)}>
      <LoadError queries={[cycles]} />
      {isLoading(cycles) ? (
        <ListSkeleton rows={2} />
      ) : cycles.data === undefined ? null : (
        cycle && (
          <CycleBody
            cycle={cycle}
            current={current}
            record={dialog(<Button variant="outline">{m.statement_record()}</Button>)}
          />
        )
      )}
    </Section>
  );
}
