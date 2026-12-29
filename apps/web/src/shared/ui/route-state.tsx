import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { ApiError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';

/** An unknown URL: the honest state docs/design.md asks for instead of an empty document. */
export function NotFoundState() {
  return (
    <main className="container-page py-20">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{m.route_not_found_title()}</EmptyTitle>
          <EmptyDescription>{m.error_not_found()}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link to="/" className="label-mono link-draw text-ink">
            {m.route_not_found_action()}
          </Link>
        </EmptyContent>
      </Empty>
    </main>
  );
}

/**
 * A page that threw: the API's message, already translated, or a generic one in place of the browser's.
 * `role="alert"` per docs/design.md.
 */
export function ErrorState({ error }: ErrorComponentProps) {
  const router = useRouter();
  const [isRetrying, setIsRetrying] = useState(false);

  // Not the boundary's `reset`: that only draws the page again, and what failed may be the session
  // check that runs before it.
  async function retry() {
    setIsRetrying(true);
    await router.invalidate();
    setIsRetrying(false);
  }

  return (
    <main className="container-page py-20">
      <Empty role="alert">
        <EmptyHeader>
          <EmptyTitle>{m.route_error_title()}</EmptyTitle>
          <EmptyDescription>{error instanceof ApiError ? error.message : m.error_generic()}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            className="aria-disabled:opacity-50"
            aria-disabled={isRetrying}
            onClick={() => !isRetrying && void retry()}
          >
            {isRetrying && <Spinner data-icon="inline-start" />}
            {isRetrying ? m.action_retrying() : m.action_retry()}
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
