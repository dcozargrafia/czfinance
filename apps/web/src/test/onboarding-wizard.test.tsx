import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingWizard } from '#/features/onboarding/onboarding-wizard';
import { m } from '#/shared/i18n';
import { calls, resetApi } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'u1' } }, isPending: false }) },
}));
vi.mock('@tanstack/react-router', () => ({ Navigate: () => null, useNavigate: () => vi.fn() }));
// The wizard's logic is under test, not the combobox: a plain input that speaks codes.
vi.mock('@dqfinance/ui/code-combobox', () => ({
  CodeCombobox: (props: { id: string; value: string; onValueChange: (code: string) => void }) => (
    <input id={props.id} value={props.value} onChange={(event) => props.onValueChange(event.target.value)} />
  ),
}));

const user = userEvent.setup();

function renderWizard(language: string) {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OnboardingWizard />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => user.click(button(name));
const primary = () => screen.getByLabelText<HTMLInputElement>(m.label_primary_currency());

async function pick(label: string, code: string) {
  await user.clear(screen.getByLabelText(label));
  await user.click(screen.getByLabelText(label));
  await user.paste(code);
}

async function changeCountry(code: string) {
  await press(m.action_back());
  await pick(m.label_country(), code);
  await press(m.action_next());
}

async function submitted() {
  await press(m.action_finish());
  await waitFor(() => expect(calls).toHaveLength(1));
  return (calls[0]?.args[0] as { json: unknown }).json;
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the primary currency the wizard proposes', () => {
  it.each([
    ['es-ES', 'ES', 'EUR'],
    ['es-CO', 'CO', 'COP'],
  ])('is the one of the detected country (%s)', async (language, country, currency) => {
    renderWizard(language);
    await press(m.action_next());
    expect(primary().value).toBe(currency);
    expect(await submitted()).toMatchObject({ country, primaryCurrency: currency, currencies: [] });
  });

  it('follows a change of country while the user has chosen none', async () => {
    renderWizard('es-ES');
    await press(m.action_next());
    await changeCountry('CO');
    expect(primary().value).toBe('COP');
  });

  it('keeps the currency the user chose when the country changes', async () => {
    renderWizard('es-ES');
    await press(m.action_next());
    await pick(m.label_primary_currency(), 'GBP');
    await changeCountry('CO');
    expect(await submitted()).toMatchObject({ country: 'CO', primaryCurrency: 'GBP' });
  });

  it('is empty without a detected country, and follows the one the user picks', async () => {
    renderWizard('es-419');
    expect(button(m.action_next()).disabled).toBe(true);
    await pick(m.label_country(), 'CO');
    await press(m.action_next());
    expect(primary().value).toBe('COP');
  });

  it('is left to choose, and required, for a country without a known currency', async () => {
    renderWizard('en-AQ');
    await press(m.action_next());
    expect(primary().value).toBe('');
    expect(button(m.action_finish()).disabled).toBe(true);
    await pick(m.label_primary_currency(), 'USD');
    expect(await submitted()).toMatchObject({ country: 'AQ', primaryCurrency: 'USD' });
  });

  it('leaves the other currencies when a change of country makes one of them the primary', async () => {
    renderWizard('es-ES');
    await press(m.action_next());
    await press(m.onboarding_add_currency());
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await changeCountry('US');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(await submitted()).toMatchObject({ primaryCurrency: 'USD', currencies: [] });
  });
});
