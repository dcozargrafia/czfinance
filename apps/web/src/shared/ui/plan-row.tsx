import type { ReactNode } from 'react';

/**
 * One row of the monthly plan: a recurring expense, a recurring transfer or an expected income. The
 * actions take a line of their own and wrap, so a long amount never pushes one off a phone's screen.
 */
export function PlanRow({
  title,
  badges,
  amount,
  detail,
  children,
  actions,
}: {
  title: string;
  badges: ReactNode;
  amount: string;
  detail: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className="grid gap-1 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex min-w-0 flex-wrap items-center gap-2 text-ink">
          <span className="min-w-0 break-words">{title}</span>
          {badges}
        </p>
        <span className="shrink-0 font-medium text-ink tabular-nums">{amount}</span>
      </div>
      <p className="label-mono text-muted-foreground">{detail}</p>
      {children}
      {/* The last button's padding hangs outside, so its text ends where the amount does. */}
      <div className="-mr-3 flex flex-wrap justify-end">{actions}</div>
    </li>
  );
}
