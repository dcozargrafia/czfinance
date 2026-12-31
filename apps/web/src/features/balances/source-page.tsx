import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useAccounts, findCard, findCardProduct, findProduct } from '#/features/accounts/accounts-api';
import { AdjustBalanceDialog } from '#/features/accounts/adjust-balance-dialog';
import { CardFace } from '#/features/accounts/card-face';
import { EditCardDialog, EditProductDialog } from '#/features/accounts/edit-dialogs';
import { bpsToPercent } from '#/features/accounts/rates';
import { sourceKey, type SourceRef } from '#/features/accounts/sources';
import { CloseSourceDialog } from '#/features/closing/close-source-dialog';
import { ClosedNotice } from '#/features/closing/closed-notice';
import { CardStatementSection } from '#/features/card-statements/card-statement-section';
import { SourceDocuments } from '#/features/documents/source-documents';
import { SourceCosts } from '#/features/recurring-expenses/source-costs';
import { TransactionRow } from '#/features/transactions/transaction-row';
import { useTransactions } from '#/features/transactions/transactions-api';
import { NewTransferDialog } from '#/features/transfers/new-transfer-dialog';
import { m } from '#/shared/i18n';
import { hasFailed, isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney, formatNumber } from '#/shared/money';
import { todayDate } from '#/shared/dates';
import { lastMonths } from '#/shared/periods';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Button } from '@dqfinance/ui/button';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { Skeleton } from '@dqfinance/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { useSourceAdjustments } from './adjustments-api';
import { BalanceAdjustments } from './balance-adjustments';
import { BalanceChart } from './balance-chart';
import { useBalances } from '#/features/accounts/balances-api';
import { PeriodTotals } from './period-totals';
import { ViewAll } from './view-all';

function BackToAccounts() {
  return (
    <Link to="/accounts" className="label-mono group inline-flex gap-2 text-muted-foreground hover:text-ink">
      <span aria-hidden className="transition-transform duration-500 group-hover:-translate-x-1">
        ←
      </span>
      {m.nav_accounts()}
    </Link>
  );
}

/** One account, cash wallet or card: its balance (a debit card, where it spends from), its income and expenses, its movements. */
export function SourcePage({ type, id }: SourceRef) {
  const balances = useBalances();
  const accounts = useAccounts();
  const [months, setMonths] = useState<'6' | '12'>('6');
  const recent = useTransactions({ limit: 20, sourceType: type, sourceId: id });
  const adjustments = useSourceAdjustments({ type, id });

  // A debit card is not in the balances view, so its page waits for the accounts tree to find it.
  if (isLoading(balances) || (type === 'card' && isLoading(accounts))) {
    return (
      <div className="grid gap-6 py-10" aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-16 w-1/2 md:h-20" />
        <ListSkeleton rows={4} />
      </div>
    );
  }
  // A card may be in either read, so its page fails with whichever one could not say.
  const needed = type === 'card' ? [balances, accounts] : [balances];
  if (balances.data === undefined) return <LoadError queries={needed} className="py-10" />;

  const account = balances.data.accounts.find((item) => item.ref.type === type && item.ref.id === id);
  const card = type === 'card' ? balances.data.creditCards.find((item) => item.ref.id === id) : undefined;
  // The balances view carries neither a product's type nor a card's brand, color and last 4.
  const cardRow = findCard(accounts.data, id);
  // A debit card has no balance of its own: it spends from its product (design D4).
  const spendsFrom = cardRow?.kind === 'debit' ? findCardProduct(accounts.data, id) : undefined;
  const source = account ?? card ?? (cardRow && spendsFrom && { name: cardRow.name, currency: spendsFrom.currency });
  // A failed read is not a source that does not exist.
  if (!source && needed.some(hasFailed)) return <LoadError queries={needed} className="py-10" />;
  if (!source) {
    return (
      <div className="grid gap-6 py-10">
        <BackToAccounts />
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.source_not_found()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const ref: SourceRef = { type, id };
  // A debit card is only in the accounts tree; every other source is in the balances.
  const closedAt = account?.closedAt ?? card?.closedAt ?? cardRow?.closedAt ?? null;
  const cardDebt = (currency: string) => card?.debts.find((debt) => debt.currency === currency)?.amount ?? 0;
  const product = findProduct(accounts.data, id);
  const rateBps = account?.annualRateBps ?? null;
  const estimate = account?.estimatedYield ?? null;
  // A pocket holds money aside inside its parent: both ways of moving it open the transfer dialog.
  const parent = product?.parentProductId ? findProduct(accounts.data, product.parentProductId) : undefined;
  const payout = account?.yieldPayout ?? null;
  const hasYield = rateBps !== null && Boolean(estimate);
  return (
    <Sections>
      <nav aria-label={m.nav_accounts()} className="pt-6 md:pt-10">
        <BackToAccounts />
      </nav>

      <LoadError queries={[balances, accounts]} className="pt-6" />

      <header className="grid gap-8 pt-6 pb-8 md:pb-12 lg:grid-cols-12 lg:items-end lg:gap-x-12">
        <div className={parent ? 'grid gap-4 lg:col-span-7' : 'grid gap-4 lg:col-span-8'}>
          <Eyebrow>
            {account
              ? (account.bankName ?? m.label_cash())
              : `${m.label_card()} / ${card ? m.card_credit() : m.card_debit()}`}
          </Eyebrow>
          <h1 className="type-title font-medium text-ink">{source.name}</h1>
          {spendsFrom ? (
            <Link
              to="/accounts/$type/$id"
              params={{ type: 'product', id: spendsFrom.id }}
              className="label-mono w-fit text-muted-foreground hover:text-ink"
            >
              {m.accounts_spends_from({ product: spendsFrom.name })} →
            </Link>
          ) : (
            <div className="mt-4 grid gap-2">
              <p className="label-mono text-muted-foreground">{account ? m.label_balance() : m.label_debt()}</p>
              <p className="type-display font-medium break-words text-ink tabular-nums">
                {formatMoney(account ? account.balance : card!.total, source.currency)}
              </p>
              {card && (
                <p className="label-mono flex flex-wrap gap-x-4 text-muted-foreground tabular-nums">
                  {card.debts
                    .filter((debt) => debt.currency !== card.currency)
                    .map((debt) => (
                      <span key={debt.currency}>{formatMoney(debt.amount, debt.currency)}</span>
                    ))}
                  {card.available !== null && (
                    <span>{m.accounts_card_available({ amount: formatMoney(card.available, card.currency) })}</span>
                  )}
                </p>
              )}
            </div>
          )}
          {cardRow && (
            <CardFace
              className="mt-4"
              name={cardRow.name}
              last4={cardRow.last4}
              brand={cardRow.brand}
              color={cardRow.color}
            />
          )}
        </div>
        <div
          className={
            parent
              ? 'grid gap-3 lg:col-span-5 lg:grid-cols-2 lg:justify-self-end'
              : 'flex flex-wrap gap-3 lg:col-span-4 lg:justify-end lg:justify-self-end'
          }
        >
          {/* A debit card's balance is its product's, adjusted there (the API refuses it here). */}
          {!spendsFrom && !closedAt && (
            <AdjustBalanceDialog
              ref={ref}
              name={source.name}
              currency={source.currency}
              currentBalance={account ? account.balance : cardDebt(source.currency)}
              debtCurrencies={
                card ? [...new Set([card.currency, ...card.debts.map((debt) => debt.currency)])] : undefined
              }
            />
          )}
          {product && (
            <EditProductDialog
              id={product.id}
              name={product.name}
              type={product.type}
              annualRateBps={product.annualRateBps}
              yieldPayout={product.yieldPayout}
              currency={product.currency}
            />
          )}
          {cardRow && <EditCardDialog card={cardRow} />}
          {parent && !closedAt && (
            <>
              <NewTransferDialog
                trigger={<Button variant="outline">{m.source_pocket_more()}</Button>}
                defaultFrom={{ type: 'product', id: parent.id }}
                defaultTo={{ type: 'product', id: id }}
              />
              <NewTransferDialog
                trigger={<Button variant="outline">{m.source_pocket_return({ product: parent.name })}</Button>}
                defaultFrom={{ type: 'product', id: id }}
                defaultTo={{ type: 'product', id: parent.id }}
              />
            </>
          )}
          {!closedAt && <CloseSourceDialog source={ref} name={source.name} />}
        </div>
      </header>

      {closedAt && (
        <ClosedNotice
          source={ref}
          name={source.name}
          closedAt={closedAt}
          parent={parent ?? (cardRow && findCardProduct(accounts.data, id))}
        />
      )}

      {card && !closedAt && <CardStatementSection cardId={id} />}

      <Section
        label={m.source_stats()}
        action={
          <ToggleGroup
            type="single"
            className="w-32"
            aria-label={m.period_label()}
            value={months}
            onValueChange={(value) => setMonths(value as '6' | '12')}
          >
            <ToggleGroupItem value="6">{m.period_months({ count: 6 })}</ToggleGroupItem>
            <ToggleGroupItem value="12">{m.period_months({ count: 12 })}</ToggleGroupItem>
          </ToggleGroup>
        }
      >
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
          <div className="min-w-0 lg:col-span-5">
            <PeriodTotals
              currency={source.currency}
              filters={{ ...lastMonths(Number(months), todayDate()), sourceType: type, sourceId: id }}
              showNet
              stacked
            />
          </div>
          {/* A debit card's balance history is its product's, charted on the product's page. */}
          {!spendsFrom && <BalanceChart className="lg:col-span-7" currency={source.currency} source={ref} />}
        </div>
      </Section>

      <Section label={hasYield ? m.source_returns_costs() : m.source_costs()}>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
          {hasYield && estimate && (
            <div className="grid content-start min-w-0 gap-5 lg:col-span-5">
              <h3>
                <Eyebrow>{m.source_yield()}</Eyebrow>
              </h3>
              <dl className={rowsClass}>
                <div className="flex items-baseline justify-between gap-4 py-4">
                  <dt className="label-mono text-muted-foreground">{m.source_yield_rate_label()}</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {m.source_yield_rate({ rate: formatNumber(bpsToPercent(rateBps)) })}
                  </dd>
                </div>
                {payout === 'daily' && (
                  <div className="flex items-baseline justify-between gap-4 py-4">
                    <dt className="label-mono text-muted-foreground">{m.yield_payout_label()}</dt>
                    <dd className="font-medium text-soft tabular-nums">
                      {m.source_yield_daily_payout({ amount: formatMoney(estimate.daily, source.currency) })}
                    </dd>
                  </div>
                )}
                {payout === 'monthly' && (
                  <div className="flex items-baseline justify-between gap-4 py-4">
                    <dt className="label-mono text-muted-foreground">{m.yield_payout_label()}</dt>
                    <dd className="font-medium text-soft tabular-nums">
                      {m.source_yield_monthly_payout({ amount: formatMoney(estimate.monthly, source.currency) })}
                    </dd>
                  </div>
                )}
                {!payout && (
                  <>
                    <div className="flex items-baseline justify-between gap-4 py-4">
                      <dt className="label-mono text-muted-foreground">{m.source_yield_monthly_label()}</dt>
                      <dd className="font-medium text-soft tabular-nums">
                        {m.source_yield_monthly({ amount: formatMoney(estimate.monthly, source.currency) })}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-4 py-4">
                      <dt className="label-mono text-muted-foreground">{m.source_yield_daily_label()}</dt>
                      <dd className="font-medium text-soft tabular-nums">
                        {m.source_yield_daily({ amount: formatMoney(estimate.daily, source.currency) })}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              <p className="text-sm text-muted-foreground">{m.source_yield_note()}</p>
            </div>
          )}
          <div className={hasYield ? 'min-w-0 lg:col-span-7' : 'min-w-0 lg:col-span-12'}>
            <SourceCosts sourceRef={ref} heading={hasYield} closed={closedAt !== null} />
          </div>
        </div>
      </Section>

      <Section label={m.overview_recent()} action={<ViewAll to="/transactions" search={{ source: sourceKey(ref) }} />}>
        <LoadError queries={[recent]} />
        {isLoading(recent) ? (
          <ListSkeleton rows={4} />
        ) : recent.data === undefined ? null : recent.data.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.transactions_empty()}</EmptyTitle>
              <EmptyDescription>{m.source_recent_empty()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className={rowsClass}>
            {recent.data.map((transaction) => (
              <TransactionRow key={transaction.id} transaction={transaction} showSource={type === 'product'} />
            ))}
          </ul>
        )}
      </Section>

      {/* A debit card has no balance of its own: the corrections are on its product's page. */}
      {!spendsFrom && <BalanceAdjustments adjustments={adjustments} closed={closedAt !== null} />}

      <SourceDocuments source={ref} />
    </Sections>
  );
}
