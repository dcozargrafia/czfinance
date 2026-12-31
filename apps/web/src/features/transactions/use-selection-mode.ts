import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useRowSelection } from '#/shared/hooks/use-row-selection';

/** Marks the one control of a movement's row, its button or its checkbox: the focus goes from one to the other. */
const ROW = 'data-movement';
export const rowControl = (id: string) => ({ [ROW]: id });

/** Where the focus goes once the rows have changed: a row, the first one, the way in, or the list itself. */
type Target = { row: string } | 'first' | 'entry' | 'list';

/**
 * Picking movements is a mode of the list: outside it the rows only open. It adds to the ticked rows
 * whether it is on, and keeps the focus on the row the user was at, whose control changes with it.
 * Call it in the component that renders the list and its actions, so their refs are set before it.
 */
export function useSelectionMode(listRef: RefObject<HTMLElement | null>) {
  const selection = useRowSelection();
  const [active, setActive] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const entryRef = useRef<HTMLButtonElement>(null);
  const target = useRef<Target | null>(null);

  /** Starts with that movement ticked, or with none. */
  const start = (id?: string) => {
    selection.finish();
    if (id) selection.toggle(id);
    target.current = id ? { row: id } : 'first';
    setActive(true);
  };
  /** Leaves the mode, at the row the user was at. */
  const exit = () => {
    const focused = document.activeElement?.getAttribute(ROW) ?? selection.lastUsed;
    target.current = focused ? { row: focused } : 'entry';
    selection.clear();
    setActive(false);
    setHasEnded(true);
  };
  /** Leaves it after an action that takes the rows out of the list: there is no row to go back to. */
  const finish = () => {
    exit();
    target.current = 'list';
  };

  useLayoutEffect(() => {
    const goal = target.current;
    const list = listRef.current;
    target.current = null;
    if (!goal || !list) return;
    // Someone who went elsewhere while an action was saving stays there. The way in goes as it is used.
    const at = document.activeElement;
    if (at && at !== document.body && at !== entryRef.current && !list.contains(at)) return;
    const rows = [...list.querySelectorAll<HTMLElement>(`[${ROW}]`)];
    const row =
      goal === 'first'
        ? rows[0]
        : rows.find((one) => typeof goal === 'object' && one.matches(`[${ROW}="${CSS.escape(goal.row)}"]`));
    const next = row ?? (goal === 'list' ? list : (entryRef.current ?? list));
    next.focus({ preventScroll: true });
  }, [active, listRef]);

  const { barRef } = selection;
  const onEscape = useRef(exit);
  useEffect(() => {
    onEscape.current = exit;
  });
  useEffect(() => {
    if (!active) return;
    // On the document, because a tap on a row leaves the focus nowhere in Safari. A dialog, an open list
    // and the search field keep their own Escape.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const from = event.target as Node;
      const isOurs = from === document.body || listRef.current?.contains(from) || barRef.current?.contains(from);
      if (isOurs) onEscape.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active, listRef, barRef]);

  return { active, hasEnded, selection, entryRef, start, exit, finish };
}

export type SelectionMode = ReturnType<typeof useSelectionMode>;
