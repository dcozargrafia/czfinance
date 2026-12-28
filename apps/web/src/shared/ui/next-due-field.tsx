import { m } from '#/shared/i18n';
import { Field, FieldDescription, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';

/** The one date an edit of a recurring row changes; the day of the later ones follows it. */
export function NextDueField({ id, defaultValue }: { id: string; defaultValue: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{m.recurring_next_on()}</FieldLabel>
      <Input id={id} name="nextDueOn" type="date" defaultValue={defaultValue} required />
      <FieldDescription>{m.recurring_next_on_hint()}</FieldDescription>
    </Field>
  );
}
