import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { AccountsPage } from '#/features/balances/accounts-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

// The bank callback redirects here with how the authorization ended; nothing else travels in the URL.
const accountsSearch = z.object({
  bankSync: z.enum(['connected', 'error']).optional().catch(undefined),
});

export const Route = createFileRoute('/_app/accounts')({
  validateSearch: (search) => accountsSearch.parse(search),
  head: pageTitle(m.accounts_title),
  component: AccountsPage,
});
