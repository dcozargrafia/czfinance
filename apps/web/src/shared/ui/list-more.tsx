import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { m } from '#/shared/i18n';
import { LoadError } from './load-error';

type Pages = Parameters<typeof LoadError>[0]['queries'][number] &
  Pick<UseInfiniteQueryResult, 'fetchNextPage' | 'hasNextPage' | 'isFetchingNextPage'>;

/**
 * The end of a list read page by page: says that rows are missing, and brings the next ones. A failed
 * read shows here, under the rows already loaded, and never in their place.
 */
export function ListMore({ query, shown }: { query: Pages; shown: number }) {
  if (!query.hasNextPage && !query.error) return null;
  return (
    <div className="grid justify-items-start gap-3">
      <LoadError queries={[query]} className="not-last:mb-0" />
      {query.hasNextPage && (
        <SeeMore
          shown={shown}
          // Asking for a page cancels a refresh in progress and would leave the loaded rows stale.
          disabled={query.isFetching}
          loading={query.isFetchingNextPage}
          onMore={() => void query.fetchNextPage()}
        />
      )}
    </div>
  );
}

/** The words and the button on their own, for a list whose rows are all in the browser already. */
export function SeeMore({
  shown,
  disabled,
  loading,
  onMore,
}: {
  shown: number;
  disabled?: boolean;
  loading?: boolean;
  onMore: () => void;
}) {
  return (
    <>
      <p role="status" className="label-mono text-muted-foreground">
        {m.list_more_shown({ count: shown })}
      </p>
      <Button variant="outline" disabled={disabled} onClick={onMore}>
        {loading && <Spinner data-icon="inline-start" />}
        {m.action_see_more()}
      </Button>
    </>
  );
}
