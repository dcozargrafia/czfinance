import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { m } from '#/shared/i18n';
import { SignInPage } from '#/routes/sign-in';

const search = vi.hoisted(() => ({ params: {} as { deleted?: '1' } }));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useSearch: () => search.params,
}));
// The form is not the subject here: the route's notice above it is.
vi.mock('#/features/auth/sign-in-form', () => ({ SignInForm: () => null }));

describe('sign-in after deleting the account', () => {
  afterEach(() => {
    cleanup();
    search.params = {};
  });

  it('shows the deleted notice after landing with ?deleted=1', () => {
    search.params = { deleted: '1' };
    render(<SignInPage />);

    expect(screen.getByRole('status').textContent).toBe(m.auth_account_deleted());
  });

  it('shows no notice without the query', () => {
    render(<SignInPage />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});
