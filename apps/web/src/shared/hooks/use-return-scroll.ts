import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useElementScrollRestoration, useLocation, useRouter } from '@tanstack/react-router';
import { PAGE_AREA_ID } from '#/shared/scroll-page';

/** What says the reader is moving the page, or using it, themselves. A screen reader may only send the click. */
const TAKE_OVER = ['wheel', 'touchmove', 'pointerdown', 'keydown', 'click'] as const;

/**
 * Takes a page someone returns to (Back, a reload) down to where they left it. The router does it once,
 * as the page renders: with its data still to come the page is short, and after a reload the shell is
 * not even there. So this keeps at it while the content grows, until it arrives or the reader takes over.
 * A link to a section (`/accounts#bank-connections`) is the same, but what loads above the section moves
 * it: it stays in place until the reader takes over (#255).
 * `restartRef` is told of each new page.
 */
export function useReturnScroll(
  areaRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  restartRef: RefObject<() => void>,
) {
  const router = useRouter();
  // The saved position is read as this renders, so each new place has to render it.
  const { hash } = useLocation();
  // None for a page opened for the first time: the router takes it to its top.
  const saved = useElementScrollRestoration({ id: PAGE_AREA_ID })?.scrollY;
  const savedRef = useRef(saved);
  const hashRef = useRef(hash);
  useLayoutEffect(() => {
    savedRef.current = saved;
    hashRef.current = hash;
  });

  useEffect(() => {
    const area = areaRef.current;
    const content = contentRef.current;
    if (!area || !content) return;
    let target: number | undefined;
    let section: string | undefined;

    const approach = () => {
      if (section) document.getElementById(section)?.scrollIntoView();
      if (target === undefined) return;
      area.scrollTop = target;
      // A pixel of slack: the browser may round the position.
      if (area.scrollTop >= target - 1) target = undefined;
    };
    const arrive = () => {
      target = savedRef.current;
      // Back or a reload goes to where the reader left the page, not to the section they first came for.
      section = target === undefined ? hashRef.current : undefined;
      restartRef.current();
      approach();
    };
    const takeOver = () => {
      target = undefined;
      section = undefined;
    };
    // The router saves the position of whatever it sees scroll. A page still on its way is not where the
    // reader left it, and another reload would return there. It listens on the document: the window comes first.
    const hideStep = (event: Event) => {
      if ((target !== undefined || section) && event.target === area) event.stopPropagation();
    };

    arrive();
    // Back can lead to another list of the same page. Any other change of search params on it is a filter,
    // which leaves the page where it is, or a new place, which the router takes to its top.
    let isReturn = false;
    const unsubscribeHistory = router.history.subscribe(({ action }) => {
      isReturn = action.type !== 'PUSH' && action.type !== 'REPLACE';
    });
    const unsubscribe = router.subscribe('onRendered', ({ pathChanged }) => (pathChanged || isReturn) && arrive());
    const observer = new ResizeObserver(approach);
    observer.observe(content);
    window.addEventListener('scroll', hideStep, true);
    for (const type of TAKE_OVER) window.addEventListener(type, takeOver, { passive: true, capture: true });
    return () => {
      unsubscribe();
      unsubscribeHistory();
      observer.disconnect();
      window.removeEventListener('scroll', hideStep, true);
      for (const type of TAKE_OVER) window.removeEventListener(type, takeOver, { capture: true });
    };
  }, [router, areaRef, contentRef, restartRef]);
}
