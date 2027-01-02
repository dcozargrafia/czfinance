import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { routeTree } from '#/routeTree.gen';
import { m } from '#/shared/i18n';

vi.mock('#/shared/request-origin', () => ({ requestOrigin: () => '' }));

type AnyRoute = {
  options: { id?: string; path?: string; component?: unknown; head?: (context: never) => unknown };
  children?: Record<string, AnyRoute>;
};
type Head = { meta: { title?: string }[] };

/** Every route that draws a page: a redirect has no component, and the shell is not a page. */
function pagesUnder(route: AnyRoute): AnyRoute[] {
  const children = Object.values(route.children ?? {});
  return children.length ? children.flatMap(pagesUnder) : route.options.component ? [route] : [];
}

const pages = pagesUnder(routeTree as unknown as AnyRoute);
const titleOf = (route: AnyRoute) =>
  (route.options.head?.({} as never) as Head | undefined)?.meta.find((entry) => entry.title)?.title;

describe('the title of each page (#255)', () => {
  afterEach(() => setLocale('en', { reload: false }));

  it('is its own in every route but the landing, which keeps the one of the app', () => {
    expect(pages.length).toBeGreaterThan(20);
    expect(pages.filter((route) => !titleOf(route)).map((route) => route.options.path)).toEqual(['/']);
  });

  it('is in the language of the reader', () => {
    const transactions = pages.find((route) => route.options.path === '/transactions')!;
    expect(titleOf(transactions)).toBe('Movements - CZFinance');
    setLocale('es', { reload: false });
    expect(titleOf(transactions)).toBe(`${m.transactions_title()} - CZFinance`);
    expect(titleOf(transactions)).toBe('Movimientos - CZFinance');
  });
});
