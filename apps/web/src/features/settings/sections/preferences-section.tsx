import { useQueryClient } from '@tanstack/react-query';
import { LocaleSwitch } from '#/features/auth/locale-switch';
import { m, type Locale } from '#/shared/i18n';
import { invalidateFor } from '#/shared/invalidation';
import { CodeCombobox } from '@dqfinance/ui/code-combobox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@dqfinance/ui/field';
import { Eyebrow } from '@dqfinance/ui/page';
import { ThemeSwitch } from '#/shared/ui/theme-switch';
import { useUpdateSettings } from '../settings-api';

/** Every zone the browser knows, plus the saved one when this browser's list lacks it (UTC, often). */
const timeZoneItems = (current: string) =>
  [...new Set([...Intl.supportedValuesOf('timeZone'), current])].sort().map((zone) => ({ code: zone, label: zone }));

/** Language and timezone: the preferences that sit beside the currencies. */
export function PreferencesSection({
  timezone,
  persistLocale,
}: {
  timezone: string;
  persistLocale: (locale: Locale) => Promise<unknown>;
}) {
  const saveTimezone = useUpdateSettings();
  const queryClient = useQueryClient();

  return (
    <div className="grid content-start min-w-0 gap-6 lg:col-span-5">
      <h3>
        <Eyebrow>{m.settings_preferences()}</Eyebrow>
      </h3>
      <LocaleSwitch id="settings-language" persist={persistLocale} />
      <ThemeSwitch id="settings-theme" />
      <Field>
        <FieldLabel htmlFor="settings-timezone">{m.label_timezone()}</FieldLabel>
        <CodeCombobox
          id="settings-timezone"
          items={timeZoneItems(timezone)}
          value={timezone}
          onValueChange={(timezone) =>
            saveTimezone.mutate(
              { timezone },
              {
                onSuccess: () => void invalidateFor(queryClient, 'allUserData'),
              },
            )
          }
        />
        <FieldDescription>{m.settings_timezone_hint()}</FieldDescription>
        <FieldError>{saveTimezone.error?.message}</FieldError>
      </Field>
    </div>
  );
}
