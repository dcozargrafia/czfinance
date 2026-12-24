import { Link } from '@tanstack/react-router';
import type { Period } from '#/features/spending/spending-search';
import { m } from '#/shared/i18n';

/** "Ver todo →" beside a section label. */
export function ViewAll({
  to,
  search,
  label,
}: {
  to: '/accounts' | '/transactions' | '/recurring' | '/spending';
  search?: { source?: string; months?: Period };
  /** The destination's own name when "View all" would not say where the link goes. */
  label?: string;
}) {
  return (
    <Link to={to} search={search} className="label-mono group relative text-ink">
      {/* The text is one short line: this widens what a finger can hit to 44px without moving the layout. */}
      <span aria-hidden className="absolute inset-x-0 -inset-y-3.5" />
      <span className="link-draw">{label ?? m.action_view_all()}</span>
      <span aria-hidden className="ml-2 inline-block transition-transform duration-500 group-hover:translate-x-1">
        →
      </span>
    </Link>
  );
}
