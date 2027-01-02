import { m } from '@dqfinance/i18n/messages';
import { Counter } from '@dqfinance/ui/counter';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Counter });

const counts = [1, 12, 99, 100];

export const Counts = meta.story({
  render: () => (
    <Specimens>
      {counts.map((count) => (
        <Specimen key={count} name={String(count)}>
          <Counter count={count} label={m.inbox_count({ count })} />
        </Specimen>
      ))}
    </Specimens>
  ),
});
