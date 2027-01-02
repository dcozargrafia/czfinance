import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useOpenSources, findSource, sourceKey as keyOf } from '#/features/accounts/sources';
import { authClient } from '#/features/auth/auth-client';
import { SourceSelect } from '#/features/accounts/source-select';
import { useCategories } from '#/features/categories/categories-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { useSettings } from '#/features/settings/settings-api';
import { isoToDay, movementDayToIso, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { AmountField } from '@dqfinance/ui/amount-field';
import { Button } from '@dqfinance/ui/button';
import { Checkbox } from '@dqfinance/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { Spinner } from '@dqfinance/ui/spinner';
import { Textarea } from '@dqfinance/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { toast } from 'sonner';
import { readLastSource, rememberLastSource } from '#/shared/last-source';
import { countedSide } from './counted-side';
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
  transaction,
  fixedType,
  expected,
}: {
  close: () => void;
  transaction?: Transaction;
  /** The quick entry dialog provides its own operation selector. */
  fixedType?: NewTransaction['type'];
  /** The expected income this one is, when the user said so: it proposes its amount and settles its date. */
  expected?: { id: string; dueOn: string; amount: number; currency: string };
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
  const [refund, setRefund] = useState(transaction?.refund ?? false);
  // Money the user expected is pay, not a purchase that comes back.
  const canBeRefund = type === 'income' && !expected;
  const isRefund = canBeRefund && refund;
  const side = countedSide({ type, refund: isRefund });
  // The months to offer: the usual ones, plus the ones this movement already has.
  const installmentOptions = [
    ...new Set([3, 6, 12, transaction?.installmentMonths ?? 0].filter((months) => months > 0)),
  ].sort((a, b) => a - b);
  const open = useOpenSources(transaction ? [keyOf(transaction.source)] : []);
  // Its amount is in its own currency, and money on a credit card is a refund.
  const sources = expected
    ? open.sources.filter((option) => option.currency === expected.currency && option.cardKind !== 'credit')
    : open.sources;
  const settings = useSettings();
  const categories = useCategories(side);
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
  // A closed account keeps the money and the date of its movements; the rest still changes.
  const locked = Boolean(transaction && source?.closed);
  const isCreditCard = source?.cardKind === 'credit';
  const chargeCurrency = currency || source?.currency || '';
  const isForeign = Boolean(isCreditCard && source && chargeCurrency !== source.currency);
  // Only a new movement asks for the source's history: an edit keeps the category it has.
  const history = useQuery({
    ...transactionsQuery({
      type: side,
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
    const labels = {
      categoryId: String(form.get('categoryId')),
      excluded,
      refund: isRefund,
    };
    const values = {
      type,
      amount: Number(form.get('amount')),
      source: source.ref,
      primaryAmount: isForeign ? Number(form.get('primaryAmount')) : undefined,
      ...labels,
    };
    const title = String(form.get('title'));
    const description = String(form.get('description'));
    // Only an expense can be spread over months; "none" leaves the movement paid in one go.
    const months = type === 'expense' && installments !== 'none' ? Number(installments) : undefined;
    if (transaction) {
      update.mutate(
        {
          id: transaction.id,
          json: {
            // The locked fields are off, so the form holds no value for them.
            ...(locked
              ? labels
              : {
                  ...values,
                  // An edit always names the currency: leaving it out would keep a foreign one.
                  currency: chargeCurrency,
                  // An unchanged day keeps the original time, and with it the order within the day.
                  occurredAt: day === originalDay ? undefined : movementDayToIso(day),
                }),
            title: title || null,
            description: description || null,
            // An edit that leaves the field alone keeps the months it had; picking "in one go"
            // puts the expense back in one payment.
            installmentMonths: months ?? null,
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
        title: title || undefined,
        description: description || undefined,
        installmentMonths: months,
        occurredAt: movementDayToIso(day),
        expectedIncome: expected && { id: expected.id, dueOn: expected.dueOn },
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
            disabled={locked}
            value={type}
            onValueChange={(value) => setType(value as NewTransaction['type'])}
          >
            <ToggleGroupItem value="expense">{m.label_expense()}</ToggleGroupItem>
            <ToggleGroupItem value="income">{m.label_income()}</ToggleGroupItem>
          </ToggleGroup>
        )}

        <AmountField
          id="transaction-amount"
          name="amount"
          label={m.label_amount()}
          min="0.01"
          defaultValue={transaction?.amount ?? expected?.amount}
          required
          disabled={locked}
          autoFocus
        >
          {source && <span className="label-mono shrink-0 text-muted-foreground">{source.currency}</span>}
        </AmountField>

        <SourceSelect
          id="transaction-source"
          label={m.label_source()}
          hint={locked ? m.transactions_closed_source() : m.transactions_pick_source()}
          disabled={locked}
          options={sources}
          value={sourceKey}
          onChange={(key) => {
            setSourceKey(key);
            setCurrency('');
          }}
        />

        {canBeRefund && (
          <div className="grid gap-1">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                name="refund"
                checked={refund}
                onChange={(event) => setRefund(event.target.checked)}
                aria-describedby="transaction-refund-hint"
              />
              <span>{m.transactions_refund_toggle()}</span>
            </label>
            <FieldDescription id="transaction-refund-hint">{m.transactions_refund_hint()}</FieldDescription>
          </div>
        )}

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
              disabled={locked}
              className="tabular-nums"
            />
            <FieldDescription>{m.transactions_foreign_hint({ currency: source!.currency })}</FieldDescription>
          </Field>
        )}

        <TransactionDetails compact={!transaction}>
          <Field>
            <FieldLabel htmlFor="transaction-date">{m.label_date()}</FieldLabel>
            <Input
              id="transaction-date"
              name="date"
              type="date"
              defaultValue={originalDay ?? today()}
              max={today()}
              required
              disabled={locked}
            />
          </Field>

          {isCreditCard && (
            <Field>
              <FieldLabel htmlFor="transaction-currency">{m.label_currency()}</FieldLabel>
              <Select value={chargeCurrency} onValueChange={setCurrency} disabled={locked}>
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
            <Checkbox name="excluded" checked={excluded} onChange={(event) => setExcluded(event.target.checked)} />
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

/** Folds the optional fields of a new movement. */
function TransactionDetails({ compact, children }: { compact: boolean; children: ReactNode }) {
  if (!compact) return children;

  return (
    <details>
      <summary className="label-mono cursor-pointer text-muted-foreground">{m.transactions_more_details()}</summary>
      <FieldGroup className="mt-4 gap-5">{children}</FieldGroup>
    </details>
  );
}
