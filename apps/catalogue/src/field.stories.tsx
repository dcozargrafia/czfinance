import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Checkbox } from '@dqfinance/ui/checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Field });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="label and control">
        <Field>
          <FieldLabel htmlFor="plain">{m.label_name()}</FieldLabel>
          <Input id="plain" />
        </Field>
      </Specimen>
      <Specimen name="with description">
        <Field>
          <FieldLabel htmlFor="described">{m.product_annual_rate()}</FieldLabel>
          <Input id="described" inputMode="decimal" />
          <FieldDescription>{m.product_annual_rate_hint()}</FieldDescription>
        </Field>
      </Specimen>
      <Specimen name="focus" force="focus">
        <Field>
          <FieldLabel htmlFor="focused">{m.label_name()}</FieldLabel>
          <Input id="focused" />
        </Field>
      </Specimen>
      <Specimen name="disabled">
        <Field data-disabled="true">
          <FieldLabel htmlFor="disabled">{m.label_name()}</FieldLabel>
          <Input id="disabled" defaultValue={m.product_savings()} disabled />
        </Field>
      </Specimen>
      <Specimen name="invalid">
        <Field data-invalid="true">
          <FieldLabel htmlFor="invalid">{m.label_current_password()}</FieldLabel>
          <Input id="invalid" type="password" defaultValue="wrong" aria-invalid />
          <FieldError>{m.error_wrong_password()}</FieldError>
        </Field>
      </Specimen>
      <Specimen name="invalid, several errors">
        <Field data-invalid="true">
          <FieldLabel htmlFor="errors">{m.label_received_amount()}</FieldLabel>
          <Input id="errors" aria-invalid />
          <FieldError errors={[{ message: m.error_received_amount_required() }, { message: m.error_same_source() }]} />
        </Field>
      </Specimen>
      <Specimen name="horizontal">
        <Field orientation="horizontal">
          <Checkbox id="horizontal" />
          <FieldContent>
            <FieldTitle>{m.bank_sync_title()}</FieldTitle>
            <FieldDescription>{m.bank_connections_consent_days({ days: 90 })}</FieldDescription>
          </FieldContent>
        </Field>
      </Specimen>
      <Specimen name="responsive">
        <FieldGroup>
          <Field orientation="responsive">
            <FieldLabel htmlFor="responsive">{m.label_language()}</FieldLabel>
            <Input id="responsive" />
          </Field>
        </FieldGroup>
      </Specimen>
    </Specimens>
  ),
});

export const Form = meta.story({
  render: () => (
    <form className="max-w-md">
      <FieldSet>
        <FieldLegend>{m.label_account()}</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="form-name">{m.label_name()}</FieldLabel>
            <Input id="form-name" />
          </Field>
          <Field>
            <FieldLabel htmlFor="form-email">{m.label_email()}</FieldLabel>
            <Input id="form-email" type="email" />
          </Field>
          <FieldSeparator>{m.label_optional()}</FieldSeparator>
          <Field>
            <FieldLabel htmlFor="form-note">{m.label_note()}</FieldLabel>
            <Input id="form-note" />
          </Field>
          <Button type="button">{m.action_create()}</Button>
        </FieldGroup>
      </FieldSet>
    </form>
  ),
});
