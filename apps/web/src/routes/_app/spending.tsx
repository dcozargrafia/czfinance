import { createFileRoute } from '@tanstack/react-router';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import { spendingSearch } from '#/features/spending/spending-search';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/_app/spending')({
  validateSearch: (search) => spendingSearch.parse(search),
  head: pageTitle(m.nav_spending),
  component: CategorySpendingPage,
});
