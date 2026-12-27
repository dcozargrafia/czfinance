import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { computeBalancesAt } from './compute-balances';
import { balanceHistoryInput, getBalanceHistory, toHistoryView } from './get-balance-history';
import { getLedger, toBalancesView } from './get-balances';

export const balanceTools = [
  toolDefinition({
    name: 'list_accounts',
    description:
      'List the money sources with their ids: products, cash wallets, debit cards, credit cards. Use { type, id } as the source in other tools.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => {
    const ledger = await getLedger(ctx.context.db, ctx.context.userId);
    const balances = toBalancesView(computeBalancesAt({ ...ledger, at: new Date() }));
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
      })),
    );
    return {
      accounts: balances.accounts.map(({ ref, ...a }) => ({ source: ref, ...a })),
      debitCards,
      creditCards: balances.creditCards.map(({ ref, ...c }) => ({ source: ref, ...c })),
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
