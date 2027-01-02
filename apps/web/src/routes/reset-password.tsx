import { createFileRoute } from '@tanstack/react-router';
import { FocusLayout } from '#/shared/ui/focus-layout';
import { ResetPasswordForm } from '#/features/auth/reset-password-form';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

// The router reads a numeric query value as a number; the API wants the raw text.
const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

// The reset link lands here with `?token=`, or with `?error=` when the link expired.
export const Route = createFileRoute('/reset-password')({
  validateSearch: (search) => ({ token: text(search.token), error: text(search.error) }),
  ssr: false,
  head: pageTitle(m.auth_reset_password_title),
  component: () => (
    <FocusLayout>
      <ResetPasswordForm />
    </FocusLayout>
  ),
});
