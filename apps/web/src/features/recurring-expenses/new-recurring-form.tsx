import { useState } from 'react';
import { findSource, useSources } from '#/features/accounts/sources';
import { SourceSelect } from '#/features/accounts/source-select';
import { useCategories } from '#/features/categories/categories-api';
import { ContactField, useContactId } from '#/features/counterparties/contact-field';
import { useCounterparties } from '#/features/counterparties/counterparties-api';
import { useSettings } from '#/features/settings/settings-api';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { amountInput, frequencies } from '#/shared/recurring-form';
import { Button } from '#/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '#/shared/ui/field';
import { Input } from '#/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/shared/ui/select';
import { Spinner } from '#/shared/ui/spinner';
import { toast } from 'sonner';
import { useCreateRecurringExpense, type NewRecurringExpense } from './recurring-expenses-api';

export function NewRecurringForm({
  close,
  defaultSourceKey = '',
  defaultCategoryId,
  name,
  amount,
  frequency,
  counterpartyId,
  startsOn,
  defaultCurrency,
  linkMovements,
}: {
  close: () => void;
  defaultSourceKey?: string;
  defaultCategoryId?: string;
  /** The values a detected subscription prefills; absent, the form starts empty as before. */
  name?: string;
  amount?: number;
  frequency?: NewRecurringExpense['frequency'];
  counterpartyId?: string;
  startsOn?: string;
  defaultCurrency?: string;
  linkMovements?: string[];
}) {
  const { sources } = useSources();
  const settings = useSettings();
  // A prefilled cost needs its system category, which the picker hides by default.
  const categories = useCategories('expense', Boolean(defaultCategoryId));
  const contacts = useCounterparties({});
  const contactId = useContactId();
  const create = useCreateRecurringExpense();
  const [sourceKey, setSourceKey] = useState(defaultSourceKey);
  const [currency, setCurrency] = useState(defaultCurrency ?? '');
  const [failed, setFailed] = useState<string>();
  const prefilledContact = counterpartyId
    ? (contacts.data ?? []).find((contact) => contact.id === counterpartyId)
    : undefined;

  const source = findSource(sources, sourceKey);
  const isCreditCard = source?.cardKind === 'credit';
  const chargeCurrency = currency || source?.currency || '';
  const pickableCategories = (categories.data ?? []).filter(
    (category) => !category.systemKey || category.id === defaultCategoryId,
  );
  const initialCategoryId = defaultCategoryId ?? pickableCategories[0]?.id;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source) return;
    const form = new FormData(event.currentTarget);
    // A prefilled contact is the one the recurring expense keeps; otherwise the typed name is resolved.
    let resolvedCounterpartyId = counterpartyId;
    if (!resolvedCounterpartyId) {
      try {
        resolvedCounterpartyId = await contactId(String(form.get('counterparty') ?? ''));
      } catch (thrown) {
        // Show contact lookup failures inline too.
        setFailed(thrown instanceof Error ? thrown.message : String(thrown));
        return;
      }
    }
    setFailed(undefined);
    create.mutate(
      {
        name: String(form.get('name')),
        amount: Number(form.get('amount')),
        source: source.ref,
        currency: isCreditCard && chargeCurrency !== source.currency ? chargeCurrency : undefined,
        categoryId: String(form.get('categoryId')),
        counterpartyId: resolvedCounterpartyId,
        frequency: String(form.get('frequency')) as NewRecurringExpense['frequency'],
        startsOn: String(form.get('startsOn')),
        linkMovements,
      },
      {
        onSuccess: () => {
          close();
          toast.success(m.toast_recurring_created());
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="recurring-name">{m.label_name()}</FieldLabel>
          <Input id="recurring-name" name="name" defaultValue={name} required maxLength={80} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="recurring-amount">{m.label_amount()}</FieldLabel>
            <Input id="recurring-amount" name="amount" defaultValue={amount} {...amountInput} />
          </Field>
          <Field>
            <FieldLabel htmlFor="recurring-frequency">{m.label_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue={frequency ?? 'monthly'}>
              <SelectTrigger id="recurring-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {frequencies.map((frequency) => (
                  <SelectItem key={frequency.value} value={frequency.value}>
                    {frequency.label()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <SourceSelect
          id="recurring-source"
          label={m.label_source()}
          options={sources}
          value={sourceKey}
          onChange={(key) => {
            setSourceKey(key);
            setCurrency('');
          }}
        />
        {isCreditCard && (
          <Field>
            <FieldLabel htmlFor="recurring-currency">{m.label_currency()}</FieldLabel>
            <Select value={chargeCurrency} onValueChange={setCurrency}>
              <SelectTrigger id="recurring-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(settings.data?.currencies ?? [source!.currency]).map((code) => (
                  <SelectItem key={code} value={code}>
                    {code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="recurring-category">{m.label_category()}</FieldLabel>
          {/* The key re-picks the initial category once the list loads, like the native select did. */}
          <Select key={initialCategoryId} name="categoryId" defaultValue={initialCategoryId} required>
            <SelectTrigger id="recurring-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pickableCategories.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {counterpartyId ? (
          <Field>
            <FieldLabel htmlFor="recurring-counterparty">{`${m.label_contact()} (${m.label_optional()})`}</FieldLabel>
            <Input id="recurring-counterparty" value={prefilledContact?.name ?? ''} readOnly />
          </Field>
        ) : (
          <ContactField id="recurring-counterparty" />
        )}
        <Field>
          <FieldLabel htmlFor="recurring-starts-on">{m.recurring_starts_on()}</FieldLabel>
          <Input id="recurring-starts-on" name="startsOn" type="date" defaultValue={startsOn ?? today()} required />
          <FieldDescription>{m.recurring_starts_on_hint()}</FieldDescription>
        </Field>
        <FieldError>{failed ?? create.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={create.isPending || !sourceKey}>
            {create.isPending && <Spinner data-icon="inline-start" />}
            {m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
