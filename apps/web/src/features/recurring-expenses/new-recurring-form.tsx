import { useState } from 'react';
import { findSource, sourceKey as keyOf, useOpenSources } from '#/features/accounts/sources';
import { SourceSelect } from '#/features/accounts/source-select';
import { useCategories } from '#/features/categories/categories-api';
import { useSettings } from '#/features/settings/settings-api';
import { changedFields } from '#/shared/changed-fields';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { amountInput, frequencies } from '#/shared/recurring-form';
import { NextDueField } from '#/shared/ui/next-due-field';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import {
  useCreateRecurringExpense,
  useUpdateRecurringExpense,
  type NewRecurringExpense,
  type RecurringExpense,
  type RecurringExpensePatch,
} from './recurring-expenses-api';

/** What changed, with what cannot travel alone: a new account or currency gives the amount a new meaning. */
function expensePatch(expense: RecurringExpense, values: Required<EditedExpense>): RecurringExpensePatch {
  const { source, currency, amount } = values;
  const patch: RecurringExpensePatch = changedFields(
    {
      name: expense.name,
      amount: expense.amount,
      source: { type: expense.source.type, id: expense.source.id },
      currency: expense.currency,
      categoryId: expense.category.id,
      frequency: expense.frequency,
      nextDueOn: expense.nextDueOn,
    },
    values,
  );
  if (patch.source || patch.currency) Object.assign(patch, { source, currency, amount });
  if (patch.nextDueOn || patch.frequency) patch.expectedDueOn = expense.nextDueOn;
  return patch;
}

type EditedExpense = Omit<RecurringExpensePatch, 'expectedDueOn'>;

/** Creates a recurring expense, or corrects the one in `expense`. */
export function RecurringExpenseForm({
  close,
  expense: openedOn,
  defaultSourceKey = '',
  defaultCategoryId: prefilledCategoryId,
  name,
  amount,
  frequency,
  startsOn,
  defaultCurrency = '',
  linkMovements,
}: {
  close: () => void;
  expense?: RecurringExpense;
  defaultSourceKey?: string;
  defaultCategoryId?: string;
  /** The values a detected subscription prefills; absent, the form starts empty as before. */
  name?: string;
  amount?: number;
  frequency?: NewRecurringExpense['frequency'];
  startsOn?: string;
  defaultCurrency?: string;
  linkMovements?: string[];
}) {
  const { sources } = useOpenSources(openedOn ? [keyOf(openedOn.source)] : []);
  const settings = useSettings();
  // A prefilled cost needs its system category, which the picker hides by default.
  const categories = useCategories('expense', Boolean(prefilledCategoryId ?? openedOn));
  const create = useCreateRecurringExpense();
  const update = useUpdateRecurringExpense();
  const save = openedOn ? update : create;
  // The list can refresh behind the open form; what the user changed is measured from what they saw.
  const [expense] = useState(openedOn);
  const defaultCategoryId = expense?.category.id ?? prefilledCategoryId;
  const [sourceKey, setSourceKey] = useState(expense ? keyOf(expense.source) : defaultSourceKey);
  const [currency, setCurrency] = useState(expense?.currency ?? defaultCurrency);

  const source = findSource(sources, sourceKey);
  const isCreditCard = source?.cardKind === 'credit';
  const chargeCurrency = (isCreditCard && currency) || source?.currency || '';
  // The accounts may still be loading.
  const amountCurrency = chargeCurrency || expense?.currency;
  const keepsCurrency = amountCurrency === expense?.currency;
  const editedAmount = keepsCurrency ? expense?.amount : undefined;
  const pickableCategories = (categories.data ?? []).filter(
    (category) => !category.systemKey || category.id === defaultCategoryId,
  );
  const initialCategoryId = defaultCategoryId ?? pickableCategories[0]?.id;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source) return;
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get('name')),
      amount: Number(form.get('amount')),
      source: source.ref,
      categoryId: String(form.get('categoryId')),
      frequency: String(form.get('frequency')) as NewRecurringExpense['frequency'],
    };
    if (expense) {
      const nextDueOn = String(form.get('nextDueOn'));
      update.mutate(
        { id: expense.id, json: expensePatch(expense, { ...values, currency: chargeCurrency, nextDueOn }) },
        {
          onSuccess: () => {
            close();
            toast.success(m.toast_recurring_updated());
          },
        },
      );
      return;
    }
    create.mutate(
      {
        ...values,
        currency: isCreditCard && chargeCurrency !== source.currency ? chargeCurrency : undefined,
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
          <Input
            id="recurring-name"
            name="name"
            defaultValue={expense?.name ?? name}
            required
            maxLength={80}
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="recurring-amount">
              {expense ? `${m.label_amount()} (${amountCurrency})` : m.label_amount()}
            </FieldLabel>
            {/* An edit into another currency empties the amount: the old figure means something else there. */}
            <Input
              key={expense ? amountCurrency : undefined}
              id="recurring-amount"
              name="amount"
              defaultValue={expense ? editedAmount : amount}
              {...amountInput}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="recurring-frequency">{m.label_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue={expense?.frequency ?? frequency ?? 'monthly'}>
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
                {[...new Set([...(settings.data?.currencies ?? []), chargeCurrency])].map((code) => (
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
        {expense ? (
          <NextDueField id="recurring-next-on" defaultValue={expense.nextDueOn} />
        ) : (
          <Field>
            <FieldLabel htmlFor="recurring-starts-on">{m.recurring_starts_on()}</FieldLabel>
            <Input id="recurring-starts-on" name="startsOn" type="date" defaultValue={startsOn ?? today()} required />
            <FieldDescription>{m.recurring_starts_on_hint()}</FieldDescription>
          </Field>
        )}
        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={save.isPending || !sourceKey || (expense && (!source || !categories.data))}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {expense ? m.action_save() : m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
