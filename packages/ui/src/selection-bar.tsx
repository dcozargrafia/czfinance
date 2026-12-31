import type * as React from 'react';
import { cn } from 'cn';
import { Button } from '#ui/button';

/**
 * What can be done with the ticked rows of a list: how many there are, a way to untick them, and the
 * actions as `children`. It does not float: it is a row of its layout, so it covers nothing.
 *
 * Keep it mounted with `open` off while nothing is ticked: it is then empty and out of sight, but a
 * screen reader already listens to its two live regions, and it misses the first text of one that
 * appears with it. They are apart so that ticking another row does not repeat the note. `closed` is
 * what the first one says with `open` off, like that picking rows has ended.
 */
function SelectionBar({
  open,
  label,
  count,
  closed,
  clearLabel,
  onClear,
  note,
  error,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'role'> & {
  open: boolean;
  /** The name of the group for a screen reader. */
  label: string;
  /** "2 ticked", or what to do while nothing is, in the reader's language. */
  count: string;
  /** Said to a screen reader once the bar is closed. */
  closed?: string;
  clearLabel: string;
  onClear: () => void;
  /** What the actions will do besides the obvious, read before pressing them. */
  note?: string;
  error?: string;
}) {
  return (
    <div
      data-slot="selection-bar"
      {...(open && { role: 'group', 'aria-label': label, tabIndex: -1 })}
      className={cn(open ? 'border-t border-line-strong bg-canvas -outline-offset-1!' : 'sr-only', className)}
      {...props}
    >
      <div className="container-page grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 pt-1 pb-3 lg:flex lg:gap-x-6 lg:py-3">
        <p role="status" className="label-mono text-ink tabular-nums lg:shrink-0">
          {open ? count : closed}
        </p>
        {open && (
          <Button variant="ghost" className="-mr-3 px-3 lg:mr-0" onClick={onClear}>
            {clearLabel}
          </Button>
        )}
        <p role="status" className="col-span-2 min-w-0 pb-2 text-sm text-ink empty:absolute lg:pb-0">
          {open && note}
        </p>
        {open && error && (
          <p role="alert" className="col-span-2 min-w-0 pb-2 text-sm text-destructive lg:pb-0">
            {error}
          </p>
        )}
        {open && <div className="col-span-2 flex gap-2 lg:ml-auto lg:shrink-0">{children}</div>}
      </div>
    </div>
  );
}

export { SelectionBar };
