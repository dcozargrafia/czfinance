import { pageOf, scrollPage } from '../../shared/scroll-page.ts';

/** The space left over the chart's title, or under its last button. */
const MARGIN = 16;
/** On a wide screen, the part of the chart that is enough to notice its change. */
const ENOUGH = 160;

type Edges = { top: number; bottom: number };

/**
 * How far the page scrolls so the choice made in the table shows in the chart above it: negative goes
 * up, 0 when it shows already. A phone brings the whole of it, title first when it does not fit; a
 * wide screen moves only when the change would go unseen.
 */
export function chartDistance({ view, detail, isPhone }: { view: Edges; detail: Edges; isPhone: boolean }) {
  const toStart = detail.top - MARGIN - view.top;
  const toEnd = detail.bottom + MARGIN - view.bottom;
  const shown = Math.min(detail.bottom, view.bottom) - Math.max(detail.top, view.top);
  const isStartHidden = detail.top < view.top;
  const isEndHidden = detail.bottom > view.bottom;

  let distance = 0;
  if (isPhone ? isStartHidden : shown < ENOUGH) distance = toStart;
  else if (isPhone && isEndHidden) distance = Math.max(0, Math.min(toEnd, toStart));
  return distance;
}

/** Brings the chart and its figures into view. The focus stays on the row, where the next choice is. */
export function revealChart(detail: HTMLElement) {
  const page = pageOf(detail);
  if (!page) return;
  const isPhone = window.matchMedia('(width < 40rem)').matches;
  scrollPage(
    detail,
    chartDistance({ view: page.getBoundingClientRect(), detail: detail.getBoundingClientRect(), isPhone }),
  );
}

/** Goes back to the chosen row, in the middle of the page so the ones around it show, and focuses it. */
export function backToRow(list: HTMLElement) {
  const row = list.querySelector<HTMLElement>('button[aria-pressed="true"]');
  const page = row && pageOf(row);
  if (!row || !page) return;
  const view = page.getBoundingClientRect();
  const { top, bottom } = row.getBoundingClientRect();
  row.focus({ preventScroll: true });
  scrollPage(row, (top + bottom) / 2 - (view.top + view.bottom) / 2);
}
