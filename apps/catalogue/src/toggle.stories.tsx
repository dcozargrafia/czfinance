import { m } from '@dqfinance/i18n/messages';
import { Toggle } from '@dqfinance/ui/toggle';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Toggle });

const variants = ['default', 'outline'] as const;

export const Variants = meta.story({
  render: () => (
    <Specimens>
      {variants.map((variant) => (
        <Specimen key={variant} name={`${variant}, off and on`}>
          <Toggle variant={variant}>{m.period_month()}</Toggle>
          <Toggle variant={variant} defaultPressed>
            {m.period_month()}
          </Toggle>
        </Specimen>
      ))}
      <Specimen name="hover" force="hover">
        <Toggle variant="outline">{m.period_month()}</Toggle>
      </Specimen>
      <Specimen name="focus" force="focus">
        <Toggle variant="outline">{m.period_month()}</Toggle>
      </Specimen>
      <Specimen name="disabled">
        <Toggle variant="outline" disabled>
          {m.period_month()}
        </Toggle>
        <Toggle variant="outline" defaultPressed disabled>
          {m.period_month()}
        </Toggle>
      </Specimen>
      <Specimen name="sizes: sm, default, lg">
        <Toggle variant="outline" size="sm">
          {m.period_month()}
        </Toggle>
        <Toggle variant="outline">{m.period_month()}</Toggle>
        <Toggle variant="outline" size="lg">
          {m.period_month()}
        </Toggle>
      </Specimen>
    </Specimens>
  ),
});
