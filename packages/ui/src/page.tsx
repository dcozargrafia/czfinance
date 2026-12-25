import type * as React from 'react';
import { createContext, useContext, useId, useMemo } from 'react';
import { cn } from 'cn';
import { m } from '#/shared/i18n';
import { Logo } from '#/shared/ui/logo';

/** `■ 01`: the section LED (a square `signal` mark, never round) opens a block; the text (when given)
 * stays muted. A span, not a paragraph: it also lives inside the `h2` of a section heading. */
export function Eyebrow({
  index,
  children,
  className,
}: {
  index?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('label-mono block text-muted-foreground', className)}>
      {index && (
        <span aria-hidden className="mr-2 text-signal">
          <span className="mr-2 inline-block size-[7px] bg-signal align-[0.05em]" />
          {index}
        </span>
      )}
      {children}
    </span>
  );
}

/** The one h1 of a page, with actions beside (below on mobile). */
export function PageHeader({
  title,
  actions,
  mobileActions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  /** An action that belongs beside the title on mobile; the desktop actions then move there too. */
  mobileActions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="grid gap-6 pt-6 pb-8 md:pt-10 md:pb-12 lg:grid-cols-12 lg:items-end lg:gap-x-12">
      <div className="grid gap-4 lg:col-span-8">
        <div className="flex items-end justify-between gap-4">
          <h1 className="type-title font-medium text-ink">{title}</h1>
          {mobileActions && <div className="lg:hidden">{mobileActions}</div>}
        </div>
        {children}
      </div>
      {actions && (
        <div
          className={cn(
            'flex flex-wrap gap-3 lg:col-span-4 lg:justify-end',
            // The action moved to the title row on mobile, so the desktop row stays out of it.
            mobileActions && 'max-lg:hidden',
          )}
        >
          {actions}
        </div>
      )}
    </header>
  );
}

/** Assigns `01`, `02`, … to the `<Section>`s that render, in render order. */
const nextSectionNumber = createContext<((id: string) => string) | null>(null);

/**
 * Wraps a page's sections. Each `<Section>` takes the next number when it renders, so a section
 * that renders only sometimes leaves no gap. `start` lets a page number its lede first (the
 * overview's total balance is `01`).
 */
export function Sections({ start = 1, children }: { start?: number; children: React.ReactNode }) {
  // A new allocator per render: a page re-render recomputes the visible order, while a section
  // that re-renders on its own (a form saving) keeps the number it already has.
  const next = useMemo(() => {
    const assigned = new Map<string, string>();
    return (id: string) => {
      let value = assigned.get(id);
      if (!value) {
        value = String(start + assigned.size).padStart(2, '0');
        assigned.set(id, value);
      }
      return value;
    };
  }, [children, start]);
  return <nextSectionNumber.Provider value={next}>{children}</nextSectionNumber.Provider>;
}

/**
 * A block of a page. The rail layout puts the label in columns 1-3 and the content in 4-12 on
 * desktop. Space separates sections, never lines.
 * The label is always a two-line heading: the LED and `0X` index above it, the label in `type-heading`.
 * The index comes from the enclosing `<Sections>`; a page never hardcodes it.
 */
export function Section({
  label,
  action,
  className,
  children,
}: {
  label: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const next = useContext(nextSectionNumber);
  const id = useId();
  const index = next?.(id);
  return (
    <section className={cn('grid gap-5 py-8 md:py-12 lg:grid-cols-12 lg:gap-x-12', className)}>
      {/* The heading is two lines: on mobile the action sits beside the name, not the index, and
          takes a line of its own when it does not fit, so a wide action never crushes the label. */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 lg:col-span-3 lg:flex-col lg:items-start lg:justify-start">
        <h2 className="grid min-w-0 gap-2">
          <Eyebrow index={index} />
          <span className="type-heading font-medium break-words text-ink">{label}</span>
        </h2>
        {action}
      </div>
      <div className="min-w-0 lg:col-span-9">{children}</div>
    </section>
  );
}

/** Hairline rows: a line above every row and one closing the list. Never boxes. */
export const rowsClass = 'divide-y divide-line border-y border-line';

/** Signed-out and first-run screens: the brand, a two-tone statement, and one raised panel. */
export function FocusLayout({ children, logo = true }: { children: React.ReactNode; logo?: boolean }) {
  return (
    <main className={cn('container-page grid min-h-dvh py-6', logo && 'grid-rows-[auto_1fr]')}>
      {logo && <Logo />}
      <div className="grid content-center gap-10 py-10 lg:grid-cols-12 lg:items-center lg:gap-x-12">
        <p className="type-heading font-medium lg:type-title lg:col-span-6">
          <span className="text-ink">{m.auth_tagline_lead()}</span>{' '}
          <span className="text-muted-foreground">{m.auth_tagline_rest()}</span>
        </p>
        <div className="w-full max-w-lg lg:col-span-6 lg:justify-self-end">{children}</div>
      </div>
    </main>
  );
}
