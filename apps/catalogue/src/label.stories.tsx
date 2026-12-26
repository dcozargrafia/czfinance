import { m } from '@dqfinance/i18n/messages';
import { Input } from '@dqfinance/ui/input';
import { Label } from '@dqfinance/ui/label';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Label });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="default">
        <Label htmlFor="name">{m.label_name()}</Label>
        <Input id="name" />
      </Specimen>
      <Specimen name="in a disabled group">
        <div className="group" data-disabled="true">
          <Label>{m.label_name()}</Label>
        </div>
      </Specimen>
    </Specimens>
  ),
});
