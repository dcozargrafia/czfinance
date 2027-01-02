import { createFileRoute, notFound } from '@tanstack/react-router';
import { SourcePage } from '#/features/balances/source-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

const types = ['product', 'cash_wallet', 'card'] as const;

export const Route = createFileRoute('/_app/accounts_/$type/$id')({
  params: {
    parse: ({ type, id }) => {
      if (!types.includes(type as (typeof types)[number])) throw notFound();
      return { type: type as (typeof types)[number], id };
    },
  },
  head: pageTitle(m.accounts_title),
  component: SourceRoute,
});

function SourceRoute() {
  const { type, id } = Route.useParams();
  return <SourcePage key={`${type}:${id}`} type={type} id={id} />;
}
