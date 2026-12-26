import { m } from '@dqfinance/i18n/messages';
import { Badge } from '@dqfinance/ui/badge';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Badge });

const variants = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const;

export const Variants = meta.story({
  render: () => (
    <Specimens>
      {variants.map((variant) => (
        <Specimen key={variant} name={variant}>
          <Badge variant={variant}>{m.label_in_transit()}</Badge>
          <Badge variant={variant}>EUR</Badge>
        </Specimen>
      ))}
    </Specimens>
  ),
});
