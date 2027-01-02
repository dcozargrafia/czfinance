import { createFileRoute, useSearch } from '@tanstack/react-router';
import { z } from 'zod';
import { FocusLayout } from '#/shared/ui/focus-layout';
import { SignInForm } from '#/features/auth/sign-in-form';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

// The router reads a numeric query value as a number; validation wants raw text.
const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

const signInSearch = z.object({
  deleted: z.literal('1').optional().catch(undefined),
});

/** Sign in, with a notice when the account was just deleted. */
export function SignInPage() {
  const { deleted } = useSearch({ from: '/sign-in' });
  return (
    // The panel title carries the logo here, so the corner one would repeat it.
    <FocusLayout logo={false}>
      <div className="grid gap-4">
        {deleted === '1' && (
          <p role="status" className="border border-line bg-raised px-6 py-4 text-sm text-soft sm:px-8">
            {m.auth_account_deleted()}
          </p>
        )}
        <SignInForm />
      </div>
    </FocusLayout>
  );
}

// Also the OAuth loginPage for MCP clients (see apps/api features/auth/auth.ts).
export const Route = createFileRoute('/sign-in')({
  validateSearch: (search) => signInSearch.parse({ deleted: text(search.deleted) }),
  ssr: false,
  head: pageTitle(m.auth_sign_in_page_title),
  component: SignInPage,
});
