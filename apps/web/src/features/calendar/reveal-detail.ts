// How far the page scrolls so a phone shows the chosen day. No imports, so `node --test` runs it as-is.

/** From the bottom of the grid: the space before the section, its heading and about two rows. */
const DETAIL_PEEK = 312;

type Edges = { top: number; bottom: number };

/**
 * The least scroll that brings the start of the detail into view, or 0 when it is there already.
 * The tapped cell never leaves the view: it keeps the focus, and on a short screen it wins.
 */
export function revealDistance({ view, cell, gridBottom }: { view: Edges; cell: Edges; gridBottom: number }) {
  const missing = gridBottom + DETAIL_PEEK - view.bottom;
  const room = cell.top - view.top;
  return Math.max(0, Math.min(missing, room));
}

/** Scrolls the page so the detail under the grid shows. Only on a phone, whose cells have no amounts. */
export function revealDetail(cell: HTMLElement, grid: HTMLElement) {
  const page = cell.closest<HTMLElement>('[data-page-scroll]');
  const isPhone = window.matchMedia('(width < 40rem)').matches;
  if (page && isPhone) {
    const top = revealDistance({
      view: page.getBoundingClientRect(),
      cell: cell.getBoundingClientRect(),
      gridBottom: grid.getBoundingClientRect().bottom,
    });
    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (top > 0) page.scrollBy({ top, behavior: isStill ? 'instant' : 'smooth' });
  }
}
