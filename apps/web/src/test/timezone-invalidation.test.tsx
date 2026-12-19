import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesSection } from '#/features/settings/sections/preferences-section';
import { m } from '#/shared/i18n';
import { resetApi } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
// The language picker reloads the page; only the timezone invalidation is under test.
vi.mock('#/features/auth/locale-switch', () => ({ LocaleSwitch: () => null }));
// A plain select stands in for the Base UI combobox so the change is one event.
vi.mock('#/shared/ui/code-combobox', () => ({
  CodeCombobox: ({ id, onValueChange }: { id: string; onValueChange?: (code: string) => void }) => (
    <select id={id} aria-label={id} onChange={(event) => onValueChange?.(event.target.value)}>
      <option value="">pick</option>
      <option value="America/Bogota">America/Bogota</option>
    </select>
  ),
}));

const expectedKeys = [
  'transactions',
  'import-preview',
  'counterparties',
  'recurring-expenses',
  'budgets',
  'savings-goals',
  'expected-incomes',
  'safe-to-spend',
  'forecast',
];

describe('changing the timezone', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('invalidates every day-based cache so dates are re-read in the new zone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    render(
      <QueryClientProvider client={client}>
        <PreferencesSection timezone="America/Bogota" persistLocale={async () => {}} />
      </QueryClientProvider>,
    );

    await userEvent.selectOptions(screen.getByLabelText(m.label_timezone()), 'America/Bogota');

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    const invalidated = invalidate.mock.calls.map(([filters]) => String(filters?.queryKey?.[0]));
    for (const key of expectedKeys) expect(invalidated).toContain(key);
  });
});
