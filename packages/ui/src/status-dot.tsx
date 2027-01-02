import { cn } from 'cn';

/**
 * The mark of a state, always right before the text that names it: full for what is in force or happening
 * now, hollow with `pending` for what has not happened yet. What is over has no dot, only its text, and a
 * problem has an icon. It never moves and never takes another color: `signal` marks a place.
 */
export function StatusDot({ pending = false, className }: { pending?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="status-dot"
      className={cn(
        'inline-block size-(--status-size) shrink-0 rounded-full',
        pending ? 'border border-muted-foreground' : 'bg-ink',
        className,
      )}
    />
  );
}
