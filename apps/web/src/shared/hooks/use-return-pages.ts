import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  usePrefetchInfiniteQuery,
  useQueryClient,
  type GetNextPageParamFunction,
  type InfiniteData,
  type QueryKey,
  type UsePrefetchInfiniteQueryOptions,
} from '@tanstack/react-query';
import { useRouter, type ParsedLocation } from '@tanstack/react-router';
import { pagesLoadedAt, rememberPagesAt } from '#/shared/loaded-pages';

/**
 * Gives a list read page by page the pages it had when the reader returns to it and the cache is gone (a
 * reload), so `useReturnScroll` has the height it goes back to. Call it before the list's own
 * `useInfiniteQuery`, with the same options: that one joins this read instead of asking again.
 */
export function useReturnPages<Page, Key extends QueryKey, PageParam>(
  options: Omit<UsePrefetchInfiniteQueryOptions<Page, Error, InfiniteData<Page>, Key, PageParam>, 'pages'> & {
    getNextPageParam: GetNextPageParamFunction<PageParam, Page>;
  },
) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Does nothing while the list is in the cache, with the pages it has there.
  usePrefetchInfiniteQuery({ ...options, pages: pagesLoadedAt(router.latestLocation) });

  const keyRef = useRef(options.queryKey);
  useLayoutEffect(() => {
    keyRef.current = options.queryKey;
  });

  // Saved at the moments the router saves the scroll, for the entry being left.
  useEffect(() => {
    const remember = (location: ParsedLocation | undefined) => {
      const pages = queryClient.getQueryData<InfiniteData<Page>>(keyRef.current)?.pages.length;
      // A list still loading says nothing new about how many there were.
      if (location && pages) rememberPagesAt(location, pages);
    };
    const onPageHide = () => remember(router.state.resolvedLocation);
    const unsubscribe = router.subscribe('onBeforeLoad', ({ fromLocation }) => remember(fromLocation));
    window.addEventListener('pagehide', onPageHide);
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [router, queryClient]);
}
