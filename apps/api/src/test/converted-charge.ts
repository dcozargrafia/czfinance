import { createTestApp } from './app.ts';
import {
  BANK_KEY,
  connectCredentials,
  json,
  movementOf,
  seedConsent,
  seedProduct,
  seedSettings,
  stored,
  stubProvider,
  syncRows,
  transactionRows,
  transactionsPage,
} from './bank-sync-provider.ts';
import './ts-imports.ts';

const { syncBankAccounts } = await import('../features/bank-sync/sync-bank-accounts.ts');

const NOW = new Date('2026-11-30T13:17:00Z');

export type ListedTransfer = { id: string; bankCharges: { inbox: number; lost: number }; reopensDueOn: string | null };

/**
 * Ana with two banks that send the same charge on every sync, an expense on `account` (`ref-1`) and the
 * matching income on `savings` (`ref-2`), and the steps a charge goes through until it is a transfer.
 * `charge` changes what the bank says of the expense.
 */
export async function convertedChargeSetup(
  t: { after: (fn: () => void) => void },
  charge: Parameters<typeof movementOf>[0] = {},
) {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  seedProduct(app.sqlite, userId, 'account');
  seedProduct(app.sqlite, userId, 'savings');
  await connectCredentials(app.request, cookie);
  const provider = stubProvider((call) => {
    if (call.path === '/accounts/uid-account/transactions') return transactionsPage([movementOf(charge)]);
    if (call.path === '/accounts/uid-savings/transactions')
      return transactionsPage([movementOf({ entry_reference: 'ref-2', credit_debit_indicator: 'CRDT' })]);
    return json({}, 200);
  });
  t.after(provider.restore);

  const send = async (path: string, method = 'GET', body?: object) => {
    const init = body ? stored(cookie, body, method) : { method, headers: { cookie } };
    const res = await app.request(`/api${path}`, init);
    // Read as text first: an unhandled error is not JSON, and the status is what the test has to see.
    const text = await res.text();
    return { status: res.status, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
  };
  const connect = (product: 'account' | 'savings') =>
    seedConsent(app.sqlite, userId, { id: `bank-${product}`, aspspName: product }, [
      { hash: product, uid: `uid-${product}`, productId: product },
    ]);
  const sync = () => syncBankAccounts(app.db, userId, BANK_KEY, NOW);
  const inbox = async () =>
    (await send('/bank-sync/inbox')).body as {
      pending: number;
      groups: { rows: { id: string; duplicate: boolean }[] }[];
    };
  const steps = {
    connect,
    sync,
    inbox,
    disconnect: (product: 'account' | 'savings') => send(`/bank-sync/connections/bank-${product}`, 'DELETE'),
    pending: async () => (await inbox()).pending,
    row: (externalId = 'ref-1') => syncRows(app.sqlite).find((row) => row.external_id === externalId),
    accept: async (...externalIds: string[]) => {
      const rowIds = externalIds.map((id) => steps.row(id)!.id);
      return (await send('/bank-sync/inbox/accept', 'POST', { rowIds })).body;
    },
    dismiss: (externalId: string) => send('/bank-sync/inbox/dismiss', 'POST', { rowIds: [steps.row(externalId)!.id] }),
    movements: () => transactionRows(app.sqlite),
    movement: (externalId = 'ref-1') => steps.movements().find((row) => row.external_id === externalId)!,
    /** Turns the movement of `ref-1` into a transfer to `savings`, or merges it with the one of `ref-2`. */
    convert: async (merge = false): Promise<string> => {
      const other = merge
        ? { counterpartTransactionId: steps.movement('ref-2').id }
        : { otherSide: { type: 'product', id: 'savings' } };
      const res = await send('/transfers/convert', 'POST', { transactionId: steps.movement().id, ...other });
      return res.body.transferId;
    },
    transfers: async () => (await send('/transfers')).body as ListedTransfer[],
    remove: (id: string) => send(`/transfers/${id}`, 'DELETE'),
    undo: (id: string) => send(`/transfers/${id}/undo-conversion`, 'POST', {}),
  };
  connect('account');
  await sync();
  return { ...app, userId, cookie, send, ...steps };
}
