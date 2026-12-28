import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import {
  SelectionActions,
  SelectionMore,
  SelectionSlot,
  SelectionSlotProvider,
  SelectionTick,
} from '#/shared/ui/selection-actions';

const ROWS = ['a', 'b', 'c'];

function List({ note }: { note?: string }) {
  const selection = useRowSelection();
  const listRef = useRef<HTMLElement>(null);
  return (
    <>
      <section ref={listRef} tabIndex={-1} aria-label="list">
        <SelectionTick
          tickKey="all"
          selection={selection}
          checked={selection.ids.length === ROWS.length}
          onChange={() => selection.toggleAll('all', ROWS)}
          aria-label="all"
        />
        <ul>
          {ROWS.map((id) => (
            <li key={id} data-testid={id}>
              <SelectionTick
                tickKey={id}
                selection={selection}
                checked={selection.ids.includes(id)}
                onChange={() => selection.toggle(id)}
                aria-label={id}
              />
            </li>
          ))}
        </ul>
      </section>
      <SelectionActions selection={selection} count={selection.ids.length} listRef={listRef} note={note}>
        <SelectionMore>
          <p>rest</p>
        </SelectionMore>
        <button onClick={selection.finish}>accept</button>
      </SelectionActions>
    </>
  );
}

function open(note?: string) {
  render(
    <SelectionSlotProvider>
      <div data-page-scroll data-testid="page">
        <List note={note} />
      </div>
      <div data-testid="shell">
        <SelectionSlot />
      </div>
    </SelectionSlotProvider>,
    { wrapper: AppUiStrings },
  );
}
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
const bar = () => screen.queryByRole('group', { name: m.selection_label() });
const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;

describe('the actions for ticked rows (#174)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('appear in the shell, outside the part that scrolls, with how many rows are ticked', () => {
    open();
    expect(bar()).toBeNull();
    tick('a');
    tick('c');
    expect(screen.getByTestId('shell').contains(bar())).toBe(true);
    expect(screen.getByTestId('page').contains(bar())).toBe(false);
    expect(bar()!.textContent).toContain(m.selection_count({ count: 2 }));
  });

  it('are announced by regions that were already there, the note apart from the count', () => {
    open('pays a bill');
    const [count, note] = screen.getAllByRole('status');
    expect([count!.textContent, note!.textContent]).toEqual(['', '']);
    tick('a');
    expect(screen.getAllByRole('status')).toEqual([count, note]);
    expect([count!.textContent, note!.textContent]).toEqual([m.selection_count({ count: 1 }), 'pays a bill']);
  });

  it('are one step from the checkbox used last, and Escape goes back to it', () => {
    open();
    tick('a');
    tick('b');
    const skip = screen.getByRole('button', { name: m.selection_skip() });
    expect(screen.getByTestId('b').contains(skip)).toBe(true);
    fireEvent.click(skip);
    expect(document.activeElement).toBe(bar());
    fireEvent.keyDown(bar()!, { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'b' }));
  });

  it('give the focus back to the checkbox when cleared, and to the list when the rows are gone', () => {
    open();
    tick('b');
    screen.getByRole('button', { name: m.selection_clear() }).focus();
    fireEvent.click(screen.getByRole('button', { name: m.selection_clear() }));
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'b' }));

    tick('b');
    screen.getByRole('button', { name: 'accept' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'accept' }));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'list' }));
  });

  it('leave the focus alone when it was not on them', () => {
    open();
    tick('a');
    screen.getByRole('checkbox', { name: 'c' }).focus();
    tick('a');
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'c' }));
  });

  it('move the page only when they would cover the row just ticked, and just enough', () => {
    open();
    const page = screen.getByTestId('page');
    page.getBoundingClientRect = rect(64, 600);
    screen.getByTestId('a').getBoundingClientRect = rect(300, 360);
    screen.getByTestId('b').getBoundingClientRect = rect(570, 640);
    tick('a');
    expect(page.scrollTop).toBe(0);
    tick('a');
    tick('b');
    expect(page.scrollTop).toBe(40);
  });
});
