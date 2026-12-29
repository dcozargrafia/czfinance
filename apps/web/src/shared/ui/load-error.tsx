import { useId, useLayoutEffect, useRef, useState } from 'react';
import { cn } from 'cn';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { m } from '#/shared/i18n';
import { loadFailureText } from '#/shared/load-failure';
import { hasFailed } from '#/shared/load-state';

type Query = Parameters<typeof hasFailed>[0] & {
  error: Error | null;
  errorUpdatedAt: number;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
  /** A list read page by page asks again only for the page that failed. */
  isFetchNextPageError?: boolean;
  fetchNextPage?: () => Promise<unknown>;
};

const retry = (query: Query) =>
  query.isFetchNextPageError && query.fetchNextPage ? query.fetchNextPage() : query.refetch();

/** Where the keyboard goes when the button leaves: the block that just loaded, by its name. */
function focusLoaded(section: HTMLElement | null) {
  const target = section?.isConnected
    ? section.hasAttribute('aria-label')
      ? section
      : section.querySelector<HTMLElement>('h2')
    : document.querySelector<HTMLElement>('main h1');
  if (!target) return;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function RetryButton({
  isRetrying,
  describedBy,
  keepsPlace,
  onRetry,
}: {
  isRetrying: boolean;
  describedBy?: string;
  keepsPlace: boolean;
  onRetry: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  // Success removes the button from under the keyboard. The next page of a list is the exception:
  // its rows come right before the button, and the browser goes on from there by itself.
  useLayoutEffect(() => {
    const button = ref.current;
    if (keepsPlace) return;
    return () => {
      if (!button || document.activeElement !== button) return;
      const section = button.closest('section');
      queueMicrotask(() => focusLoaded(section));
    };
  }, [keepsPlace]);

  return (
    <Button
      ref={ref}
      variant="outline"
      size="sm"
      className="aria-disabled:opacity-50"
      // Not `disabled`: that would drop the focus, and with it the place of whoever uses a keyboard.
      aria-disabled={isRetrying}
      aria-describedby={describedBy}
      onClick={() => !isRetrying && onRetry()}
    >
      {isRetrying && <Spinner data-icon="inline-start" />}
      {isRetrying ? m.action_retrying() : m.action_retry()}
    </Button>
  );
}

/**
 * What failed to load in a section, and the way to ask for it again. It takes every query the section
 * reads, shows nothing while none has failed, and retries only the failed ones. Rows already loaded
 * stay: the section draws them under it.
 */
export function LoadError({ queries, className }: { queries: Query[]; className?: string }) {
  const messageId = useId();
  const failed = queries.filter(hasFailed);
  const error = failed.find((query) => query.error)?.error ?? null;
  // A retry clears the error of a query with no data; its words stay until the answer comes.
  const [lastError, setLastError] = useState(error);
  if (error && error !== lastError) setLastError(error);
  const shownError = error ?? lastError;
  const isRetrying = failed.some((query) => query.isFetching);

  if (failed.length === 0) return null;
  return (
    <div className={cn('grid justify-items-start gap-3 not-last:mb-5', className)}>
      {shownError && (
        // A new failure is a new node, so a screen reader says it again even with the same words.
        <p
          key={Math.max(...failed.map((query) => query.errorUpdatedAt))}
          id={messageId}
          role="alert"
          className="text-sm text-destructive"
        >
          {loadFailureText(shownError)}
        </p>
      )}
      <RetryButton
        isRetrying={isRetrying}
        describedBy={shownError ? messageId : undefined}
        keepsPlace={failed.every((query) => query.isFetchNextPageError)}
        onRetry={() => failed.forEach((query) => void retry(query))}
      />
      <span role="status" className="sr-only">
        {isRetrying && m.action_retrying()}
      </span>
    </div>
  );
}
