import { createFileRoute } from '@tanstack/react-router';
import { InboxPage } from '#/features/bank-sync/inbox-page';

export const Route = createFileRoute('/_app/inbox')({
  component: InboxPage,
});
