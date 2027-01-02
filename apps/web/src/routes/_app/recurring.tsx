import { createFileRoute } from '@tanstack/react-router';
import { RecurringPage } from '#/features/recurring-expenses/recurring-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/recurring')({
  head: pageTitle(m.recurring_title),
  component: RecurringPage,
});
