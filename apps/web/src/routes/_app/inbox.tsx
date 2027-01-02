import { createFileRoute } from '@tanstack/react-router';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/inbox')({
  head: pageTitle(m.inbox_title),
  component: InboxPage,
});
