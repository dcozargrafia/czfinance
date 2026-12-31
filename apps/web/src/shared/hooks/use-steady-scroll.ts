import { useEffect, useRef } from 'react';

/**
 * Keeps the page still while its scroll area changes height (a notice or the actions for ticked rows
 * take a row under it, then leave). Growing back is what moves it: a reader who scrolled to the very end while the area was
 * short is past the new end, and the browser pulls the page down. A spacer after the content holds
 * that end, and goes away as they scroll up.
 */
export function useSteadyScroll<Area extends HTMLElement, Spacer extends HTMLElement>() {
  const areaRef = useRef<Area>(null);
  const spacerRef = useRef<Spacer>(null);
  const restartRef = useRef(() => {});

  useEffect(() => {
    const area = areaRef.current;
    const spacer = spacerRef.current;
    if (!area || !spacer) return;
    let top = area.scrollTop;
    let height = area.clientHeight;

    const holdEnd = () => {
      const content = spacer.offsetTop;
      spacer.style.height = `${Math.max(0, top + area.clientHeight - content)}px`;
    };
    /** Undoes the pull of an area that grew. At most what it grew: past that, the content got shorter. */
    const undoPull = () => {
      const growth = area.clientHeight - height;
      const pull = top - area.scrollTop;
      height = area.clientHeight;
      if (growth <= 0 || pull <= 0) return false;
      top = area.scrollTop + Math.min(pull, growth);
      holdEnd();
      area.scrollTop = top;
      return true;
    };
    const onScroll = () => {
      // The pull itself sends a scroll event, before the observer when something read the layout first.
      if (undoPull()) return;
      top = area.scrollTop;
      if (spacer.offsetHeight > 0) holdEnd();
    };
    // Another page: where the last one was, and the end it held, say nothing about this one.
    restartRef.current = () => {
      spacer.style.height = '0px';
      top = area.scrollTop;
      height = area.clientHeight;
    };
    // Both run after the layout that pulled the page down and before the paint, so nobody sees it move.
    const observer = new ResizeObserver(undoPull);

    observer.observe(area);
    area.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      area.removeEventListener('scroll', onScroll);
    };
  }, []);

  return { areaRef, spacerRef, restartRef };
}
