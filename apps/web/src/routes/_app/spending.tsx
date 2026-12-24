import { createFileRoute } from '@tanstack/react-router';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import { spendingSearch } from '#/features/spending/spending-search';

export const Route = createFileRoute('/_app/spending')({
  validateSearch: (search) => spendingSearch.parse(search),
  component: CategorySpendingPage,
});
