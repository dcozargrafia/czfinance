import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { Slot } from 'radix-ui';

// Square, flat, with the cut (`btn-cut`) on every variant but `link`, which is navigation. The primary is ink
// on canvas and turns `signal` on hover; `signal` never fills a resting button.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 text-sm font-medium whitespace-nowrap transition-colors duration-300 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'btn-cut bg-ink text-canvas hover:bg-signal',
        destructive: 'btn-cut border border-destructive text-destructive hover:bg-destructive hover:text-canvas',
        outline: 'btn-cut border border-line-strong text-ink hover:border-ink',
        secondary: 'btn-cut bg-surface text-ink hover:bg-line',
        ghost: 'btn-cut text-muted-foreground hover:bg-surface hover:text-ink',
        link: 'link-draw text-ink',
      },
      size: {
        // --cut picks the corner cut for the size: --cut-sm small, --cut-lg large, --cut-md (the utility's
        // fallback) otherwise. The numbers live in @cozardev/tokens.
        default: 'h-11 px-5 has-[>svg]:px-4',
        xs: "h-7 gap-1 px-2 text-xs has-[>svg]:px-1.5 [--cut:var(--cut-sm)] [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-9 gap-1.5 px-3 has-[>svg]:px-2.5 [--cut:var(--cut-sm)]',
        lg: 'h-[52px] px-7 has-[>svg]:px-5 [--cut:var(--cut-lg)]',
        icon: 'size-11',
        'icon-xs': "size-7 [--cut:var(--cut-sm)] [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-9 [--cut:var(--cut-sm)]',
        'icon-lg': 'size-[52px] [--cut:var(--cut-lg)]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      // A link-styled button is inline text: it takes no box size.
      className={cn(buttonVariants({ variant, size: variant === 'link' ? null : size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
