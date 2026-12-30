/** Scrolls the page around `inside` by `top`: the shell's own area, since the window never scrolls. */
export function scrollPage(inside: HTMLElement, top: number) {
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (top !== 0) pageOf(inside)?.scrollBy({ top, behavior: isStill ? 'instant' : 'smooth' });
}

/** The part of the shell that scrolls, between the top bar and the bottom one. */
export const pageOf = (inside: HTMLElement) => inside.closest<HTMLElement>('[data-page-scroll]');
