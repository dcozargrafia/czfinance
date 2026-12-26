import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Spinner });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="alone">
        <Spinner />
      </Specimen>
      <Specimen name="in a pending button">
        <Button disabled>
          <Spinner />
          {m.transactions_submit()}
        </Button>
      </Specimen>
    </Specimens>
  ),
});
