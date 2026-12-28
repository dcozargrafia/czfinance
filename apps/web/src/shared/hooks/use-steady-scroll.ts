import { useEffect, useRef } from 'react';

/**
 * Keeps the page still while its scroll area changes height (a notice takes a row under it, then
 * leaves). Growing back is what moves it: a reader who scrolled to the very end while the area was
 * short is past the new end, and the browser pulls the page down. A spacer after the content holds
 * that end, and goes away as they scroll up.
 */
export function useSteadyScroll<Area extends HTMLElement, Spacer extends HTMLElement>() {
  const areaRef = useRef<Area>(null);
  const spacerRef = useRef<Spacer>(null);

  useEffect(() => {
    const area = areaRef.current;
    const spacer = spacerRef.current;
    if (!area || !spacer) return;
    let top = area.scrollTop;

    const holdEnd = () => {
      const content = spacer.offsetTop;
      spacer.style.height = `${Math.max(0, top + area.clientHeight - content)}px`;
    };
    const onScroll = () => {
      top = area.scrollTop;
      if (spacer.offsetHeight > 0) holdEnd();
    };
    // It runs after the layout that pulled the page down and before the paint, so nobody sees it move.
    const observer = new ResizeObserver(() => {
      if (area.scrollTop === top) return;
      holdEnd();
      area.scrollTop = top;
    });

    observer.observe(area);
    area.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      area.removeEventListener('scroll', onScroll);
    };
  }, []);

  return { areaRef, spacerRef };
}
