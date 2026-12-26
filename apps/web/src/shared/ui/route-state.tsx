import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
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

/** A page that threw while rendering: the message if it has one, `role="alert"` per docs/design.md. */
export function ErrorState({ error, reset }: ErrorComponentProps) {
  return (
    <main className="container-page py-20">
      <Empty role="alert">
        <EmptyHeader>
          <EmptyTitle>{m.route_error_title()}</EmptyTitle>
          <EmptyDescription>{error instanceof Error ? error.message : m.error_generic()}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" onClick={reset}>
            {m.action_retry()}
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
