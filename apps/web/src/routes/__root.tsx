import { TanStackDevtools } from '@tanstack/react-devtools';
import type { QueryClient } from '@tanstack/react-query';
import { ReactQueryDevtoolsPanel } from '@tanstack/react-query-devtools';
import { HeadContent, Scripts, createRootRouteWithContext } from '@tanstack/react-router';
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools';
import { useEffect } from 'react';
import { currentLocale, m } from '#/shared/i18n';
import { requestOrigin } from '#/shared/request-origin';
import { THEME_INIT_SCRIPT } from '#/shared/theme';
import { Toaster } from '@dqfinance/ui/sonner';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { ErrorState, NotFoundState } from '#/shared/ui/route-state';
import { useResolvedTheme } from '#/shared/ui/theme-switch';
import appCss from '../styles.css?url';

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: async () => ({ origin: await requestOrigin() }),
  head: ({ loaderData }) => {
    const origin = loaderData?.origin ?? '';
    const image = `${origin}/og.png`;
    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        // Chrome picks the bar tint from the system; the page follows the reader's own choice.
        { name: 'theme-color', content: '#faf9f6', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#0a0a0a', media: '(prefers-color-scheme: dark)' },
        { title: m.landing_meta_title() },
        { name: 'description', content: m.landing_meta_description() },
        { property: 'og:site_name', content: m.app_name() },
        { property: 'og:type', content: 'website' },
        { property: 'og:title', content: m.landing_meta_title() },
        { property: 'og:description', content: m.landing_meta_description() },
        { property: 'og:image', content: image },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: m.landing_og_image_alt() },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: m.landing_meta_title() },
        { name: 'twitter:description', content: m.landing_meta_description() },
        { name: 'twitter:image', content: image },
      ],
      links: [
        { rel: 'stylesheet', href: appCss },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        // iOS 16.4–17 delivers web push only to a home-screen app whose manifest says standalone.
        { rel: 'manifest', href: '/manifest.webmanifest' },
      ],
    };
  },
  shellComponent: RootDocument,
  notFoundComponent: NotFoundState,
  errorComponent: ErrorState,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  // The theme script in <head> sets data-theme before hydration, so the server HTML never carries it.
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Before any paint: a reader who chose a theme never sees the other one flash. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        <LocaleDocument />
        <AppUiStrings>{children}</AppUiStrings>
        <ThemedToaster />
        {import.meta.env.DEV && (
          <TanStackDevtools
            config={{ position: 'middle-right' }}
            plugins={[
              { name: 'Tanstack Router', render: <TanStackRouterDevtoolsPanel /> },
              { name: 'Tanstack Query', render: <ReactQueryDevtoolsPanel /> },
            ]}
          />
        )}
        <Scripts />
      </body>
    </html>
  );
}

// Its own component, so a theme change re-renders the toaster and not the whole document.
function ThemedToaster() {
  return <Toaster theme={useResolvedTheme()} />;
}

// Renders nothing on both server and client, so it cannot cause a hydration mismatch.
function LocaleDocument() {
  useEffect(() => {
    document.documentElement.lang = currentLocale();
    document.documentElement.dataset.locale = currentLocale();
  }, []);
  return null;
}
