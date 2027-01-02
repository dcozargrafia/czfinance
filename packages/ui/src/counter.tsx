import { cn } from 'cn';

const MAX = 99;

/**
 * How many things wait: a figure in `canvas` on a square `ink` fill, never `signal`, which marks a place.
 * `label` is what a screen reader hears instead of the figure, so it says what is counted: "3 to review".
 */
export function Counter({ count, label, className }: { count: number; label: string; className?: string }) {
  return (
    <span
      data-slot="counter"
      // `relative` holds the hidden label inside. No tracking: it would push the figure off its center,
      // and `99+` has to fit in the folded rail.
      className={cn(
        'label-mono relative inline-block min-w-4 shrink-0 bg-ink px-1 text-center tracking-normal text-canvas tabular-nums',
        className,
      )}
    >
      <span aria-hidden>{count > MAX ? `${MAX}+` : count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
