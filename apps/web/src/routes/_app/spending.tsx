import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';

// The month lives in the URL so back/forward and links keep it; absent means the current month.
const spendingSearch = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute('/_app/spending')({
  validateSearch: (search) => spendingSearch.parse(search),
  component: CategorySpendingPage,
});
