import type { ReactNode } from 'react';
import { cn } from 'cn';
import { OctagonX, TriangleAlert } from 'lucide-react';
import { StatusDot } from '#ui/status-dot';

const MARKS = {
  on: { icon: <StatusDot />, tone: 'text-muted-foreground' },
  pending: { icon: <StatusDot pending />, tone: 'text-muted-foreground' },
  off: { icon: null, tone: 'text-muted-foreground' },
  warning: { icon: <TriangleAlert aria-hidden className="size-3 shrink-0" />, tone: 'text-warning' },
  error: { icon: <OctagonX aria-hidden className="size-3 shrink-0" />, tone: 'text-destructive' },
};

/**
 * The state of a thing, as its text and the mark of its kind: `on` is in force or happening now, `pending`
 * has not happened yet, `off` is over or switched off, `warning` and `error` are problems. Never a border:
 * it sits inside a row.
 */
export function Status({
  kind,
  className,
  children,
}: {
  kind: keyof typeof MARKS;
  className?: string;
  children: ReactNode;
}) {
  const { icon, tone } = MARKS[kind];
  return (
    <span
      data-slot="status"
      data-kind={kind}
      className={cn('label-mono inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap', tone, className)}
    >
      {icon}
      {/* The text sets the baseline: without it, the row would line up with the bottom of the mark. */}
      <span className="self-baseline">{children}</span>
    </span>
  );
}
