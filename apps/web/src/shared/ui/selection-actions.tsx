import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Checkbox } from '@dqfinance/ui/checkbox';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { SelectionBar } from '@dqfinance/ui/selection-bar';

type SlotState = { slot: HTMLElement | null; setSlot: (slot: HTMLElement | null) => void };
const SlotContext = createContext<SlotState | null>(null);

/** Lets a page draw its actions in the shell, outside the part that scrolls. */
export function SelectionSlotProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <SlotContext.Provider value={{ slot, setSlot }}>{children}</SlotContext.Provider>;
}

/** The place in the shell where the actions appear. */
export function SelectionSlot({ className }: { className?: string }) {
  const context = useContext(SlotContext);
  return <div ref={context?.setSlot} className={className} />;
}

/** Scrolls just enough to show the row the user ticked, when the actions took the space it was in. */
function reveal(tick: HTMLElement) {
  const area = tick.closest('[data-page-scroll]');
  if (!area) return;
  const row = (tick.closest('li, tr') ?? tick).getBoundingClientRect();
  const view = area.getBoundingClientRect();
  const covered = row.bottom - view.bottom;
  // A row taller than the page shows its start.
  if (covered > 0) area.scrollTop += Math.min(covered, row.top - view.top);
}

/**
 * The actions for the ticked rows, in the shell's slot. Render it after the list: it reads the
 * checkbox used last, whose ref React sets in tree order.
 */
export function SelectionActions({
  selection,
  count,
  listRef,
  mode,
  note,
  error,
  children,
}: {
  selection: RowSelection;
  count: number;
  /** Takes the focus when the actions go and so did the row they were for. */
  listRef: RefObject<HTMLElement | null>;
  /**
   * For a list where picking rows is a mode: the bar stays while it is on, says `hint` with nothing
   * ticked, and its one button leaves the mode. Without it, the bar comes and goes with the ticks.
   */
  mode?: { active: boolean; hint: string; ended?: string; onCancel: () => void };
  note?: string;
  error?: string;
  children: ReactNode;
}) {
  const context = useContext(SlotContext);
  const { barRef, tickRef } = selection;
  const open = mode ? mode.active : count > 0;
  const hasNote = Boolean(note);
  // React sends no blur for a button it removes, so this still says where the focus was.
  const focusInside = useRef(false);

  useLayoutEffect(() => {
    if (open) {
      if (tickRef.current) reveal(tickRef.current);
    } else if (focusInside.current) {
      focusInside.current = false;
      (tickRef.current ?? listRef.current)?.focus({ preventScroll: true });
    }
  }, [open, hasNote, tickRef, listRef]);

  const bar = (
    <SelectionBar
      ref={barRef}
      open={open}
      label={m.selection_label()}
      count={mode && count === 0 ? mode.hint : m.selection_count({ count })}
      closed={mode?.ended}
      clearLabel={mode ? m.action_cancel() : m.selection_clear()}
      onClear={mode ? mode.onCancel : selection.clear}
      note={note}
      error={error}
      onFocus={() => {
        focusInside.current = true;
      }}
      onBlur={(event) => {
        // A button that turns off while it saves loses the focus too, and nobody took it elsewhere.
        focusInside.current = event.target.matches(':disabled');
      }}
      onKeyDown={(event) => {
        // A dialog opened from here is a child in React, not in the page: its Escape is its own.
        if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node)) tickRef.current?.focus();
      }}
    >
      {children}
    </SelectionBar>
  );
  // Outside the shell (a test) there is no slot to wait for.
  return context ? context.slot && createPortal(bar, context.slot) : bar;
}

/**
 * After the checkbox used last: a button that only shows with the focus and jumps to the actions. With
 * the keyboard they come after the whole list. Its parent is `relative`.
 */
export function SelectionSkip({ tickKey, selection }: { tickKey: string; selection: RowSelection }) {
  if (selection.lastUsed !== tickKey || selection.ids.length === 0) return null;
  return (
    <button
      type="button"
      className="sr-only text-sm text-ink focus:not-sr-only focus:absolute focus:top-6 focus:left-0 focus:z-10 focus:border focus:border-line-strong focus:bg-raised focus:px-3 focus:py-2 focus:whitespace-nowrap"
      onClick={() => selection.barRef.current?.focus()}
    >
      {m.selection_skip()}
    </button>
  );
}

/** The checkbox of a row, or of a "select all", with its way to the actions. */
export function SelectionTick({
  tickKey,
  selection,
  ...props
}: {
  tickKey: string;
  selection: RowSelection;
  checked: boolean;
  onChange: () => void;
  'aria-label': string;
}) {
  return (
    <span className="relative flex">
      <Checkbox ref={selection.lastUsed === tickKey ? selection.tickRef : undefined} {...props} />
      <SelectionSkip tickKey={tickKey} selection={selection} />
    </span>
  );
}

/** The actions that do not fit in the bar, in a sheet with room to say why one is off. */
export function SelectionMore({ disabled, children }: { disabled?: boolean; children: ReactNode }) {
  return (
    <DialogPanel
      title={m.selection_more_title()}
      trigger={
        <Button variant="outline" className="max-lg:px-3" disabled={disabled}>
          {m.selection_more()}
        </Button>
      }
    >
      {(close) => (
        <div className="grid gap-5">
          {children}
          <Button variant="ghost" className="justify-self-end" onClick={close}>
            {m.action_close()}
          </Button>
        </div>
      )}
    </DialogPanel>
  );
}

/** A button of the sheet with the reason it is off under it, as text: a phone shows no `title`. */
export function ExplainedAction({
  reason,
  children,
}: {
  reason?: string;
  /** Takes the id for the button's `aria-describedby`. */
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid justify-items-start gap-2">
      {children(reason ? id : undefined)}
      {reason && (
        <p id={id} className="text-sm text-muted-foreground">
          {reason}
        </p>
      )}
    </div>
  );
}
