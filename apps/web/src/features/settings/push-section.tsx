import { useEffect, useState } from 'react';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Section } from '@dqfinance/ui/page';
import { ApiError } from '#/shared/api';
import {
  disablePush,
  enablePush,
  hasPushSubscription,
  onPushSubscribed,
  pushServerConfigured,
  pushSupported,
} from './push-api';
import { isBrave, isServerNotConfigured, isStandalone, pushUiState, type PushUiState } from './push-state';
import { useSettings, useUpdateSettings } from './settings-api';

/** The one place the app asks for notification permission, and only when the user clicks. */
export function PushSection({ userId }: { userId: string }) {
  const [state, setState] = useState<PushUiState>('checking');
  const [brave, setBrave] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  // Each look at the browser replaces the one before, so an older answer never lands last.
  const [look, setLook] = useState(0);
  useEffect(() => onPushSubscribed(() => setLook((count) => count + 1)), []);

  useEffect(() => {
    let active = true;
    setBrave(isBrave(navigator as unknown as { brave?: unknown }));
    const standalone = isStandalone(
      navigator as Navigator & { standalone?: boolean },
      window.matchMedia('(display-mode: standalone)').matches,
    );
    const base = {
      userAgent: navigator.userAgent,
      standalone,
      permission: 'default' as NotificationPermission,
      subscribed: false,
      serverConfigured: true,
    };
    if (!pushSupported()) {
      setState(pushUiState({ ...base, supported: false }));
      return;
    }
    const permission = Notification.permission;
    if (permission === 'denied') {
      setState(pushUiState({ ...base, permission, supported: true }));
      return;
    }
    void Promise.all([pushServerConfigured(), hasPushSubscription(userId)]).then(([serverConfigured, subscribed]) => {
      if (!active) return;
      setState(pushUiState({ ...base, permission, supported: true, subscribed, serverConfigured }));
    });
    return () => {
      active = false;
    };
  }, [userId, look]);

  async function toggle() {
    setPending(true);
    setError(undefined);
    try {
      if (state === 'on') {
        await disablePush(userId);
        setState('off');
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setState(permission === 'denied' ? 'denied' : 'off');
        } else {
          await enablePush(userId);
          setState('on');
        }
      }
    } catch (caught) {
      // The server may have lost its VAPID keys since the section loaded: say who fixes it.
      if (caught instanceof ApiError && isServerNotConfigured(caught.code)) setState('server');
      else setError(caught instanceof Error ? caught.message : m.error_generic());
    }
    setPending(false);
  }

  return (
    <Section label={m.settings_notifications()}>
      <div className="grid justify-items-start gap-3">
        {state === 'denied' && <p className="text-sm text-muted-foreground">{m.push_denied()}</p>}
        {state === 'unsupported' && <p className="text-sm text-muted-foreground">{m.push_unsupported()}</p>}
        {state === 'install' && (
          <div className="grid gap-1">
            <p className="text-sm text-foreground">{m.push_install_title()}</p>
            <p className="text-sm text-muted-foreground">{m.push_install_body()}</p>
          </div>
        )}
        {state === 'server' && (
          <div className="grid gap-1">
            <p className="text-sm text-foreground">{m.error_push_not_configured()}</p>
            <p className="text-sm text-muted-foreground">{m.push_server_hint()}</p>
          </div>
        )}
        {(state === 'on' || state === 'off') && (
          <Button variant="outline" disabled={pending} onClick={() => void toggle()}>
            {state === 'on' ? m.push_disable() : m.push_enable()}
          </Button>
        )}
        {brave && <p className="text-sm text-muted-foreground">{m.push_brave_hint()}</p>}
        <FieldError>{error}</FieldError>
        <LeadDaysField />
      </div>
    </Section>
  );
}

/** How early the app warns before a bill falls due. Zero turns the warning off. */
function LeadDaysField() {
  const settings = useSettings();
  const update = useUpdateSettings();
  // The draft is what the user typed, as text so the field can be empty.
  // The saved setting is what the server holds, and the label shows it.
  const [draft, setDraft] = useState<string | null>(null);
  const days = settings.data?.reminderLeadDays ?? 0;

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
          const text = event.target.value;
          setDraft(text);
          // Only a whole number is saved: a cleared or half-typed field is not a zero,
          // so typing never turns the warning off.
          if (!/^\d+$/.test(text)) return;
          // A refused change falls back to the saved setting, so the field never lies.
          update.mutate({ reminderLeadDays: Number(text) }, { onError: () => setDraft(null) });
        }}
        onBlur={() => {
          // A field left empty shows the saved setting again.
          if (draft === '') setDraft(null);
        }}
        className="max-w-32 tabular-nums"
      />
      <FieldDescription>{m.notifications_lead_days_hint()}</FieldDescription>
      <p className="label-mono text-muted-foreground">
        {days === 1 ? m.notifications_lead_day({ days }) : m.notifications_lead_days_days({ days })}
      </p>
      <FieldError>{update.error?.message}</FieldError>
    </Field>
  );
}
