import { Link } from '@tanstack/react-router'
import { m } from '#/shared/i18n'

/** "Ver todo →" beside a section label. */
export function ViewAll({
  to,
  search,
}: {
  to: '/accounts' | '/transactions' | '/recurring'
  search?: { source?: string }
}) {
  return (
    <Link to={to} search={search} className="label-mono group text-ink">
      <span className="link-draw">{m.action_view_all()}</span>
      <span aria-hidden className="ml-2 inline-block transition-transform duration-500 group-hover:translate-x-1">
        →
      </span>
    </Link>
  )
}
