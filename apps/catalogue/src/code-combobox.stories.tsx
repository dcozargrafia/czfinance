import { m } from '@dqfinance/i18n/messages';
import { CodeCombobox } from '@dqfinance/ui/code-combobox';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import preview from '../.storybook/preview';
import { countries, currencies } from './shared/sample-data';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: CodeCombobox });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <Field>
          <FieldLabel htmlFor="country">{m.label_country()}</FieldLabel>
          <CodeCombobox id="country" items={countries()} />
        </Field>
      </Specimen>
      <Specimen name="chosen">
        <Field>
          <FieldLabel htmlFor="currency">{m.label_currency()}</FieldLabel>
          <CodeCombobox id="currency" items={currencies()} defaultValue="COP" />
        </Field>
      </Specimen>
      <Specimen name="hover" force="hover">
        <Field>
          <FieldLabel htmlFor="hovered">{m.label_currency()}</FieldLabel>
          <CodeCombobox id="hovered" items={currencies()} defaultValue="COP" />
        </Field>
      </Specimen>
      <Specimen name="focus" force="focus">
        <Field>
          <FieldLabel htmlFor="focused">{m.label_currency()}</FieldLabel>
          <CodeCombobox id="focused" items={currencies()} defaultValue="COP" />
        </Field>
      </Specimen>
    </Specimens>
  ),
});
