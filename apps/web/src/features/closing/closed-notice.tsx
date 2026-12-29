import { Link } from '@tanstack/react-router';
import type { SourceRef } from '#/features/accounts/sources';
import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { ReopenButton } from './reopen-button';

/** What a closed source's page says above its history: since when, and how to bring it back. */
export function ClosedNotice({
  source,
  name,
  closedAt,
  parent,
}: {
  source: SourceRef;
  name: string;
  closedAt: string;
  /** The account a card or a pocket belongs to: while it is closed, neither reopens alone. */
  parent?: { id: string; name: string; closedAt: string | null };
}) {
  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-y border-line py-4">
      <div className="grid gap-1">
        <p className="font-medium text-ink">{m.closing_closed_on({ date: formatDate(closedAt) })}</p>
        <p className="text-sm text-muted-foreground">{m.closing_page_note()}</p>
      </div>
      {parent?.closedAt ? (
        <Link
          to="/accounts/$type/$id"
          params={{ type: 'product', id: parent.id }}
          className="label-mono text-muted-foreground hover:text-ink"
        >
          {m.closing_reopen_parent({ name: parent.name })} →
        </Link>
      ) : (
        <ReopenButton source={source} name={name} />
      )}
    </div>
  );
}
