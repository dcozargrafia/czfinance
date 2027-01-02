import { Link, useNavigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatDay, isoToDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dqfinance/ui/alert-dialog';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Section, rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { useBankCredentials } from '../settings/bank-sync-api';
import { useSettings } from '../settings/settings-api';
import { listProducts, useAccounts } from './accounts-api';
import { TypeBadge } from './add-dialogs';
import {
  useBankConnections,
  useBankList,
  useDeleteBankConnection,
  useStartConnection,
  useSyncBankLink,
  useUpdateBankLink,
  type BankConnectionLink,
  type BankConnectionRow,
} from './bank-connections-api';

/** A consent that ran out worked and only has to be renewed; one that never finished failed. */
const statuses = {
  active: { kind: 'on', label: m.bank_connections_status_active },
  pending: { kind: 'pending', label: m.bank_connections_status_pending },
  expired: { kind: 'warning', label: m.bank_connections_status_expired },
  failed: { kind: 'error', label: m.bank_connections_status_failed },
} as const satisfies Record<BankConnectionRow['status'], unknown>;

/** One product the account may be mapped to: its name and currency, checked when it is the current one. */
function ProductChoice({
  name,
  currency,
  current,
  onChoose,
}: {
  name: string;
  currency?: string;
  current: boolean;
  onChoose: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onChoose}
        aria-current={current ? 'true' : undefined}
        className="group flex w-full items-baseline justify-between gap-4 py-4 text-left"
      >
        <span className="text-ink transition-transform duration-500 group-hover:translate-x-1">{name}</span>
        <span className="flex items-baseline gap-3">
          {currency && <span className="label-mono text-muted-foreground">{currency}</span>}
          {current && <Check aria-hidden className="size-3 text-ink" />}
        </span>
      </button>
    </li>
  );
}

/** Maps one bank account to a product of its currency, or leaves it out of the sync. */
function LinkRow({ link, products }: { link: BankConnectionLink; products: ReturnType<typeof listProducts> }) {
  const update = useUpdateBankLink();
  const sync = useSyncBankLink();
  const mapped = products.find((product) => product.id === link.productId);
  const candidates = products.filter((product) => product.currency === link.currency && !product.closedAt);
  // An account whose currency has no product cannot be mapped: the reason sits on the row, not in a
  // sheet a disabled trigger would never open.
  const unmappable = candidates.length === 0;
  const choose = (productId: string | null) =>
    update.mutate(
      { id: link.id, json: { productId } },
      {
        onSuccess: ({ firstSync }) =>
          // The mapping is saved either way; only the fetch it triggered can have failed.
          firstSync === 'failed'
            ? toast.error(m.bank_connections_first_sync_failed())
            : toast.success(m.bank_connections_mapped()),
      },
    );
  // What came back is what the user wants to know: nothing new is an answer too, and a refusal (the
  // bank's daily limit, or a PSU header it needs) arrives already translated by the API. A `failed`
  // sync found no live consent to fetch with, so it is not "nothing new". A booked movement the bank
  // sent without an id yet is not stored, so the user hears it is on its way rather than missing.
  const syncNow = () =>
    sync.mutate(link.id, {
      onSuccess: ({ firstSync, movements, unconfirmed }) => {
        if (firstSync === 'failed') {
          toast.error(m.bank_connections_sync_failed());
          return;
        }
        toast.success(movements > 0 ? m.bank_connections_synced() : m.bank_connections_synced_none());
        if (unconfirmed > 0) toast.info(m.bank_connections_synced_unconfirmed({ count: unconfirmed }));
      },
      onError: (error) => toast.error(error.message),
    });

  return (
    // The mapping control keeps its column from sm up; on a phone it takes the next line, because
    // two columns at 390px leave the name no room. minmax(0,1fr) is what lets it truncate.
    <li className="grid grid-cols-1 gap-x-4 gap-y-1 py-4 sm:grid-cols-[minmax(0,1fr)_fit-content(60%)] sm:items-center sm:gap-y-2">
      <span className="flex min-w-0 items-baseline gap-x-3">
        {link.ibanLast4 && <span className="label-mono shrink-0 text-ink">•••• {link.ibanLast4}</span>}
        <TypeBadge>{link.currency}</TypeBadge>
        {link.displayName && (
          <span className="min-w-0 truncate text-sm text-muted-foreground" title={link.displayName}>
            {link.displayName}
          </span>
        )}
      </span>
      <div className="flex items-center gap-4 justify-self-start sm:justify-self-end">
        {mapped ? (
          <span className="text-sm wrap-anywhere text-ink">{mapped.name}</span>
        ) : (
          <span className="label-mono text-muted-foreground">{m.bank_connections_not_synced()}</span>
        )}
        {/* Only a mapped account is ever fetched (productId is what puts it in the sync), so only a
            mapped one has something to sync now. */}
        {mapped && (
          <Button variant="link" disabled={sync.isPending} onClick={syncNow}>
            {m.bank_connections_sync_now()}
          </Button>
        )}
        <DialogPanel
          trigger={
            <Button variant="link" disabled={update.isPending || unmappable}>
              {mapped ? m.action_edit() : m.bank_connections_pick_product()}
            </Button>
          }
          title={m.bank_connections_product()}
        >
          {(close) => (
            <div className="grid gap-4">
              <ul className={rowsClass}>
                {candidates.map((product) => (
                  <ProductChoice
                    key={product.id}
                    name={product.name}
                    currency={product.currency}
                    current={product.id === link.productId}
                    onChoose={() => {
                      choose(product.id);
                      close();
                    }}
                  />
                ))}
              </ul>
              {/* Leaving the account out is not a product: it sits apart, in the secondary tone. */}
              <button
                type="button"
                aria-current={mapped ? undefined : 'true'}
                onClick={() => {
                  choose(null);
                  close();
                }}
                className="flex w-full items-baseline justify-between gap-4 border-t border-line pt-4 text-sm text-muted-foreground hover:text-ink"
              >
                {m.bank_connections_unmap()}
                {!mapped && <Check aria-hidden className="size-3 self-center text-ink" />}
              </button>
            </div>
          )}
        </DialogPanel>
      </div>
      {unmappable && (
        <p className="col-span-full text-sm text-muted-foreground">
          {m.bank_connections_no_product({ currency: link.currency })}
        </p>
      )}
    </li>
  );
}

/** Confirms and removes a connection: the consent goes too, the booked movements stay. */
function RemoveConnection({ connection }: { connection: BankConnectionRow }) {
  const remove = useDeleteBankConnection();
  // Only a consent that reached the bank has an expiry to announce; without one nothing is left there.
  const announce = ({ revoked }: { revoked: boolean }) => {
    if (revoked || !connection.validUntil) return toast.success(m.bank_connections_removed());
    toast.error(m.bank_connections_removed_unrevoked({ date: formatDay(isoToDay(connection.validUntil)) }));
  };
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={remove.isPending}>
          {m.bank_connections_remove()}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.bank_connections_remove_title({ bank: connection.aspspName })}</AlertDialogTitle>
          <AlertDialogDescription>{m.bank_connections_remove_hint()}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              remove.mutate(connection.id, {
                onSuccess: announce,
                onError: (failure) => toast.error(failure.message),
              })
            }
          >
            {m.bank_connections_remove()}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One connection: the bank, its consent and the accounts it shares, each with its product. */
function ConnectionBlock({ connection }: { connection: BankConnectionRow }) {
  const accounts = useAccounts();
  const start = useStartConnection();
  const products = listProducts(accounts.data);
  const status = statuses[connection.status];

  return (
    <div className="grid gap-3 border-t border-line py-6 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h3 className="min-w-0 type-heading-sm font-medium break-words text-ink">{connection.aspspName}</h3>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Status kind={status.kind}>{status.label()}</Status>
          {/* A consent that ran out has no date left to announce. */}
          {connection.status === 'active' && connection.validUntil && (
            <span className="label-mono text-muted-foreground">
              {m.bank_connections_expires_on({ date: formatDay(isoToDay(connection.validUntil)) })}
            </span>
          )}
        </div>
      </div>
      {connection.status === 'failed' && <p className="text-sm text-ink">{m.bank_connections_did_not_finish()}</p>}
      {connection.links.length > 0 ? (
        <ul className={rowsClass}>
          {connection.links.map((link) => (
            <LinkRow key={link.id} link={link} products={products} />
          ))}
        </ul>
      ) : connection.status === 'active' ? (
        <p className="text-sm text-muted-foreground">{m.bank_connections_no_accounts()}</p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={start.isPending}
          onClick={() => start.mutate({ aspspName: connection.aspspName, country: connection.aspspCountry })}
        >
          {m.bank_connections_reconnect()}
        </Button>
        <RemoveConnection connection={connection} />
      </div>
    </div>
  );
}

/** The bank picker: the banks the user's own application reaches, by search. */
function BankPicker({ country }: { country: string }) {
  const banks = useBankList(country);
  const start = useStartConnection();
  const [query, setQuery] = useState('');
  const found = (banks.data ?? []).filter((bank) => bank.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{m.bank_connections_picker_hint()}</p>
      <Input
        aria-label={m.bank_connections_search()}
        placeholder={m.bank_connections_search()}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoFocus
      />
      <LoadError queries={[banks]} className="not-last:mb-0" />
      {isLoading(banks) ? (
        <ListSkeleton rows={3} />
      ) : banks.data === undefined ? null : found.length === 0 ? (
        <p className="text-sm text-muted-foreground">{m.bank_connections_no_banks()}</p>
      ) : (
        <ul className={rowsClass}>
          {found.map((bank) => (
            <li key={`${bank.country}-${bank.name}`}>
              <button
                type="button"
                disabled={start.isPending}
                onClick={() => start.mutate({ aspspName: bank.name, country: bank.country })}
                className="group flex w-full items-baseline justify-between gap-4 py-4 text-left"
              >
                <span className="text-ink transition-transform duration-500 group-hover:translate-x-1">
                  {bank.name}
                </span>
                <span className="label-mono text-muted-foreground">
                  {m.bank_connections_consent_days({ days: bank.maxConsentDays })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Accounts → bank connections (S11): connecting a bank, saying what it shared, and mapping each of
 * its accounts to a product. Settings holds the credentials and links here.
 */
export function BankConnectionsSection({ result }: { result?: 'connected' | 'error' }) {
  const credentials = useBankCredentials();
  const connections = useBankConnections();
  const settings = useSettings();
  const country = settings.data?.country ?? 'ES';
  const navigate = useNavigate();

  // The callback leaves its result in the URL: announce it once, then take it away so a reload and a
  // shared address do not repeat a notice about something that already happened.
  useEffect(() => {
    if (!result) return;
    if (result === 'error') toast.error(m.bank_connections_error());
    else toast.success(m.bank_connections_connected());
    void navigate({
      to: '/accounts',
      search: (previous) => ({ ...previous, bankSync: undefined }),
      replace: true,
      resetScroll: false,
    });
  }, [result, navigate]);

  if (isLoading(connections) || isLoading(credentials)) return <ListSkeleton rows={3} />;

  return (
    <Section
      label={m.bank_connections_title()}
      action={
        credentials.data?.configured ? (
          <DialogPanel
            trigger={<Button variant="outline">{m.bank_connections_connect()}</Button>}
            title={m.bank_connections_picker_title()}
          >
            {() => <BankPicker country={country} />}
          </DialogPanel>
        ) : undefined
      }
    >
      <div className="grid gap-6">
        {credentials.data && !credentials.data.configured && (
          <p className="text-sm text-muted-foreground">
            {m.bank_connections_no_credentials()}{' '}
            <Button variant="link" asChild>
              <Link to="/settings">{m.bank_connections_setup()}</Link>
            </Button>
          </p>
        )}
        <p className="text-sm text-muted-foreground">{m.bank_connections_shared_note()}</p>
        <LoadError queries={[connections, credentials]} className="not-last:mb-0" />
        {connections.data === undefined ? null : connections.data.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.bank_connections_empty()}</EmptyTitle>
              <EmptyDescription>{m.bank_connections_hint()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid">
            {connections.data.map((connection) => (
              <ConnectionBlock key={connection.id} connection={connection} />
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}
