import './shared/zod-config';
import { QueryClient } from '@tanstack/react-query';
import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { pageNonce } from './shared/page-nonce';
import { readDefaults } from './shared/read-defaults';
import { PAGE_AREA } from './shared/scroll-page';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: readDefaults },
  });

  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    ssr: { nonce: pageNonce() },
    scrollRestoration: true,
    // The signed-in shell scrolls this, never the window. A navigation that stays on its page opts out with `resetScroll: false`.
    scrollToTopSelectors: [PAGE_AREA],
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
