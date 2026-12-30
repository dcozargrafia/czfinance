import type * as React from 'react';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { PendingCardPayments } from '#/features/card-statements/pending-card-payments';
import { pendingCardPayments } from '#/features/card-statements/pending-payments';
import { useCardCycles } from '#/features/card-statements/card-statements-api';
import { useExpectedIncomes } from '#/features/expected-incomes/expected-incomes-api';
import { useRecurringExpenses } from '#/features/recurring-expenses/recurring-expenses-api';
import { PendingIncomes, pendingIncomes } from '#/features/recurring-expenses/pending-incomes';
import { PendingRecurringExpenses } from '#/features/recurring-expenses/pending-recurring-expenses';
import { PendingRecurringTransfers } from '#/features/recurring-transfers/pending-recurring-transfers';
import { dueRecurringTransfers, useRecurringTransfers } from '#/features/recurring-transfers/recurring-transfers-api';
import { useSettings } from '#/features/settings/settings-api';
import { TransactionRow } from '#/features/transactions/transaction-row';
import { useTransactions } from '#/features/transactions/transactions-api';
import { useInboxCount } from '#/features/bank-sync/inbox-api';
import { InboxNotice } from '#/features/bank-sync/inbox-notice';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { hasFailed, isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { Skeleton } from '@dqfinance/ui/skeleton';
import { useBalances } from '#/features/accounts/balances-api';
import { OverviewPeriod } from './overview-period';
import { OverviewWatch } from './overview-watch';
import { netWorth } from './totals';
import { ViewAll } from './view-all';

/** Recent movements are a glance, not the list: the full history lives on `/transactions`. */
const RECENT_LIMIT = 5;

/** A row that opens a source: name and context on the left, the number on the right. */
export function SourceRow({
  to,
  name,
  meta,
  amount,
  detail,
}: {
  to: { type: 'product' | 'cash_wallet' | 'card'; id: string };
  name: string;
  meta?: string | null;
  amount: string;
  detail?: React.ReactNode;
}) {
  return (
    <li>
      <Link
        to="/accounts/$type/$id"
        params={to}
        className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4"
      >
        <span className="truncate text-ink transition-transform duration-500 group-hover:translate-x-1 sm:type-heading-sm">
          {name}
        </span>
        <span className="text-right font-medium text-ink tabular-nums sm:type-heading-sm">{amount}</span>
        <span className="label-mono truncate text-muted-foreground">{meta}</span>
        <span className="label-mono text-right text-muted-foreground">
          {detail ?? (
            <span
              aria-hidden
              className="inline-block text-faint transition-[transform,color] duration-500 group-hover:translate-x-1 group-hover:text-signal"
            >
              →
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export function OverviewPage() {
  const balances = useBalances();
  const settings = useSettings();
  const pending = useRecurringExpenses(true);
  const transfers = useRecurringTransfers();
  const cycles = useCardCycles();
  const incomes = useExpectedIncomes();
  const inbox = useInboxCount();
  const recent = useTransactions({ limit: RECENT_LIMIT });
  const currentMonth = today().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);

  if (isLoading(balances) || isLoading(settings)) {
    return (
      <div className="grid gap-10 py-10" aria-busy="true">
        <Skeleton className="h-16 w-2/3 md:h-20" />
        <ListSkeleton rows={5} />
      </div>
    );
  }
  if (balances.data === undefined) {
    // It stands for the whole page, so it brings back every read of it that failed.
    return <LoadError queries={[balances, inbox, pending, transfers, cycles, incomes, recent]} className="py-10" />;
  }

  const { accounts, creditCards, inTransit } = balances.data;
  const primary = settings.data?.primaryCurrency ?? accounts[0]?.currency ?? 'USD';
  // A card's debt counts in the card's currency, like its statement (foreign charges at cost).
  const worth = netWorth(
    accounts,
    creditCards.map((card) => ({ currency: card.currency, amount: card.total })),
    primary,
  );
  const otherBalances = worth.slice(1).filter((entry) => entry.assets !== 0);
  const pendingItems = pending.data ?? [];
  // A due recurring transfer waits here like a bill: the same confirm, with the amount it really moved.
  const dueTransfers = dueRecurringTransfers(transfers.data ?? [], today());
  const cardPayments = pendingCardPayments(cycles.data ?? [], today());
  const incomesDue = pendingIncomes(incomes.data ?? []);
  // A block hides only once its query succeeded with nothing; a failure keeps it and shows an alert.
  // The section shows while something is due, still loading or failed; `<Sections>` numbers what renders.
  const showPending =
    [pending, transfers, cycles, incomes].some((query) => isLoading(query) || hasFailed(query)) ||
    pendingItems.length > 0 ||
    dueTransfers.length > 0 ||
    cardPayments.length > 0 ||
    incomesDue.length > 0;
  const recentItems = (recent.data ?? []).slice(0, RECENT_LIMIT);
  const showRecent = isLoading(recent) || hasFailed(recent) || recentItems.length > 0;
  // A closed source counts in the totals and lists only on the accounts page.
  const openAccounts = accounts.filter((account) => !account.closedAt);
  const openCards = creditCards.filter((card) => !card.closedAt);
  const hasAccounts = openAccounts.length > 0;
  const hasCards = openCards.length > 0;
  // Both halves share the row; the accounts keep 7 columns only while the cards sit beside them.
  const split = hasAccounts && hasCards;

  return (
    <Sections start={2}>
      <h1 className="sr-only">{m.overview_title()}</h1>

      {/* Summary band: the total and the month control, with anything still in transit under the total.
          A container query, not a viewport one: the desktop rail narrows the content without moving `lg`. */}
      <div className="@container">
        <section className="grid gap-10 pt-10 pb-8 md:pt-16 @[64rem]:grid-cols-12 @[64rem]:items-start @[64rem]:gap-x-12 lg:pb-12">
          <div className="grid content-start min-w-0 gap-3 @[64rem]:col-span-6">
            <h2>
              <Eyebrow index="01">{m.overview_total_balance()}</Eyebrow>
            </h2>
            <p className="type-display font-medium break-words text-ink tabular-nums">
              {formatMoney(worth[0]!.assets, primary)}
            </p>
            {otherBalances.length > 0 && (
              <ul aria-label={m.overview_other_currencies()} className="flex flex-wrap gap-x-6 gap-y-1">
                {otherBalances.map((entry) => (
                  <li key={entry.currency} className="label-mono text-muted-foreground tabular-nums">
                    {formatMoney(entry.assets, entry.currency)}
                  </li>
                ))}
              </ul>
            )}
            <LoadError queries={[balances, inbox]} className="not-last:mb-0" />
            <InboxNotice />
            {inTransit.length > 0 && (
              <div className="grid gap-3">
                <h3>
                  <Eyebrow>{m.overview_in_transit()}</Eyebrow>
                </h3>
                <ul aria-label={m.overview_in_transit()} className="flex flex-wrap gap-x-6 gap-y-1">
                  {inTransit.map((transfer) => (
                    <li key={transfer.currency} className="label-mono text-muted-foreground tabular-nums">
                      {formatMoney(transfer.amount, transfer.currency)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="min-w-0 @[64rem]:col-span-6">
            <OverviewPeriod month={month} currentMonth={currentMonth} onChange={setMonth} currency={primary} />
          </div>
        </section>
      </div>

      {showPending && (
        <Section label={m.overview_pending()} action={<ViewAll to="/recurring" />}>
          <LoadError queries={[pending, transfers, cycles, incomes]} />
          {isLoading(pending) && <ListSkeleton rows={2} />}
          {pendingItems.length > 0 && <PendingRecurringExpenses items={pendingItems} />}
          {dueTransfers.length > 0 && <PendingRecurringTransfers items={dueTransfers} />}
          {cardPayments.length > 0 && <PendingCardPayments items={cardPayments} />}
          {incomesDue.length > 0 && <PendingIncomes items={incomesDue} />}
        </Section>
      )}

      {/* Limits and averages describe the month that is still open, so a past one has nothing to watch. */}
      {month === currentMonth && <OverviewWatch />}

      {(hasAccounts || hasCards) && (
        <Section label={m.overview_accounts()} action={<ViewAll to="/accounts" />}>
          {/* The 12-column split only exists for two halves: a lone half with no span would take one column. */}
          <div className={split ? 'grid gap-10 lg:grid-cols-12 lg:gap-x-12' : 'grid gap-10'}>
            {hasAccounts && (
              <div
                className={
                  split ? 'grid content-start min-w-0 gap-5 lg:col-span-7' : 'grid content-start min-w-0 gap-5'
                }
              >
                <ul className={rowsClass}>
                  {openAccounts.map((account) => (
                    <SourceRow
                      key={`${account.ref.type}:${account.ref.id}`}
                      to={account.ref}
                      name={account.name}
                      meta={account.bankName ?? m.label_cash()}
                      amount={formatMoney(account.balance, account.currency)}
                    />
                  ))}
                </ul>
              </div>
            )}
            {hasCards && (
              <div
                className={
                  split ? 'grid content-start min-w-0 gap-5 lg:col-span-5' : 'grid content-start min-w-0 gap-5'
                }
              >
                <h3>
                  <Eyebrow>{m.overview_cards()}</Eyebrow>
                </h3>
                <ul className={rowsClass}>
                  {openCards.map((card) => (
                    <SourceRow
                      key={card.ref.id}
                      to={card.ref}
                      name={card.name}
                      meta={card.debts
                        .filter((debt) => debt.currency !== card.currency)
                        .map((debt) => formatMoney(debt.amount, debt.currency))
                        .join(' + ')}
                      amount={formatMoney(card.total, card.currency)}
                      detail={
                        card.available !== null &&
                        m.accounts_card_available({ amount: formatMoney(card.available, card.currency) })
                      }
                    />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Section>
      )}

      {showRecent && (
        <Section label={m.overview_latest()} action={<ViewAll to="/transactions" />}>
          <LoadError queries={[recent]} />
          {isLoading(recent) ? (
            <ListSkeleton rows={RECENT_LIMIT} />
          ) : (
            recentItems.length > 0 && (
              <ul className={rowsClass}>
                {recentItems.map((transaction) => (
                  <TransactionRow key={transaction.id} transaction={transaction} />
                ))}
              </ul>
            )
          )}
        </Section>
      )}
    </Sections>
  );
}
