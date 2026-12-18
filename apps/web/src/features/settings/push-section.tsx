import { useEffect, useState } from 'react'
import { m } from '#/shared/i18n'
import { Button } from '#/shared/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '#/shared/ui/field'
import { Input } from '#/shared/ui/input'
import { Section } from '#/shared/ui/page'
import { disablePush, enablePush, hasPushSubscription, pushSupported } from './push-api'
import { useSettings, useUpdateSettings } from './settings-api'

type PushState = 'checking' | 'unsupported' | 'denied' | 'off' | 'on'

/** The one place the app asks for notification permission, and only when the user clicks. */
export function PushSection() {
  const [state, setState] = useState<PushState>('checking')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!pushSupported()) return setState('unsupported')
    if (Notification.permission === 'denied') return setState('denied')
    void hasPushSubscription().then((active) => setState(active ? 'on' : 'off'))
  }, [])

  async function toggle() {
    setPending(true)
    setError(undefined)
    try {
      if (state === 'on') {
        await disablePush()
        setState('off')
      } else {
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') {
          setState(permission === 'denied' ? 'denied' : 'off')
        } else {
          await enablePush()
          setState('on')
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : m.error_generic())
    }
    setPending(false)
  }

  return (
    <Section label={m.settings_notifications()}>
      <div className="grid justify-items-start gap-3">
        {state === 'denied' && <p className="text-sm text-muted-foreground">{m.push_denied()}</p>}
        {state === 'unsupported' && <p className="text-sm text-muted-foreground">{m.push_unsupported()}</p>}
        {(state === 'on' || state === 'off') && (
          <Button variant="outline" disabled={pending} onClick={() => void toggle()}>
            {state === 'on' ? m.push_disable() : m.push_enable()}
          </Button>
        )}
        <FieldError>{error}</FieldError>
        <LeadDaysField />
      </div>
    </Section>
  )
}

/** How early the app warns before a bill falls due, by push and by webhook. Zero turns both off. */
function LeadDaysField() {
  const settings = useSettings()
  const update = useUpdateSettings()
  // The draft is what the user typed, as text so the field can be empty.
  // The saved setting is what the server holds, and the label shows it.
  const [draft, setDraft] = useState<string | null>(null)
  const days = settings.data?.reminderLeadDays ?? 0

  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="notifications-lead-days">{m.notifications_lead_days()}</FieldLabel>
      <Input
        id="notifications-lead-days"
        type="number"
        min={0}
        max={60}
        step={1}
        inputMode="numeric"
        value={draft ?? days}
        onChange={(event) => {
          const text = event.target.value
          setDraft(text)
          // Only a whole number is saved: a cleared or half-typed field is not a zero,
          // so typing never turns the warning off.
          if (!/^\d+$/.test(text)) return
          // A refused change falls back to the saved setting, so the field never lies.
          update.mutate({ reminderLeadDays: Number(text) }, { onError: () => setDraft(null) })
        }}
        onBlur={() => {
          // A field left empty shows the saved setting again.
          if (draft === '') setDraft(null)
        }}
        className="max-w-32 tabular-nums"
      />
      <FieldDescription>{m.notifications_lead_days_hint()}</FieldDescription>
      <p className="label-mono text-muted-foreground">
        {days === 1 ? m.notifications_lead_day({ days }) : m.notifications_lead_days_days({ days })}
      </p>
      <FieldError>{update.error?.message}</FieldError>
    </Field>
  )
}
