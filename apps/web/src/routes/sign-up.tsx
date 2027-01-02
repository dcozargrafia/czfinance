import { createFileRoute } from '@tanstack/react-router';
import { FocusLayout } from '#/shared/ui/focus-layout';
import { SignUpForm } from '#/features/auth/sign-up-form';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/sign-up')({
  ssr: false,
  head: pageTitle(m.auth_sign_up_title),
  component: () => (
    <FocusLayout>
      <SignUpForm />
    </FocusLayout>
  ),
});
