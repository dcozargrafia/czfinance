import { createFileRoute } from '@tanstack/react-router';
import { OverviewPage } from '#/features/balances/overview-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/overview')({
  head: pageTitle(m.overview_title),
  component: OverviewPage,
});
