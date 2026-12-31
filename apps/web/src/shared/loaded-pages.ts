import type { ParsedLocation } from '@tanstack/react-router';

const STORAGE_KEY = 'dqfinance:loaded-pages';

/** They are asked for one after another, so past this a return would wait too long for its rows. */
export const MAX_RETURN_PAGES = 20;

/**
 * One entry of the tab's history: a reload keeps it, while a link, another tab or a filter opens a new one.
 * The same key the router saves the scroll under (its `defaultGetScrollRestorationKey`, which it does not
 * export), so the height and the rows it needs always belong to the same entry. Only this file reads it.
 */
const entryKey = ({ state, href }: ParsedLocation) => state.__TSR_key || href;

function readEntries(): Record<string, unknown> {
  try {
    return { ...JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    // Storage can be blocked, or hold something else: a list then opens with its first page.
    return {};
  }
}

/** How many pages the list of this history entry had: one unless it was left with more. */
export function pagesLoadedAt(location: ParsedLocation): number {
  const pages = readEntries()[entryKey(location)];
  return typeof pages === 'number' && Number.isInteger(pages) ? Math.min(Math.max(pages, 1), MAX_RETURN_PAGES) : 1;
}

/** Only the count is kept, never the rows: they are the user's money, and stale by the time of the return. */
export function rememberPagesAt(location: ParsedLocation, pages: number) {
  const { [entryKey(location)]: known, ...others } = readEntries();
  // One page is what a list opens with, so only more than that is worth keeping.
  if (pages <= 1 && known === undefined) return;
  const entries = pages > 1 ? { ...others, [entryKey(location)]: pages } : others;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Same as reading: losing the count only costs a "See more".
  }
}
