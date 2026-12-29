import { Link } from '@tanstack/react-router';
import type * as React from 'react';
import type { SourceRef } from './sources';

// Full width on mobile so the actions wrap below; beside them from sm up.
const lineClass = 'flex min-w-0 basis-full items-baseline justify-between gap-4 sm:basis-0 sm:flex-1';

/** A row that opens the source's detail page; the actions beside it stay outside the link. */
export function SourceLine({
  to,
  name,
  badges,
  amount,
  sub,
  actions,
  nested = false,
}: {
  to?: SourceRef;
  name: React.ReactNode;
  badges: React.ReactNode;
  amount?: string;
  /** A mono line under the amount, like the total a product holds with its pockets. */
  sub?: string;
  actions?: React.ReactNode;
  nested?: boolean;
}) {
  const body = (
    <>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="wrap-anywhere text-ink transition-transform duration-500 group-hover:translate-x-1">
          {nested && (
            <span aria-hidden className="mr-2 text-faint">
              ↳
            </span>
          )}
          {name}
        </span>
        {badges}
      </span>
      {amount && (
        <div className="flex w-full flex-col items-end gap-1 sm:w-auto sm:shrink-0">
          <span className="font-medium text-ink tabular-nums">{amount}</span>
          {sub && <span className="label-mono text-muted-foreground tabular-nums">{sub}</span>}
        </div>
      )}
    </>
  );
  return (
    <li className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 ${nested ? 'pl-5' : ''}`}>
      {to ? (
        <Link to="/accounts/$type/$id" params={to} className={`group ${lineClass}`}>
          {body}
        </Link>
      ) : (
        <div className={lineClass}>{body}</div>
      )}
      {actions && <div className="flex items-center gap-4">{actions}</div>}
    </li>
  );
}
