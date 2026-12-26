import { m } from '@dqfinance/i18n/messages';
import { AmountField } from '@dqfinance/ui/amount-field';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: AmountField });

const currency = <span className="label-mono text-muted-foreground">EUR</span>;

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <AmountField id="empty" className="w-full" label={m.label_amount()}>
          {currency}
        </AmountField>
      </Specimen>
      <Specimen name="filled, with description">
        <AmountField
          id="filled"
          className="w-full"
          label={m.label_primary_amount({ currency: 'EUR' })}
          description={m.transactions_foreign_hint({ currency: 'EUR' })}
          defaultValue="1248.5"
        >
          {currency}
        </AmountField>
      </Specimen>
      <Specimen name="focus" force="focus">
        <AmountField id="focus" className="w-full" label={m.label_amount()} defaultValue="48.2">
          {currency}
        </AmountField>
      </Specimen>
      <Specimen name="disabled">
        <AmountField id="disabled" className="w-full" label={m.label_amount()} defaultValue="48.2" disabled>
          {currency}
        </AmountField>
      </Specimen>
      <Specimen name="invalid">
        <AmountField id="invalid" className="w-full" label={m.label_amount()} defaultValue="-3" aria-invalid>
          {currency}
        </AmountField>
      </Specimen>
    </Specimens>
  ),
});
