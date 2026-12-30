import { useState } from 'react';
import { m } from '@dqfinance/i18n/messages';
import { WrappingInput } from '@dqfinance/ui/wrapping-input';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: WrappingInput });

const LONG = 'PAGO MOVIL EN MERCADO CENTRAL VALENCIA TARJ 1234 AUT 802518';
const UNBROKEN = 'TRANSF/SEPA/ES00ORDENANTE0000000000REF202612300000000001234567890ABCDEF';

/** It takes its value from outside, so each specimen keeps its own to be typed in. */
function Example({ initial, disabled, invalid }: { initial: string; disabled?: boolean; invalid?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <WrappingInput
      aria-label={m.label_title()}
      placeholder={m.label_expense()}
      value={value}
      disabled={disabled}
      aria-invalid={invalid}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <Example initial="" />
      </Specimen>
      <Specimen name="one line">
        <Example initial={m.category_default_food()} />
      </Specimen>
      <Specimen name="wrapped">
        <Example initial={LONG} />
      </Specimen>
      <Specimen name="no spaces">
        <Example initial={UNBROKEN} />
      </Specimen>
      <Specimen name="hover" force="hover">
        <Example initial={LONG} />
      </Specimen>
      <Specimen name="focus" force="focus">
        <Example initial={LONG} />
      </Specimen>
      <Specimen name="disabled">
        <Example initial={LONG} disabled />
      </Specimen>
      <Specimen name="invalid">
        <Example initial={LONG} invalid />
      </Specimen>
    </Specimens>
  ),
});
