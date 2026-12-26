import { Skeleton } from '@dqfinance/ui/skeleton';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Skeleton });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="line">
        <Skeleton className="h-4 w-40" />
      </Specimen>
      <Specimen name="block">
        <Skeleton className="h-56 w-full" />
      </Specimen>
    </Specimens>
  ),
});
