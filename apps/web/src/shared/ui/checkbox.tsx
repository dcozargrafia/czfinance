import * as React from 'react';
import { cn } from 'cn';

/**
 * A native checkbox with its system paint removed, so the browser still owns the form value, the
 * reset, the space bar and the label. `before` is the tick, `after` a 44px touch area that takes no
 * space. Forced colors drop our backgrounds and the tick with them, so there the system paints it.
 */
function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        'relative size-4 shrink-0 appearance-none border border-muted-foreground bg-transparent transition-colors',
        'hover:border-ink checked:border-ink checked:bg-ink aria-invalid:border-destructive',
        'disabled:pointer-events-none disabled:opacity-50',
        'before:absolute before:inset-0.5 before:hidden before:bg-canvas before:[clip-path:polygon(14%_44%,0_60%,40%_95%,100%_18%,85%_5%,38%_66%)] checked:before:block',
        'after:absolute after:-inset-3.75',
        'forced-colors:appearance-auto forced-colors:before:hidden',
        className,
      )}
      {...props}
    />
  );
}

export { Checkbox };
