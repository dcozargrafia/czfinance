import { useRef, useState } from 'react';

/**
 * The ticked rows of a list, and the checkbox used last: the keyboard goes from it to the actions
 * and back (`SelectionTick`, `SelectionActions`).
 */
export function useRowSelection() {
  const [ids, setIds] = useState<string[]>([]);
  // A row's id, or the key of a "select all".
  const [lastUsed, setLastUsed] = useState<string | null>(null);
  const tickRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const toggle = (id: string) => {
    setLastUsed(id);
    setIds((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  };
  /** Ticks every row of a group, or unticks them when they all are. */
  const toggleAll = (key: string, group: string[]) => {
    setLastUsed(key);
    setIds((current) =>
      group.every((id) => current.includes(id))
        ? current.filter((id) => !group.includes(id))
        : [...new Set([...current, ...group])],
    );
  };
  const clear = () => setIds([]);
  /** Clears it after an action that takes the rows out of the list: there is no checkbox to go back to. */
  const finish = () => {
    setIds([]);
    setLastUsed(null);
  };

  return { ids, lastUsed, tickRef, barRef, toggle, toggleAll, clear, finish };
}

export type RowSelection = ReturnType<typeof useRowSelection>;
