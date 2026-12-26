import type * as React from 'react';
import { cn } from 'cn';
import { m } from '#/shared/i18n';
import { Logo } from '#/shared/ui/logo';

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
