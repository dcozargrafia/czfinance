import { createFileRoute } from '@tanstack/react-router';
import { AdminPage } from '#/features/admin/admin-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/admin')({
  head: pageTitle(m.admin_title),
  component: AdminPage,
});
