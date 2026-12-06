import { toolDefinition } from '@tanstack/ai'
import type { McpContext } from '../mcp/mcp-context'
import { schedulePush } from '../push/send-push'
import { createTransaction, createTransactionInput } from './create-transaction'
import { deleteTransaction, deleteTransactionInput } from './delete-transaction'
import { importTransactions, importTransactionsInput } from './import-transactions'
import { listTransactions, listTransactionsInput } from './list-transactions'
import { searchTransactions, searchTransactionsInput } from './search-transactions'
import { summarizeTransactions, summarizeTransactionsInput } from './summarize-transactions'
import { updateTransaction, updateTransactionToolInput } from './update-transaction'

// ctx.context.userId comes from the verified OAuth token (sub claim), never from tool input.
export const transactionTools = [
  toolDefinition({
    name: 'create_transaction',
    description:
      "Record an income or expense on one of the user's sources. Not for moving money between their own sources: use create_transfer.",
    inputSchema: createTransactionInput,
  }).server<McpContext>(async (input, ctx) => {
    const { db, userId, locale, push, waitUntil } = ctx.context
    const created = await createTransaction(db, userId, input)
    await schedulePush(waitUntil, db, userId, locale, push, created.type)
    return created
  }),

  toolDefinition({
    name: 'import_transactions',
    description:
      'Record many movements of one source from a statement. Parse the PDF, screenshot or video yourself, one row per movement; omit categoryId when unsure. A row is skipped only when it matches a recorded movement (same source, type, amount, day, and a title or description both carry); a row that only looks like one is imported and marked as a possible duplicate. Call with dryRun true, show the user the preview, then dryRun false after they agree.',
    inputSchema: importTransactionsInput,
  }).server<McpContext>(async (input, ctx) => {
    const { db, userId, locale, push, waitUntil } = ctx.context
    const imported = await importTransactions(db, userId, locale, input)
    if (imported.created > 0) {
      await schedulePush(waitUntil, db, userId, locale, push, 'import')
    }
    return imported
  }),

  toolDefinition({
    name: 'list_transactions',
    description:
      "List the user's income and expenses, newest first, with optional filters. q searches the title, the description and the category.",
    inputSchema: listTransactionsInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    transactions: await listTransactions(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  })),

  toolDefinition({
    name: 'search_transactions',
    description:
      "Find the user's movements by what they were: the title, the description or the category. Every word of the query must appear. Returns one line per movement, newest first; there is no lookup by id, so call list_transactions with the same filters to read one in full.",
    inputSchema: searchTransactionsInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    results: await searchTransactions(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  })),

  toolDefinition({
    name: 'summarize_transactions',
    description:
      'Total income and expense per currency for the same filters as list_transactions. Use it instead of paging through list_transactions.',
    inputSchema: summarizeTransactionsInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    summary: await summarizeTransactions(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  })),

  toolDefinition({
    name: 'update_transaction',
    description:
      'Change an income or expense: send only the fields to change; null clears the contact, the title or the description. Transfer movements cannot be changed.',
    inputSchema: updateTransactionToolInput,
  }).server<McpContext>(async ({ id, ...input }, ctx) => updateTransaction(ctx.context.db, ctx.context.userId, id, input)),

  toolDefinition({
    name: 'delete_transaction',
    description:
      'Delete an income or expense recorded by mistake. Confirm with the user first. Transfer movements cannot be deleted.',
    inputSchema: deleteTransactionInput,
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteTransaction(ctx.context.db, ctx.context.userId, input.id)),
] as const
