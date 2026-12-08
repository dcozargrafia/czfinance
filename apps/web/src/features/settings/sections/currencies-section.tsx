import { useState } from 'react'
import { currenciesByLabel, currencyLabel } from '#/shared/currencies'
import { m } from '#/shared/i18n'
import { Badge } from '#/shared/ui/badge'
import { Button } from '#/shared/ui/button'
import { CodeCombobox } from '#/shared/ui/code-combobox'
import { Field, FieldError, FieldLabel } from '#/shared/ui/field'
import { Eyebrow, rowsClass } from '#/shared/ui/page'
import { Spinner } from '#/shared/ui/spinner'
import { useUpdateSettings } from '../settings-api'

type SettingsUpdate = ReturnType<typeof useUpdateSettings>

/** The currencies the user works in: the primary one is fixed, the others can be added or removed. */
export function CurrenciesSection({
  primary,
  savedCurrencies,
  update,
}: {
  primary: string
  savedCurrencies: string[]
  update: SettingsUpdate
}) {
  const [currencyToAdd, setCurrencyToAdd] = useState('USD')
  // null means untouched: the saved list is what the server holds until the user edits it.
  const [draft, setDraft] = useState<string[] | null>(null)
  const currencies = draft ?? savedCurrencies
  const others = currencies.filter((code) => code !== primary)

  return (
    <div className="grid content-start min-w-0 gap-6 lg:col-span-7">
      <h3>
        <Eyebrow>{m.settings_currencies()}</Eyebrow>
      </h3>
      <ul className={rowsClass}>
        <li className="flex items-center justify-between gap-3 py-3">
          <span className="text-ink">{currencyLabel(primary)}</span>
          <Badge variant="secondary">{m.label_primary_currency()}</Badge>
        </li>
        {others.map((code) => (
          <li key={code} className="flex items-center justify-between gap-3 py-3 text-ink">
            {currencyLabel(code)}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDraft(currencies.filter((value) => value !== code))}
            >
              {m.action_delete()}
            </Button>
          </li>
        ))}
      </ul>

      <div className="flex items-end gap-2">
        <Field className="flex-1">
          <FieldLabel htmlFor="add-currency">{m.onboarding_add_currency()}</FieldLabel>
          <CodeCombobox
            id="add-currency"
            items={currenciesByLabel()}
            value={currencyToAdd}
            onValueChange={setCurrencyToAdd}
          />
        </Field>
        <Button
          variant="outline"
          disabled={currencies.includes(currencyToAdd)}
          onClick={() => setDraft([...currencies, currencyToAdd])}
        >
          {m.action_add()}
        </Button>
      </div>

      <FieldError>{update.error?.message}</FieldError>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          disabled={draft === null || update.isPending}
          onClick={() => update.mutate({ currencies }, { onSuccess: () => setDraft(null) })}
        >
          {update.isPending && <Spinner data-icon="inline-start" />}
          {m.settings_save_currencies()}
        </Button>
        {update.isSuccess && draft === null && (
          <span className="label-mono text-muted-foreground">{m.settings_saved()}</span>
        )}
      </div>
    </div>
  )
}
