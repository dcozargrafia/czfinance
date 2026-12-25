import * as React from 'react';
import { cn } from 'cn';
import { FieldDescription } from '#/shared/ui/field';
import { Label } from '#/shared/ui/label';

/**
 * The amount a form is about: first and large, because recording must take seconds. Focus shows on
 * the line below instead of the global outline. `children` sits at the right: the currency, or its
 * picker. `className` styles the block; every other prop goes to the input, so each form keeps its
 * own `name`, `min` and focus.
 */
function AmountField({
  id,
  label,
  description,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'input'>, 'id' | 'type'> & {
  id: string;
  label: string;
  description?: string;
}) {
  return (
    <div
      data-slot="amount-field"
      className={cn(
        'grid gap-2 border-b border-line pb-3 transition-colors has-focus-visible:border-signal has-aria-invalid:border-destructive',
        className,
      )}
    >
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-baseline gap-3">
        <input
          id={id}
          type="number"
          step="0.01"
          inputMode="decimal"
          placeholder="0"
          className="type-title w-full min-w-0 [appearance:textfield] bg-transparent font-medium text-ink tabular-nums placeholder:text-muted-foreground focus-visible:outline-none disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          {...props}
        />
        {children}
      </div>
      {description && <FieldDescription>{description}</FieldDescription>}
    </div>
  );
}

export { AmountField };
