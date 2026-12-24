import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useSources, findSource, sourceKey as keyOf } from '#/features/accounts/sources';
import { authClient } from '#/features/auth/auth-client';
import { SourceSelect } from '#/features/accounts/source-select';
import { useCategories } from '#/features/categories/categories-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { useCounterparties } from '#/features/counterparties/counterparties-api';
import { useSettings } from '#/features/settings/settings-api';
import { dayToIso, isoToDay, movementDayToIso, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { Button } from '#/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '#/shared/ui/field';
import { Input } from '#/shared/ui/input';
import { Label } from '#/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/shared/ui/select';
import { Spinner } from '#/shared/ui/spinner';
import { Textarea } from '#/shared/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '#/shared/ui/toggle-group';
import { toast } from 'sonner';
import { readLastSource, rememberLastSource } from '#/shared/last-source';
import { initialSourceKey, mostUsedCategoryId } from './quick-defaults';
import {
  transactionsQuery,
  useCreateTransaction,
  useUpdateTransaction,
  type NewTransaction,
  type Transaction,
} from './transactions-api';

/** How many recent movements of a source decide the category it proposes. */
const CATEGORY_HISTORY = 50;

/**
 * Records a movement, or edits one when `transaction` is given (its values prefill the fields).
 * A new movement proposes its source and category and folds the optional fields, so an expense
 * takes an amount and one tap; an edit shows every field.
 * Content is unmounted when the dialog closes, so this state resets on every open.
 */
export default function TransactionForm({
  close,
  defaultCounterpartyId,
  transaction,
  fixedType,
}: {
  close: () => void;
  defaultCounterpartyId?: string;
  transaction?: Transaction;
  /** The quick entry dialog provides its own operation selector. */
  fixedType?: NewTransaction['type'];
}) {
  const [selectedType, setType] = useState<NewTransaction['type']>(transaction?.type ?? 'expense');
  const type = fixedType ?? selectedType;
  const userId = authClient.useSession().data?.user.id;
  // null until the user picks one: until then the source is the proposed one.
  const [pickedSourceKey, setSourceKey] = useState<string | null>(transaction ? keyOf(transaction.source) : null);
  const [pickedCategoryId, setCategoryId] = useState<string | null>(transaction ? transaction.category.id : null);
  const [currency, setCurrency] = useState(transaction?.currency ?? '');
  // The months the expense is spread over; "none" means it is paid in one go.
  const [installments, setInstallments] = useState(
    transaction?.installmentMonths ? String(transaction.installmentMonths) : 'none',
  );
  const [excluded, setExcluded] = useState(transaction?.excluded ?? false);
  // The months to offer: the usual ones, plus the ones this movement already has.
  const installmentOptions = [
    ...new Set([3, 6, 12, transaction?.installmentMonths ?? 0].filter((months) => months > 0)),
  ].sort((a, b) => a - b);
  const { sources } = useSources();
  const settings = useSettings();
  const categories = useCategories(type);
  const counterparties = useCounterparties();
  const create = useCreateTransaction();
  const update = useUpdateTransaction();
  const save = transaction ? update : create;

  const sourceKey =
    pickedSourceKey ??
    initialSourceKey(
      sources.map((option) => option.key),
      userId ? readLastSource(userId, type) : null,
    );
  const source = findSource(sources, sourceKey);
  const isCreditCard = source?.cardKind === 'credit';
  const chargeCurrency = currency || source?.currency || '';
  const isForeign = Boolean(isCreditCard && source && chargeCurrency !== source.currency);
  // Only a new movement asks for the source's history: an edit keeps the category it has.
  const history = useQuery({
    ...transactionsQuery({
      type,
      sourceType: source?.ref.type,
      sourceId: source?.ref.id,
      limit: CATEGORY_HISTORY,
    }),
    enabled: !transaction && Boolean(source),
  });
  const offeredIds = (categories.data ?? []).map((category) => category.id);
  // A category the user picked stays, even when the history answers later; one the list no longer
  // offers (an edit that changed type) gives way to the proposal, or to the first category.
  const categoryId =
    (pickedCategoryId && offeredIds.includes(pickedCategoryId) ? pickedCategoryId : undefined) ??
    mostUsedCategoryId(history.data ?? [], offeredIds) ??
    offeredIds[0] ??
    '';
  // A tap on Save before the history answers would record the fallback instead of the proposal.
  const awaitingProposal = !pickedCategoryId && history.isLoading;
  const originalDay = transaction && isoToDay(transaction.occurredAt);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source) return;
    const form = new FormData(event.currentTarget);
    const day = String(form.get('date'));
    const values = {
      type,
      amount: Number(form.get('amount')),
      source: source.ref,
      primaryAmount: isForeign ? Number(form.get('primaryAmount')) : undefined,
      categoryId: String(form.get('categoryId')),
      excluded,
    };
    const counterpartyId = String(form.get('counterpartyId'));
    const title = String(form.get('title'));
    const description = String(form.get('description'));
    // Only an expense can be spread over months; "none" leaves the movement paid in one go.
    const months = type === 'expense' && installments !== 'none' ? Number(installments) : undefined;
    if (transaction) {
      update.mutate(
        {
          id: transaction.id,
          json: {
            ...values,
            // An edit always names the currency: leaving it out would keep a foreign one.
            currency: chargeCurrency,
            counterpartyId: counterpartyId || null,
            title: title || null,
            description: description || null,
            // An edit that leaves the field alone keeps the months it had; picking "in one go"
            // puts the expense back in one payment.
            installmentMonths: months ?? null,
            // An unchanged day keeps the original time, and with it the order within the day.
            occurredAt: day === originalDay ? undefined : dayToIso(day),
          },
        },
        {
          onSuccess: () => {
            close();
            toast.success(m.toast_transaction_updated());
          },
        },
      );
      return;
    }
    create.mutate(
      {
        ...values,
        currency: isForeign ? chargeCurrency : undefined,
        counterpartyId: counterpartyId || undefined,
        title: title || undefined,
        description: description || undefined,
        installmentMonths: months,
        occurredAt: movementDayToIso(day),
      },
      {
        onSuccess: () => {
          if (userId) rememberLastSource(userId, type, source.key);
          close();
          toast.success(m.toast_transaction_created());
        },
      },
    );
  }

  if (sources.length === 0) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">{m.transactions_no_sources()}</p>
        <div className="flex justify-end">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_close()}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-5">
        {!fixedType && (
          <ToggleGroup
            type="single"
            className="w-full"
            aria-label={m.label_kind()}
            value={type}
            onValueChange={(value) => setType(value as NewTransaction['type'])}
          >
            <ToggleGroupItem value="expense">{m.label_expense()}</ToggleGroupItem>
            <ToggleGroupItem value="income">{m.label_income()}</ToggleGroupItem>
          </ToggleGroup>
        )}

        {/* The amount comes first and large: recording must take seconds. Focus shows on the line below. */}
        <div className="grid gap-2 border-b border-line pb-3 transition-colors has-focus-visible:border-signal">
          <Label htmlFor="transaction-amount">{m.label_amount()}</Label>
          <div className="flex items-baseline gap-3">
            <input
              id="transaction-amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              placeholder="0"
              defaultValue={transaction?.amount}
              required
              autoFocus
              className="type-title w-full min-w-0 [appearance:textfield] bg-transparent font-medium text-ink tabular-nums placeholder:text-muted-foreground focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            {source && <span className="label-mono shrink-0 text-muted-foreground">{source.currency}</span>}
          </div>
        </div>

        <SourceSelect
          id="transaction-source"
          label={m.label_source()}
          hint={m.transactions_pick_source()}
          options={sources}
          value={sourceKey}
          onChange={(key) => {
            setSourceKey(key);
            setCurrency('');
          }}
        />

        <Field>
          <FieldLabel htmlFor="transaction-category">{m.label_category()}</FieldLabel>
          {/* Like the native select it replaces, a category is always chosen. */}
          <Select name="categoryId" value={categoryId} onValueChange={setCategoryId} required>
            <SelectTrigger id="transaction-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(categories.data ?? []).map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  <span className="flex items-center gap-2">
                    <CategoryMark icon={category.icon} color={category.color} />
                    {category.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {isForeign && (
          <Field>
            <FieldLabel htmlFor="transaction-primary">
              {m.label_primary_amount({ currency: source!.currency })}
            </FieldLabel>
            <Input
              id="transaction-primary"
              name="primaryAmount"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              defaultValue={transaction?.primaryAmount ?? undefined}
              required
              className="tabular-nums"
            />
            <FieldDescription>{m.transactions_foreign_hint({ currency: source!.currency })}</FieldDescription>
          </Field>
        )}

        <TransactionDetails compact={!transaction} open={Boolean(defaultCounterpartyId)}>
          <Field>
            <FieldLabel htmlFor="transaction-date">{m.label_date()}</FieldLabel>
            <Input
              id="transaction-date"
              name="date"
              type="date"
              defaultValue={originalDay ?? today()}
              max={today()}
              required
            />
          </Field>

          {isCreditCard && (
            <Field>
              <FieldLabel htmlFor="transaction-currency">{m.label_currency()}</FieldLabel>
              <Select value={chargeCurrency} onValueChange={setCurrency}>
                <SelectTrigger id="transaction-currency">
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

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="excluded"
              className="size-4 accent-signal"
              checked={excluded}
              onChange={(event) => setExcluded(event.target.checked)}
            />
            <span>{m.transactions_excluded_toggle()}</span>
          </label>

          {type === 'expense' && (
            <Field>
              <FieldLabel htmlFor="transaction-installments">{m.transaction_installments()}</FieldLabel>
              <Select value={installments} onValueChange={setInstallments}>
                <SelectTrigger id="transaction-installments">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{m.transaction_installments_none()}</SelectItem>
                  {installmentOptions.map((months) => (
                    <SelectItem key={months} value={String(months)}>
                      {m.transaction_installments_months({ months })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{m.transaction_installments_hint()}</FieldDescription>
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="transaction-counterparty">{`${m.label_contact()} (${m.label_optional()})`}</FieldLabel>
            <Select name="counterpartyId" defaultValue={transaction?.counterparty?.id ?? defaultCounterpartyId ?? ''}>
              <SelectTrigger id="transaction-counterparty">
                <SelectValue placeholder={m.label_none()} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{m.label_none()}</SelectItem>
                {(counterparties.data ?? []).map((contact) => (
                  <SelectItem key={contact.id} value={contact.id}>
                    {contact.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel htmlFor="transaction-title">{`${m.label_title()} (${m.label_optional()})`}</FieldLabel>
            <Input id="transaction-title" name="title" defaultValue={transaction?.title ?? ''} maxLength={120} />
          </Field>

          <Field>
            <FieldLabel htmlFor="transaction-description">{`${m.label_description()} (${m.label_optional()})`}</FieldLabel>
            <Textarea
              id="transaction-description"
              name="description"
              className="font-sans"
              defaultValue={transaction?.description ?? ''}
              maxLength={2000}
            />
          </Field>
        </TransactionDetails>

        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={save.isPending || !sourceKey || awaitingProposal}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {transaction ? m.action_save() : m.transactions_submit()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/** Folds the optional fields of a new movement; `open` starts them unfolded when one is prefilled. */
function TransactionDetails({ compact, open, children }: { compact: boolean; open: boolean; children: ReactNode }) {
  if (!compact) return children;

  return (
    <details open={open}>
      <summary className="label-mono cursor-pointer text-muted-foreground">{m.transactions_more_details()}</summary>
      <FieldGroup className="mt-4 gap-5">{children}</FieldGroup>
    </details>
  );
}
