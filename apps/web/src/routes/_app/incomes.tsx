import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/incomes')({
  beforeLoad: () => {
    throw redirect({ to: '/recurring', hash: 'expected-incomes', replace: true });
  },
});
