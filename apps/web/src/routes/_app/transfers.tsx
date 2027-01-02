import { createFileRoute } from '@tanstack/react-router';
import { TransfersPage } from '#/features/transfers/transfers-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/transfers')({
  head: pageTitle(m.transfers_title),
  component: TransfersPage,
});
