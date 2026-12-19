import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { AccountsPage } from '#/features/accounts/accounts-page';

// The bank callback redirects here with how the authorization ended; nothing else travels in the URL.
const accountsSearch = z.object({
  bankSync: z.enum(['connected', 'error']).optional().catch(undefined),
});

export const Route = createFileRoute('/_app/accounts')({
  validateSearch: (search) => accountsSearch.parse(search),
  component: AccountsPage,
});
