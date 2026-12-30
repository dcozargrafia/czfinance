import { createFileRoute } from '@tanstack/react-router';
import { InboxNotice } from '#/features/bank-sync/inbox-notice';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { parseTransactionsSearch } from '#/features/transactions/transactions-search';

export const Route = createFileRoute('/_app/transactions')({
  // The filters live in the URL: a reload keeps them, and a link can preselect them.
  validateSearch: parseTransactionsSearch,
  // Joined here because bank-sync already imports from transactions: an import back would be a cycle.
  component: () => <TransactionsPage notice={<InboxNotice />} />,
});
