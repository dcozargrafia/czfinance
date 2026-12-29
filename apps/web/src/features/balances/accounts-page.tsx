import { Link, useSearch } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import type * as React from 'react';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney, formatNumber } from '#/shared/money';
import { useSettings } from '#/features/settings/settings-api';
import { Button } from '@dqfinance/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@dqfinance/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { Separator } from '@dqfinance/ui/separator';
import { useBalances } from '#/features/accounts/balances-api';
import { AddCashWalletDialog, TypeBadge } from '#/features/accounts/add-dialogs';
import { useBankConnections } from '#/features/accounts/bank-connections-api';
import { BankConnectionsSection } from '#/features/accounts/bank-connections-section';
import { cardKindLabels, productTypeLabels } from '#/features/accounts/account-options';
import { useAccounts } from '#/features/accounts/accounts-api';
import { brandLabel } from '#/features/accounts/card-face';
import { bpsToPercent } from '#/features/accounts/rates';
import { sourceKey, type SourceRef } from '#/features/accounts/sources';
import { BalanceChart } from './balance-chart';
import { netWorth } from './totals';

const typeLabel = (type: keyof typeof productTypeLabels) => productTypeLabels[type]();
const kindLabel = (kind: keyof typeof cardKindLabels) => cardKindLabels[kind]();

/** Every create action is a link to its page, on every screen size; the arrow says it navigates. */
function CreateLink({
  to,
  search,
  label,
}: {
  to: '/accounts/new' | '/accounts/new-card';
  search?: { bankId?: string; bankAccountId?: string; productId?: string };
  label: string;
}) {
  return (
    <Button variant="link" asChild>
      <Link to={to} search={search}>
        {label}
        <span aria-hidden>→</span>
      </Link>
    </Button>
  );
}

// Full width on mobile so the actions wrap below; beside them from sm up.
const lineClass = 'flex min-w-0 basis-full items-baseline justify-between gap-4 sm:basis-0 sm:flex-1';

/** A row that opens the source's detail page; the actions beside it stay outside the link. */
function SourceLine({
  to,
  name,
  badges,
  amount,
  sub,
  actions,
  nested = false,
}: {
  to?: SourceRef;
  name: React.ReactNode;
  badges: React.ReactNode;
  amount?: string;
  /** A mono line under the amount, like the total a product holds with its pockets. */
  sub?: string;
  actions?: React.ReactNode;
  nested?: boolean;
}) {
  const body = (
    <>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-ink transition-transform duration-500 group-hover:translate-x-1">
          {nested && (
            <span aria-hidden className="mr-2 text-faint">
              ↳
            </span>
          )}
          {name}
        </span>
        {badges}
      </span>
      {amount && (
        <div className="flex w-full flex-col items-end gap-1 sm:w-auto sm:shrink-0">
          <span className="font-medium text-ink tabular-nums">{amount}</span>
          {sub && <span className="label-mono text-muted-foreground tabular-nums">{sub}</span>}
        </div>
      )}
    </>
  );
  return (
    <li className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 ${nested ? 'pl-5' : ''}`}>
      {to ? (
        <Link to="/accounts/$type/$id" params={to} className={`group ${lineClass}`}>
          {body}
        </Link>
      ) : (
        <div className={lineClass}>{body}</div>
      )}
      {actions && <div className="flex items-center gap-4">{actions}</div>}
    </li>
  );
}

export function AccountsPage() {
  const accounts = useAccounts();
  const balances = useBalances();
  const connections = useBankConnections();
  const settings = useSettings();
  const { bankSync } = useSearch({ from: '/_app/accounts' });

  if (isLoading(accounts) || isLoading(balances) || isLoading(settings)) return <ListSkeleton rows={5} />;
  // It stands for the whole page, so it brings back every read of it that failed.
  if (accounts.data === undefined) return <LoadError queries={[accounts, balances, connections]} className="py-10" />;

  const tree = accounts.data;
  const balanceRows = balances.data?.accounts ?? [];
  const debtRows = balances.data?.creditCards ?? [];
  // The primary currency leads; a balance row's currency is next, and USD is the last resort from
  // the old overview when settings and balances are both empty, so the chart still has a currency.
  const primary = settings.data?.primaryCurrency ?? balanceRows[0]?.currency ?? 'USD';
  // A card's debt counts in the card's currency, like its statement (foreign charges at cost).
  const worth = netWorth(
    balanceRows,
    debtRows.map((card) => ({ currency: card.currency, amount: card.total })),
    primary,
  );
  const balancesBySource = new Map(balanceRows.map((account) => [sourceKey(account.ref), account.balance]));
  const debtsByCard = new Map(debtRows.map((card) => [card.ref.id, card]));
  const balanceOf = (ref: SourceRef) => balancesBySource.get(sourceKey(ref)) ?? 0;
  const cardDebt = (id: string) => debtsByCard.get(id);
  // A product some linked bank account pays into: the badge says where its movements come from, and
  // whether the first fetch ever landed. A mapping alone is not a sync: a first fetch that died with
  // the request left the badge saying "Synced" over an empty inbox.
  const linkState = new Map<string, 'synced' | 'pending'>();
  for (const link of connections.data?.flatMap((connection) => connection.links) ?? []) {
    if (!link.productId) continue;
    if (link.syncedThrough !== null) linkState.set(link.productId, 'synced');
    else if (!linkState.has(link.productId)) linkState.set(link.productId, 'pending');
  }

  return (
    <Sections>
      <PageHeader
        title={m.accounts_title()}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/accounts/new">{m.accounts_new_title()}</Link>
            </Button>
            <AddCashWalletDialog />
          </>
        }
      />

      <LoadError queries={[accounts]} />

      <Section label={m.overview_net_worth()}>
        <LoadError queries={[balances]} />
        {balances.data && (
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
            <ul className="grid content-start min-w-0 gap-8 lg:col-span-5">
              {worth.map((entry) => (
                <li key={entry.currency} className="grid gap-4">
                  <p className="type-heading font-medium text-ink tabular-nums">
                    {formatMoney(entry.net, entry.currency)}
                  </p>
                  <div className="grid gap-4">
                    <Separator />
                    <dl className="grid grid-cols-2 gap-y-4">
                      <div>
                        <dt className="label-mono text-muted-foreground">{m.overview_assets()}</dt>
                        <dd className="mt-1 text-soft tabular-nums">{formatMoney(entry.assets, entry.currency)}</dd>
                      </div>
                      <div>
                        <dt className="label-mono text-muted-foreground">{m.overview_liabilities()}</dt>
                        <dd className="mt-1 text-soft tabular-nums">
                          {formatMoney(entry.liabilities, entry.currency)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </li>
              ))}
            </ul>
            <BalanceChart className="lg:col-span-7" currency={primary} />
          </div>
        )}
      </Section>

      {tree.banks.length === 0 && tree.cashWallets.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.accounts_empty()}</EmptyTitle>
            <EmptyDescription>{m.accounts_empty_description()}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" asChild>
              <Link to="/accounts/new">{m.accounts_create_first()}</Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {tree.banks.length > 0 && (
        <Section label={m.accounts_by_bank()}>
          <div className="grid gap-10">
            {tree.banks.map((bank) => (
              <div key={bank.id} className="grid gap-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                  <h3 className="min-w-0 type-heading-sm font-medium break-words text-ink">{bank.name}</h3>
                  <CreateLink to="/accounts/new" search={{ bankId: bank.id }} label={m.accounts_add_bank_account()} />
                </div>
                {bank.accounts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{m.accounts_bank_no_accounts()}</p>
                ) : (
                  // The bank account stays in the model but not on screen: its products sit right under the bank.
                  <ul className={rowsClass}>
                    {bank.accounts.flatMap((account) => {
                      const last4 = account.last4 && (
                        <span className="label-mono whitespace-nowrap text-muted-foreground">•••• {account.last4}</span>
                      );
                      if (account.products.length === 0) {
                        return [
                          <SourceLine
                            key={account.id}
                            name={account.name}
                            badges={
                              <>
                                {last4}
                                <span className="label-mono text-muted-foreground">{m.accounts_no_products()}</span>
                              </>
                            }
                            actions={
                              <CreateLink
                                to="/accounts/new"
                                search={{ bankAccountId: account.id }}
                                label={m.accounts_add_product()}
                              />
                            }
                          />,
                        ];
                      }
                      return account.products.flatMap((product) => {
                        const ref: SourceRef = { type: 'product', id: product.id };
                        const pockets = product.pockets;
                        // What the person really holds there: the product and the money set aside inside it.
                        const total =
                          balanceOf(ref) +
                          pockets.reduce((sum, pocket) => sum + balanceOf({ type: 'product', id: pocket.id }), 0);
                        return [
                          <SourceLine
                            key={product.id}
                            to={ref}
                            name={product.name}
                            badges={
                              <>
                                <TypeBadge>{typeLabel(product.type)}</TypeBadge>
                                <TypeBadge>{product.currency}</TypeBadge>
                                {linkState.has(product.id) && (
                                  <TypeBadge>
                                    {linkState.get(product.id) === 'synced'
                                      ? m.bank_connections_synced()
                                      : m.bank_connections_first_sync_pending()}
                                  </TypeBadge>
                                )}
                                {last4}
                              </>
                            }
                            amount={!balances.data ? undefined : formatMoney(balanceOf(ref), product.currency)}
                            sub={
                              !balances.data || !pockets.length
                                ? undefined
                                : `${m.accounts_total_with_pockets()} ${formatMoney(total, product.currency)}`
                            }
                            actions={
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="link">
                                    {m.accounts_add_menu()}
                                    <ChevronDown aria-hidden />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem asChild>
                                    <Link to="/accounts/new-card" search={{ productId: product.id }}>
                                      {m.accounts_add_card()}
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link to="/accounts/new-pocket" search={{ productId: product.id }}>
                                      {m.accounts_add_pocket()}
                                    </Link>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            }
                          />,
                          // A pocket hangs under the product it sets money aside from (design D14).
                          ...pockets.map((pocket) => {
                            const pocketRef: SourceRef = { type: 'product', id: pocket.id };
                            return (
                              <SourceLine
                                key={pocket.id}
                                nested
                                to={pocketRef}
                                name={pocket.name}
                                badges={
                                  <>
                                    <TypeBadge>{m.product_pocket()}</TypeBadge>
                                    <TypeBadge>{pocket.currency}</TypeBadge>
                                    {pocket.annualRateBps !== null && (
                                      <span className="label-mono text-muted-foreground">
                                        {formatNumber(bpsToPercent(pocket.annualRateBps))}% E.A.
                                        {pocket.yieldPayout && (
                                          <>
                                            {' · '}
                                            {pocket.yieldPayout === 'daily'
                                              ? m.yield_payout_daily()
                                              : m.yield_payout_monthly()}
                                          </>
                                        )}
                                      </span>
                                    )}
                                  </>
                                }
                                amount={!balances.data ? undefined : formatMoney(balanceOf(pocketRef), pocket.currency)}
                              />
                            );
                          }),
                          ...product.cards.map((card) => {
                            const debt = cardDebt(card.id);
                            const credit = card.kind === 'credit';
                            return (
                              <SourceLine
                                key={card.id}
                                nested
                                to={{ type: 'card', id: card.id }}
                                name={
                                  <>
                                    {card.name}
                                    {card.last4 && (
                                      <span className="label-mono ml-3 whitespace-nowrap text-muted-foreground">
                                        •••• {card.last4}
                                      </span>
                                    )}
                                  </>
                                }
                                badges={
                                  <>
                                    <TypeBadge>{kindLabel(card.kind)}</TypeBadge>
                                    {card.brand && <TypeBadge>{brandLabel(card.brand)}</TypeBadge>}
                                    <span className="label-mono text-muted-foreground">
                                      {credit
                                        ? card.creditLimit !== null &&
                                          m.accounts_card_limit({
                                            amount: formatMoney(card.creditLimit, product.currency),
                                          })
                                        : m.accounts_spends_from({ product: product.name })}
                                    </span>
                                  </>
                                }
                                amount={
                                  !balances.data || !credit
                                    ? undefined
                                    : m.accounts_card_total({ amount: formatMoney(debt?.total ?? 0, product.currency) })
                                }
                              />
                            );
                          }),
                        ];
                      });
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {tree.cashWallets.length > 0 && (
        <Section label={m.label_cash()}>
          <ul className={rowsClass}>
            {tree.cashWallets.map((wallet) => {
              const ref: SourceRef = { type: 'cash_wallet', id: wallet.id };
              return (
                <SourceLine
                  key={wallet.id}
                  to={ref}
                  name={wallet.name}
                  badges={<TypeBadge>{wallet.currency}</TypeBadge>}
                  amount={!balances.data ? undefined : formatMoney(balanceOf(ref), wallet.currency)}
                />
              );
            })}
          </ul>
        </Section>
      )}

      {/* The consents behind the uploaded key, after the accounts they feed (decision L11). */}
      <BankConnectionsSection result={bankSync} />
    </Sections>
  );
}
