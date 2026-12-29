import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { sourceKey } from '../../shared/source-key';
import { computeBalancesAt } from './compute-balances';
import { balanceHistoryInput, getBalanceHistory, toHistoryView } from './get-balance-history';
import { getLedger, toBalancesView } from './get-balances';

export const balanceTools = [
  toolDefinition({
    name: 'list_accounts',
    description:
      'List the money sources with their ids: products, cash wallets, debit cards, credit cards. Use { type, id } as the source in other tools. One with closedAt takes no movements; the user reopens it in the web app.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => {
    const ledger = await getLedger(ctx.context.db, ctx.context.userId);
    const balances = toBalancesView(computeBalancesAt({ ...ledger, at: new Date() }));
    // Only on a closed one: every open source would pay for a null in each answer.
    const closedAt = new Map<string, string>();
    const keepClosed = (type: 'product' | 'cash_wallet' | 'card', rows: { id: string; closedAt: Date | null }[]) => {
      for (const row of rows)
        if (row.closedAt) closedAt.set(sourceKey({ type, id: row.id }), row.closedAt.toISOString());
    };
    keepClosed('product', ledger.products);
    keepClosed('cash_wallet', ledger.cashWallets);
    keepClosed('card', ledger.cards);
    const closed = (ref: { type: 'product' | 'cash_wallet' | 'card'; id: string }) => {
      const at = closedAt.get(sourceKey(ref));
      return at ? { closedAt: at } : {};
    };
    const products = ledger.products
      .filter((p) => p.inAccountTree)
      .sort(
        (a, b) =>
          a.bankCreatedAt.getTime() - b.bankCreatedAt.getTime() ||
          a.bankRowId - b.bankRowId ||
          a.accountCreatedAt.getTime() - b.accountCreatedAt.getTime() ||
          a.accountRowId - b.accountRowId ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.rowId - b.rowId,
      );
    const cardsByProduct = new Map<string, (typeof ledger.cards)[number][]>();
    for (const c of ledger.cards
      .filter((c) => c.kind === 'debit')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.rowId - b.rowId)) {
      const list = cardsByProduct.get(c.productId) ?? [];
      list.push(c);
      cardsByProduct.set(c.productId, list);
    }
    const debitCards = products.flatMap((p) =>
      (cardsByProduct.get(p.id) ?? []).map((c) => ({
        source: { type: 'card' as const, id: c.id },
        name: c.name,
        currency: c.currency,
        spendsFrom: p.name,
        ...closed({ type: 'card', id: c.id }),
      })),
    );
    return {
      accounts: balances.accounts.map(({ ref, ...a }) => ({ source: ref, ...a, ...closed(ref) })),
      debitCards,
      creditCards: balances.creditCards.map(({ ref, ...c }) => ({ source: ref, ...c, ...closed(ref) })),
      inTransit: balances.inTransit,
    };
  }),

  toolDefinition({
    name: 'get_balance_history',
    description:
      'Month-end assets and card debt per currency over the last N months, ending with the current month. sourceType and sourceId follow one source (a card reports its debt).',
    inputSchema: balanceHistoryInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    points: toHistoryView(await getBalanceHistory(ctx.context.db, ctx.context.userId, input)),
  })),
] as const;
