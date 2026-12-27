import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { InboxNotice } from '#/features/bank-sync/inbox-notice';
import { TransactionsPage } from '#/features/transactions/transactions-page';

// The filters live in the URL: a reload keeps them, and a link can preselect a source.
const transactionsSearch = z.object({
  type: z.enum(['all', 'expense', 'income']).optional().catch('all'),
  source: z.string().optional().catch(''),
  from: z.string().optional().catch(''),
  to: z.string().optional().catch(''),
  // The words to look for in the title, the description and the category.
  q: z.string().optional().catch(''),
  // A category's row in the spending page links here to see its expenses.
  categoryId: z.string().optional().catch(''),
});

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search) => transactionsSearch.parse(search),
  // Joined here because bank-sync already imports from transactions: an import back would be a cycle.
  component: () => <TransactionsPage notice={<InboxNotice />} />,
});
