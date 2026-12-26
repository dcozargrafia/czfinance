import { m } from '@dqfinance/i18n/messages';
import { Separator } from '@dqfinance/ui/separator';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Separator });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="horizontal">
        <Separator />
      </Specimen>
      <Specimen name="vertical">
        <div className="flex h-5 items-center gap-4 text-sm">
          {m.overview_assets()}
          <Separator orientation="vertical" />
          {m.overview_liabilities()}
        </div>
      </Specimen>
    </Specimens>
  ),
});
