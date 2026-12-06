import { useLocation } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useSources, findSource, sourceKey, type SourceOption, type SourceRef } from '#/features/accounts/sources'
import { SourceSelect } from '#/features/accounts/source-select'
import { useCategories } from '#/features/categories/categories-api'
import { ContactField, useContactId } from '#/features/counterparties/contact-field'
import { IncomeRow, NewIncomeForm } from '#/features/expected-incomes/income-management'
import { useExpectedIncomes } from '#/features/expected-incomes/expected-incomes-api'
import { useSettings } from '#/features/settings/settings-api'
import { sourceLabel } from '#/shared/source-label'
import { formatDay, today } from '#/shared/dates'
import { m } from '#/shared/i18n'
import { formatMoney } from '#/shared/money'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/shared/ui/alert-dialog'
import { Badge } from '#/shared/ui/badge'
import { Button } from '#/shared/ui/button'
import { DialogPanel } from '#/shared/ui/dialog-panel'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/shared/ui/empty'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '#/shared/ui/field'
import { Input } from '#/shared/ui/input'
import { ListSkeleton } from '#/shared/ui/list-skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/shared/ui/select'
import { Eyebrow, PageHeader, Section, rowsClass } from '#/shared/ui/page'
import { Spinner } from '#/shared/ui/spinner'
import { toast } from 'sonner'
import {
  useConfirmRecurring,
  useCreateRecurringExpense,
  useDeleteRecurring,
  useRecurringExpenses,
  useSkipRecurring,
  type NewRecurringExpense,
  type RecurringExpense,
} from './recurring-expenses-api'
import { monthlyTotal } from './monthly-total'
import { MonthlyTotalLabel } from './monthly-total-label'

const frequencies = [
  { value: 'weekly', label: m.frequency_weekly },
  { value: 'monthly', label: m.frequency_monthly },
  { value: 'yearly', label: m.frequency_yearly },
] as const satisfies readonly { value: NewRecurringExpense['frequency']; label: () => string }[]

const amountInput = {
  type: 'number',
  step: '0.01',
  min: '0.01',
  inputMode: 'decimal',
  required: true,
  className: 'tabular-nums',
} as const

function NewRecurringForm({
  close,
  defaultSourceKey = '',
  defaultCategoryId,
}: {
  close: () => void
  defaultSourceKey?: string
  defaultCategoryId?: string
}) {
  const { sources } = useSources()
  const settings = useSettings()
  // A prefilled cost needs its system category, which the picker hides by default.
  const categories = useCategories('expense', Boolean(defaultCategoryId))
  const contactId = useContactId()
  const create = useCreateRecurringExpense()
  const [sourceKey, setSourceKey] = useState(defaultSourceKey)
  const [currency, setCurrency] = useState('')
  const [failed, setFailed] = useState<string>()

  const source = findSource(sources, sourceKey)
  const isCreditCard = source?.cardKind === 'credit'
  const chargeCurrency = currency || source?.currency || ''
  const pickableCategories = (categories.data ?? []).filter(
    (category) => !category.systemKey || category.id === defaultCategoryId,
  )
  const initialCategoryId = defaultCategoryId ?? pickableCategories[0]?.id

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source) return
    const form = new FormData(event.currentTarget)
    let counterpartyId: string | undefined
    try {
      counterpartyId = await contactId(String(form.get('counterparty') ?? ''))
    } catch (thrown) {
      // Show contact lookup failures inline too.
      setFailed(thrown instanceof Error ? thrown.message : String(thrown))
      return
    }
    setFailed(undefined)
    create.mutate(
      {
        name: String(form.get('name')),
        amount: Number(form.get('amount')),
        source: source.ref,
        currency: isCreditCard && chargeCurrency !== source.currency ? chargeCurrency : undefined,
        categoryId: String(form.get('categoryId')),
        counterpartyId,
        frequency: String(form.get('frequency')) as NewRecurringExpense['frequency'],
        startsOn: String(form.get('startsOn')),
      },
      {
        onSuccess: () => {
          close()
          toast.success(m.toast_recurring_created())
        },
      },
    )
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="recurring-name">{m.label_name()}</FieldLabel>
          <Input id="recurring-name" name="name" required maxLength={80} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="recurring-amount">{m.label_amount()}</FieldLabel>
            <Input id="recurring-amount" name="amount" {...amountInput} />
          </Field>
          <Field>
            <FieldLabel htmlFor="recurring-frequency">{m.label_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue="monthly">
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
            setSourceKey(key)
            setCurrency('')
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
        <ContactField id="recurring-counterparty" />
        <Field>
          <FieldLabel htmlFor="recurring-starts-on">{m.recurring_starts_on()}</FieldLabel>
          <Input id="recurring-starts-on" name="startsOn" type="date" defaultValue={today()} required />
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
  )
}

export function PendingRecurringExpenses({ items }: { items: RecurringExpense[] }) {
  const { sources, error } = useSources()
  return (
    <>
      <ul className={rowsClass}>
        {items.map((item) => (
          <PendingItem key={item.id} item={item} source={findSource(sources, sourceKey(item.source))} />
        ))}
      </ul>
      {items.some((item) => item.source.type === 'card') && <FieldError>{error?.message}</FieldError>}
    </>
  )
}

function PendingItem({ item, source }: { item: RecurringExpense; source?: SourceOption }) {
  const { id, name, amount, currency, nextDueOn } = item
  const confirm = useConfirmRecurring()
  const skip = useSkipRecurring()
  const cardCurrency = source?.cardKind === 'credit' && source.currency !== currency ? source.currency : undefined
  const busy = confirm.isPending || skip.isPending
  const canConfirm = !busy && (item.source.type !== 'card' || source)

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canConfirm) return
    const form = new FormData(event.currentTarget)
    confirm.mutate(
      { id, amount: Number(form.get('amount')), primaryAmount: cardCurrency ? Number(form.get('primaryAmount')) : undefined },
      { onSuccess: () => toast.success(m.toast_recurring_confirmed()) },
    )
  }

  return (
    <li className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-1">
        <p className="text-ink sm:type-heading-sm">{name}</p>
        <p className="label-mono text-muted-foreground">{formatDay(nextDueOn)} / {formatMoney(amount, currency)}</p>
      </div>
      <form onSubmit={submit} className="flex max-w-sm flex-wrap items-end gap-2">
        <Field className="max-w-36">
          <FieldLabel htmlFor={`confirm-amount-${id}`}>{m.label_amount()} ({currency})</FieldLabel>
          <Input id={`confirm-amount-${id}`} name="amount" defaultValue={amount} {...amountInput} />
        </Field>
        {cardCurrency && (
          <Field>
            <FieldLabel htmlFor={`confirm-card-${id}`}>{m.label_primary_amount({ currency: cardCurrency })}</FieldLabel>
            <Input id={`confirm-card-${id}`} name="primaryAmount" {...amountInput} />
            <FieldDescription>{m.transactions_foreign_hint({ currency: cardCurrency })}</FieldDescription>
          </Field>
        )}
        <Button type="submit" variant="outline" disabled={!canConfirm}>
          {confirm.isPending && <Spinner data-icon="inline-start" />}
          {m.action_confirm()}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => skip.mutate(id)}>
          {m.action_skip()}
        </Button>
      </form>
      <FieldError className="sm:col-span-2">{confirm.error?.message ?? skip.error?.message}</FieldError>
    </li>
  )
}

export function RecurringPage() {
  const hash = useLocation({ select: (location) => location.hash })
  const incomeHeading = useRef<HTMLHeadingElement>(null)

  // The signed-in shell can mount after the router first tries to scroll to the hash.
  useEffect(() => {
    if (hash === 'expected-incomes') incomeHeading.current?.scrollIntoView()
  }, [hash])

  const all = useRecurringExpenses(false)
  const pending = useRecurringExpenses(true)
  const incomes = useExpectedIncomes()
  const remove = useDeleteRecurring()

  return (
    <>
      <PageHeader
        title={m.recurring_title()}
        actions={
          <DialogPanel trigger={<Button variant="outline">{m.recurring_new()}</Button>} title={m.recurring_new()}>
            {(close) => <NewRecurringForm close={close} />}
          </DialogPanel>
        }
      />

      <Section index="01" label={m.recurring_pending_title()}>
        {pending.isPending ? (
          <ListSkeleton rows={2} />
        ) : (pending.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.overview_pending_empty()}</p>
        ) : (
          <PendingRecurringExpenses items={pending.data ?? []} />
        )}
        {confirmOrSkipError(pending.error, all.error)}
      </Section>

      <Section index="02" label={m.recurring_plan()}>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
          <div className="grid content-start min-w-0 gap-5 lg:col-span-7">
            <h3>
              <Eyebrow>{m.recurring_schedule()}</Eyebrow>
            </h3>
            <MonthlyTotalLabel totals={monthlyTotal(all.data ?? [])} />
            {all.isPending ? (
              <ListSkeleton rows={4} />
            ) : all.error ? (
              <p role="alert" className="text-sm text-destructive">
                {all.error.message}
              </p>
            ) : all.data.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{m.recurring_empty()}</EmptyTitle>
                  <EmptyDescription>{m.recurring_empty_description()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className={rowsClass}>
                {all.data.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="grid gap-1">
                      <p className="flex flex-wrap items-center gap-2 text-ink">
                        {item.name}
                        <Badge variant="secondary">
                          {frequencies.find((frequency) => frequency.value === item.frequency)?.label() ?? item.frequency}
                        </Badge>
                        {!item.active && <Badge variant="outline">{m.label_inactive()}</Badge>}
                      </p>
                      <p className="label-mono text-muted-foreground">
                        {sourceLabel(item.source)} / {item.category.name}
                        {item.counterparty && ` / ${item.counterparty.name}`}
                        {` / ${m.recurring_next_due({ date: formatDay(item.nextDueOn) })}`}
                      </p>
                    </div>
                    <div className="ml-auto flex items-center gap-3">
                      <span className="font-medium text-ink tabular-nums">{formatMoney(item.amount, item.currency)}</span>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="sm" disabled={remove.isPending}>
                            {m.action_delete()}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{m.recurring_delete_title()}</AlertDialogTitle>
                            <AlertDialogDescription>{m.recurring_delete_description()}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
                            <AlertDialogAction variant="destructive" onClick={() => remove.mutate(item.id)}>
                              {m.action_delete()}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid content-start min-w-0 gap-5 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id="expected-incomes" ref={incomeHeading} className="scroll-mt-20">
                <Eyebrow>{m.recurring_incomes()}</Eyebrow>
              </h3>
              <DialogPanel trigger={<Button variant="outline" size="sm">{m.incomes_new()}</Button>} title={m.incomes_new()}>
                {(close) => <NewIncomeForm close={close} />}
              </DialogPanel>
            </div>
            <MonthlyTotalLabel totals={monthlyTotal(incomes.data ?? [])} />
            {incomes.isPending ? (
              <ListSkeleton rows={3} />
            ) : incomes.error ? (
              <p role="alert" className="text-sm text-destructive">
                {incomes.error.message}
              </p>
            ) : incomes.data.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{m.incomes_empty()}</EmptyTitle>
                  <EmptyDescription>{m.incomes_empty_description()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className={rowsClass}>
                {incomes.data.map((income) => (
                  <IncomeRow key={income.id} income={income} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>
    </>
  )
}


function confirmOrSkipError(...errors: (Error | null)[]) {
  const error = errors.find(Boolean)
  if (!error) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {error.message}
    </p>
  )
}

/**
 * The costs of one source, for its detail page: the recurring expenses paid with it, and the same
 * new-recurring form prefilled with the source and the system bank-fees category. The heading is
 * only drawn when it shares a section with the yield figures, so it never repeats the section label.
 */
export function SourceCosts({ sourceRef, heading = true }: { sourceRef: SourceRef; heading?: boolean }) {
  const all = useRecurringExpenses(false)
  const categories = useCategories('expense', true)
  const bankFees = (categories.data ?? []).find((category) => category.systemKey === 'bank_fees')
  const costs = (all.data ?? []).filter(
    (item) => item.source.type === sourceRef.type && item.source.id === sourceRef.id,
  )

  return (
    <div className="grid content-start gap-5">
      <div className={heading ? 'flex flex-wrap items-center justify-between gap-3' : 'flex justify-end'}>
        {heading && (
          <h3>
            <Eyebrow>{m.source_costs()}</Eyebrow>
          </h3>
        )}
        <DialogPanel trigger={<Button variant="link">{m.source_cost_add()}</Button>} title={m.source_cost_add()}>
          {(close) => (
            <NewRecurringForm close={close} defaultSourceKey={sourceKey(sourceRef)} defaultCategoryId={bankFees?.id} />
          )}
        </DialogPanel>
      </div>
      {all.isPending ? (
        <ListSkeleton rows={2} />
      ) : all.error ? (
        <p role="alert" className="text-sm text-destructive">
          {all.error.message}
        </p>
      ) : costs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.source_costs_empty()}</EmptyTitle>
            <EmptyDescription>{m.source_costs_empty_description()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className={rowsClass}>
          {costs.map((cost) => (
            <li key={cost.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <p className="flex flex-wrap items-center gap-2 text-ink">
                {cost.name}
                <Badge variant="secondary">
                  {frequencies.find((frequency) => frequency.value === cost.frequency)?.label() ?? cost.frequency}
                </Badge>
                {!cost.active && <Badge variant="outline">{m.label_inactive()}</Badge>}
              </p>
              <span className="font-medium text-ink tabular-nums">{formatMoney(cost.amount, cost.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
