import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import { currentLocale, localeNames, m, switchLocale, type Locale } from '#/shared/i18n';
import { Logo, LogoMark } from '#/shared/ui/logo';
import { Section, Sections } from '@dqfinance/ui/page';

/** The date this instance's legal pages were last reviewed. Bumped by the operator when they change. */
export const LEGAL_LAST_UPDATED = '2026-12-11';

/** One block of a legal page: a numbered section with one or more paragraphs. */
export type LegalSection = {
  heading: string;
  paragraphs: string[];
};

/**
 * A public, signed-out legal page (privacy or terms). A thin top bar with the lockup and the
 * language mirrors the landing; the content is numbered sections in the app's rail layout; the
 * footer carries the last-updated date, the not-legal-advice note and the operator's markers.
 */
export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-line bg-canvas">
        <div className="container-page flex h-16 items-center justify-between gap-3 sm:gap-6">
          <Logo className="hidden sm:inline-block" />
          <LogoMark className="sm:hidden" label={m.app_name()} />
          <div className="flex items-center gap-3 sm:gap-4">
            <LocaleLinks />
            <Link
              to="/"
              className="label-mono link-draw bg-origin-content -my-2 py-2 text-muted-foreground hover:text-ink"
            >
              {m.legal_back_home()}
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="container-page">
        <header className="grid gap-4 pt-6 pb-8 md:pt-10 md:pb-12">
          <h1 className="type-title font-medium text-ink">{title}</h1>
          <p className="max-w-2xl text-base text-muted-foreground">{intro}</p>
        </header>

        <Sections>
          {sections.map((section) => (
            <Section key={section.heading} label={section.heading}>
              <div className="grid max-w-2xl gap-4">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="text-base text-muted-foreground">
                    {paragraph}
                  </p>
                ))}
              </div>
            </Section>
          ))}
        </Sections>
      </main>

      <footer className="border-t border-line">
        <div className="container-page grid gap-6 py-10">
          <p className="label-mono text-faint">{m.legal_last_updated({ date: LEGAL_LAST_UPDATED })}</p>
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">{m.legal_not_advice()}</p>
            <p className="label-mono text-muted-foreground">{m.legal_operator_email()}</p>
            <p className="label-mono text-muted-foreground">{m.legal_operator_jurisdiction()}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** The language, as two mono codes. Switching reloads the page, like the picker on the landing. */
function LocaleLinks() {
  const locale = currentLocale();
  return (
    <div className="flex items-center gap-3">
      {Object.entries(localeNames).map(([code]) => (
        <button
          key={code}
          type="button"
          onClick={() => switchLocale(code as Locale)}
          className={cn('label-mono', code === locale ? 'text-ink' : 'text-muted-foreground hover:text-ink')}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
