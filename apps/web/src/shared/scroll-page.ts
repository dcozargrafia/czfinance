/** The part of the shell that scrolls, between the top bar and the bottom one. */
export const PAGE_AREA = '[data-page-scroll]';

/** What the router saves its position under (`data-scroll-restoration-id`). */
export const PAGE_AREA_ID = 'page';

/** Scrolls the page around `inside` by `top`: the shell's own area, since the window never scrolls. */
export function scrollPage(inside: HTMLElement, top: number) {
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (top !== 0) pageOf(inside)?.scrollBy({ top, behavior: isStill ? 'instant' : 'smooth' });
}

export const pageOf = (inside: HTMLElement) => inside.closest<HTMLElement>(PAGE_AREA);
