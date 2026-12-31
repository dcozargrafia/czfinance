import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SettingsPage } from '#/features/settings/settings-page';
import { m } from '#/shared/i18n';
import { resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));
// Only the page's foot is under test: the sections have their own tests and their own data.
vi.mock('#/features/settings/sections/preferences-section', () => ({ PreferencesSection: () => null }));
vi.mock('#/features/settings/sections/currencies-section', () => ({ CurrenciesSection: () => null }));
vi.mock('#/features/settings/sections/categories-section', () => ({ CategoriesSection: () => null }));
vi.mock('#/features/settings/push-section', () => ({ PushSection: () => null }));
vi.mock('#/features/settings/password-section', () => ({ PasswordSection: () => null }));
vi.mock('#/features/settings/webhooks-block', () => ({ WebhooksBlock: () => null }));
vi.mock('#/features/settings/bank-sync-section', () => ({ BankSyncSection: () => null }));
vi.mock('#/features/settings/sections/session-section', () => ({ SessionSection: () => null }));
vi.mock('#/features/settings/sections/account-data-section', () => ({ AccountDataSection: () => null }));

beforeEach(() => resetApi());
afterEach(() => cleanup());

it('Settings shows the version of the release', async () => {
  respond('settings.$get', { settings: { timezone: 'Europe/Madrid', primaryCurrency: 'EUR', currencies: ['EUR'] } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPage />
    </QueryClientProvider>,
  );

  // The root manifest, not the one the page reads: `version:bump` keeps them equal.
  const { version } = JSON.parse(readFileSync('../../package.json', 'utf8')) as { version: string };
  expect(await screen.findByText(m.settings_version({ version }))).toBeTruthy();
});
