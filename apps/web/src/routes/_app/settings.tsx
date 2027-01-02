import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '#/features/settings/settings-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/settings')({
  head: pageTitle(m.settings_title),
  component: SettingsPage,
});
