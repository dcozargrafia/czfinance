import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: ListSkeleton });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="default" wide>
        <div className="w-full">
          <ListSkeleton />
        </div>
      </Specimen>
      <Specimen name="rows={2}" wide>
        <div className="w-full">
          <ListSkeleton rows={2} />
        </div>
      </Specimen>
    </Specimens>
  ),
});
