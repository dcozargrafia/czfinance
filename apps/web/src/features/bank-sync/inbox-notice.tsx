import { Link } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { useInboxCount } from './inbox-api';

/** How many movements wait for review, as the way to them. Nothing while none does, or the count is unknown. */
export function InboxNotice() {
  const inbox = useInboxCount();
  const pending = inbox.data?.pending ?? 0;
  return pending > 0 ? (
    <p>
      <Link to="/inbox" className="label-mono link-draw text-ink">
        {m.inbox_count({ count: pending })}
      </Link>
    </p>
  ) : null;
}
