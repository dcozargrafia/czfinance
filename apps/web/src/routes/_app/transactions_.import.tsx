import { createFileRoute } from '@tanstack/react-router';
import { ImportPage } from '#/features/transactions/import-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/transactions_/import')({
  head: pageTitle(m.import_title),
  component: ImportPage,
});
