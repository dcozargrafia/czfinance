import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { LandingPage } from '#/features/landing/landing-page';
import { PrivacyPage } from '#/routes/privacy';
import { TermsPage } from '#/routes/terms';

// The legal pages link home and the landing footer links to the legal pages; render links as <a>.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
  useNavigate: () => () => {},
  // The route files build their route at module scope; the object itself is not the subject.
  createFileRoute: () => () => ({}),
}));
// The landing reads the session and the server config; both are absent in these tests.
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { getSession: async () => ({ data: null }), hydrateSession: () => {} },
}));
vi.mock('#/features/auth/auth-config-api', () => ({
  useAuthConfig: () => ({ data: null }),
  signUpOffered: () => true,
}));
// The landing's performing children are not the subject here; stub them so the footer renders.
vi.mock('#/features/landing/ledger-field', () => ({ LedgerField: () => null }));
vi.mock('#/features/landing/live-ledger', () => ({ LiveLedger: () => null }));
vi.mock('#/features/landing/agent-chat', () => ({ AgentChat: () => null }));
vi.mock('#/features/landing/connect-steps', () => ({ ConnectSteps: () => null }));
vi.mock('#/features/landing/feature-grid', () => ({ FeatureGrid: () => null }));
vi.mock('#/features/landing/motion', () => ({
  Reveal: ({ children }: { children?: ReactNode }) => <>{children}</>,
  RisingWords: () => null,
}));
vi.mock('#/features/landing/screens-showcase', () => ({ ScreensShowcase: () => null }));
vi.mock('#/features/landing/scroll-statement', () => ({ ScrollStatement: () => null }));
vi.mock('#/features/demo/demo-button', () => ({ DemoButton: () => null }));

const PRIVACY_TITLES = { en: 'Privacy', es: 'Privacidad' } as const;
const TERMS_TITLES = { en: 'Terms', es: 'Términos' } as const;

describe('legal pages', () => {
  afterEach(cleanup);

  for (const locale of ['en', 'es'] as const) {
    it(`renders the privacy page in ${locale}`, () => {
      setLocale(locale, { reload: false });
      render(<PrivacyPage />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(PRIVACY_TITLES[locale]);
      // The cross-cutting fact the bank sync needs: Enable Banking and the bank receive the IP and User-Agent.
      expect(screen.getAllByText(/Enable Banking/).length).toBeGreaterThan(0);
    });

    it(`renders the terms page in ${locale}`, () => {
      setLocale(locale, { reload: false });
      render(<TermsPage />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(TERMS_TITLES[locale]);
      expect(screen.getAllByText(/Enable Banking/).length).toBeGreaterThan(0);
    });
  }
});

describe('landing footer', () => {
  afterEach(cleanup);

  it('links to the privacy and terms pages', () => {
    setLocale('en', { reload: false });
    render(<LandingPage />);
    const privacy = screen.getByRole('link', { name: m.landing_footer_privacy() });
    expect(privacy.getAttribute('href')).toBe('/privacy');
    const terms = screen.getByRole('link', { name: m.landing_footer_terms() });
    expect(terms.getAttribute('href')).toBe('/terms');
  });
});
