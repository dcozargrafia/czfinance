import { createFileRoute, redirect } from '@tanstack/react-router';

// The budgets live on the spending page (#187); an old link or bookmark still arrives.
export const Route = createFileRoute('/_app/budgets')({
  beforeLoad: () => {
    throw redirect({ to: '/spending', replace: true });
  },
});
