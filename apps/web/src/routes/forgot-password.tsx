import { createFileRoute } from '@tanstack/react-router';
import { FocusLayout } from '#/shared/ui/focus-layout';
import { ForgotPasswordForm } from '#/features/auth/forgot-password-form';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/forgot-password')({
  ssr: false,
  head: pageTitle(m.auth_forgot_password_title),
  component: () => (
    <FocusLayout>
      <ForgotPasswordForm />
    </FocusLayout>
  ),
});
