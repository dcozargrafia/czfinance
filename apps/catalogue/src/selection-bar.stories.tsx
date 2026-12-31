import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { SelectionBar } from '@dqfinance/ui/selection-bar';
import type { ComponentProps } from 'react';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: SelectionBar });

/** A list with a mode for picking rows: the bar is there from the start, and its one way out is Cancel. */
function EmptyBar() {
  return (
    <SelectionBar
      open
      label={m.selection_label()}
      count={m.transactions_selecting()}
      clearLabel={m.action_cancel()}
      onClear={() => {}}
      className="w-full"
    >
      <Button variant="outline" className="max-lg:px-3" disabled>
        {m.selection_more()}
      </Button>
      <Button variant="outline" className="max-lg:flex-1 max-lg:px-3" disabled>
        {m.label_category()}
      </Button>
    </SelectionBar>
  );
}

function Bar({ count, ...props }: { count: number } & Partial<Omit<ComponentProps<typeof SelectionBar>, 'count'>>) {
  return (
    <SelectionBar
      open
      label={m.selection_label()}
      count={m.selection_count({ count })}
      clearLabel={m.selection_clear()}
      onClear={() => {}}
      className="w-full"
      {...props}
    >
      <Button variant="outline" className="max-lg:px-3">
        {m.selection_more()}
      </Button>
      <Button variant="outline" className="max-lg:flex-1 max-lg:px-3">
        {m.inbox_dismiss({ count })}
      </Button>
      <Button className="max-lg:flex-1 max-lg:px-3">{m.inbox_accept({ count })}</Button>
    </SelectionBar>
  );
}

export const States = meta.story({
  render: () => (
    <Specimens>
      <Specimen wide name="open">
        <Bar count={1} />
      </Specimen>
      <Specimen wide name="nothing ticked yet">
        <EmptyBar />
      </Specimen>
      <Specimen wide name="with a note">
        <Bar count={12} note={m.bill_summary_pays({ count: 2 })} />
      </Specimen>
      <Specimen wide name="with an error">
        <Bar count={2} error={m.error_bill_changed()} />
      </Specimen>
    </Specimens>
  ),
});
