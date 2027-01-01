import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from '#/features/auth/sign-in-form';
import { m } from '#/shared/i18n';

const auth = vi.hoisted(() => ({ signIn: vi.fn(), refetch: vi.fn(), navigate: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => auth.navigate }));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { useSession: () => ({ refetch: auth.refetch }), signIn: { email: auth.signIn } },
  isOAuthFlow: () => false,
}));
vi.mock('#/features/auth/auth-config-api', () => ({
  signUpOffered: () => false,
  useAuthConfig: () => ({ data: undefined }),
}));
vi.mock('#/features/auth/locale-switch', () => ({ LocaleSwitch: () => null }));

const passwordField = () => screen.getByLabelText(m.label_password()) as HTMLInputElement;

function signInWith(password: string) {
  render(<SignInForm />);
  fireEvent.change(screen.getByLabelText(m.label_email()), { target: { value: 'ana@example.com' } });
  fireEvent.change(passwordField(), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: m.auth_submit_sign_in() }));
}

describe('sign-in form', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('takes a password in use that is shorter than the minimum for new ones', async () => {
    auth.signIn.mockResolvedValue({ error: null });
    signInWith('eight888');

    await waitFor(() => expect(auth.navigate).toHaveBeenCalledWith({ to: '/overview' }));
    expect(auth.signIn).toHaveBeenCalledWith({ email: 'ana@example.com', password: 'eight888' });
    expect(passwordField().hasAttribute('minlength')).toBe(false);
  });

  it('shows the limit per IP in the language of the app', async () => {
    auth.signIn.mockResolvedValue({ error: { status: 429, message: 'Too many requests. Please try again later.' } });
    signInWith('eight888');

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(m.error_rate_limited()));
  });
});
