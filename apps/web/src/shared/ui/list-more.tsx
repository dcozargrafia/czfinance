import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { m } from '#/shared/i18n';

type Pages = Pick<
  UseInfiniteQueryResult,
  'error' | 'fetchNextPage' | 'hasNextPage' | 'isFetching' | 'isFetchingNextPage'
>;

/**
 * The end of a list read page by page: says that rows are missing, and brings the next ones. A failed
 * read shows here, under the rows already loaded, and never in their place.
 */
export function ListMore({ query, shown }: { query: Pages; shown: number }) {
  if (!query.hasNextPage && !query.error) return null;
  return (
    <div className="grid justify-items-start gap-3">
      {query.error && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {query.hasNextPage && (
        <>
          <p role="status" className="label-mono text-muted-foreground">
            {m.list_more_shown({ count: shown })}
          </p>
          <Button
            variant="outline"
            // Asking for a page cancels a refresh in progress and would leave the loaded rows stale.
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage && <Spinner data-icon="inline-start" />}
            {m.action_see_more()}
          </Button>
        </>
      )}
    </div>
  );
}
