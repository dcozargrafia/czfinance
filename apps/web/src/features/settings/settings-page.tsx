import { authClient } from '#/features/auth/auth-client';
import { useCategories } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, Sections } from '@dqfinance/ui/page';
import { BankSyncSection } from './bank-sync-section';
import { PasswordSection } from './password-section';
import { PushSection } from './push-section';
import { AccountDataSection } from './sections/account-data-section';
import { CategoriesSection } from './sections/categories-section';
import { CurrenciesSection } from './sections/currencies-section';
import { PreferencesSection } from './sections/preferences-section';
import { SessionSection } from './sections/session-section';
// Read at build time, so an old tab keeps its old number. Only the named import: Vite then leaves the rest of the
// file out of the client bundle.
import { version } from '../../../package.json';
import { useSettings, useUpdateSettings } from './settings-api';
import { WebhooksBlock } from './webhooks-block';

export function SettingsPage() {
  const { data: session } = authClient.useSession();
  const settings = useSettings();
  const update = useUpdateSettings();
  const categories = useCategories();

  if (isLoading(settings)) return <ListSkeleton rows={3} />;
  if (!settings.data) return <LoadError queries={[settings]} className="py-10" />;

  return (
    <Sections>
      <PageHeader title={m.settings_title()} />

      <Section label={m.settings_account()}>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
          <PreferencesSection
            timezone={settings.data.timezone}
            persistLocale={(locale) => update.mutateAsync({ locale })}
          />
          <CurrenciesSection
            primary={settings.data.primaryCurrency}
            savedCurrencies={settings.data.currencies}
            update={update}
          />
        </div>
      </Section>

      <CategoriesSection categories={categories} />

      {session && <PushSection userId={session.user.id} />}

      <PasswordSection />

      <WebhooksBlock />

      <BankSyncSection />

      <SessionSection />
      <AccountDataSection />

      <footer className="pb-8 lg:grid lg:grid-cols-12 lg:gap-x-12">
        <p className="label-mono text-muted-foreground lg:col-span-9 lg:col-start-4">
          {m.settings_version({ version })}
        </p>
      </footer>
    </Sections>
  );
}
