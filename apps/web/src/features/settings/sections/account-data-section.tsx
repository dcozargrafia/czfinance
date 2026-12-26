import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { authClient } from '#/features/auth/auth-client';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Eyebrow, Section } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { exportMovementsCsv, exportUserData, useDeleteAccount, useStartOver } from '../account-data-api';
import { ConfirmIdentityForm } from './confirm-identity-form';

type ExportKind = 'json' | 'csv';

/** The API answers attachments, so the file arrives as a blob and saves through a temporary link. */
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The two downloads: a JSON backup of everything and the movements as a CSV. */
function ExportBlock() {
  const [downloading, setDownloading] = useState<ExportKind>();
  const [error, setError] = useState<string>();

  async function download(kind: ExportKind) {
    setError(undefined);
    setDownloading(kind);
    const date = new Date().toISOString().slice(0, 10);
    try {
      const blob = kind === 'json' ? await exportUserData() : await exportMovementsCsv();
      const name = kind === 'json' ? m.data_export_json_filename({ date }) : m.data_export_csv_filename({ date });
      saveBlob(blob, name);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : m.error_generic());
    } finally {
      setDownloading(undefined);
    }
  }

  return (
    <div className="grid justify-items-start gap-3">
      <h3>
        <Eyebrow>{m.data_export_title()}</Eyebrow>
      </h3>
      <p className="text-sm text-muted-foreground">{m.data_export_hint()}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={Boolean(downloading)} onClick={() => void download('json')}>
          {downloading === 'json' && <Spinner data-icon="inline-start" />}
          {m.data_export_json()}
        </Button>
        <Button variant="outline" disabled={Boolean(downloading)} onClick={() => void download('csv')}>
          {downloading === 'csv' && <Spinner data-icon="inline-start" />}
          {m.data_export_csv()}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function DeletedList() {
  return (
    <>
      <p>{m.account_delete_consequences()}</p>
      <ul className="grid list-disc gap-1 pl-5">
        <li>{m.account_delete_ledger()}</li>
        <li>{m.account_delete_documents()}</li>
        <li>{m.account_delete_connections()}</li>
      </ul>
    </>
  );
}

function IrreversibleNote() {
  return (
    <>
      <p className="text-ink">{m.account_delete_irreversible()}</p>
      <p>{m.account_delete_export_hint()}</p>
    </>
  );
}

function StartOverForm({ userId, email, close }: { userId: string; email: string; close: () => void }) {
  const navigate = useNavigate();
  const startOver = useStartOver(userId);
  return (
    <ConfirmIdentityForm
      email={email}
      submitLabel={m.start_over()}
      mutation={startOver}
      onDone={() => void navigate({ to: '/onboarding' })}
      close={close}
    >
      <DeletedList />
      <p>{m.start_over_settings()}</p>
      <p>{m.start_over_kept()}</p>
      <IrreversibleNote />
    </ConfirmIdentityForm>
  );
}

/** Empty the account and keep it: the way back to onboarding without losing the login. */
function StartOverDialog({ userId, email }: { userId: string; email: string }) {
  return (
    <div className="grid justify-items-start gap-3">
      <h3>
        <Eyebrow>{m.start_over()}</Eyebrow>
      </h3>
      <p className="text-sm text-muted-foreground">{m.start_over_hint()}</p>
      <DialogPanel trigger={<Button variant="outline">{m.start_over()}</Button>} title={m.start_over()}>
        {(close) => <StartOverForm userId={userId} email={email} close={close} />}
      </DialogPanel>
    </div>
  );
}

function DeleteAccountForm({ email, close }: { email: string; close: () => void }) {
  const navigate = useNavigate();
  const remove = useDeleteAccount();
  return (
    <ConfirmIdentityForm
      email={email}
      submitLabel={m.account_delete()}
      mutation={remove}
      onDone={() => void navigate({ to: '/sign-in', search: { deleted: '1' } })}
      close={close}
    >
      <DeletedList />
      <IrreversibleNote />
    </ConfirmIdentityForm>
  );
}

/** The delete action: its consequences, the password and the email confirmation. */
function DeleteAccountDialog({ email }: { email: string }) {
  return (
    <div className="grid justify-items-start gap-3">
      <h3>
        <Eyebrow>{m.account_delete_title()}</Eyebrow>
      </h3>
      <p className="text-sm text-muted-foreground">{m.account_delete_hint()}</p>
      <DialogPanel trigger={<Button variant="outline">{m.account_delete()}</Button>} title={m.account_delete_title()}>
        {(close) => <DeleteAccountForm email={email} close={close} />}
      </DialogPanel>
    </div>
  );
}

/** Settings → Data and account: export everything, start over, and delete the account. */
export function AccountDataSection() {
  const { data: session } = authClient.useSession();
  const user = session?.user;

  return (
    <Section label={m.settings_data()}>
      <div className="grid gap-10">
        <ExportBlock />
        {user && !user.isAnonymous && <StartOverDialog userId={user.id} email={user.email} />}
        {user && !user.isAnonymous && <DeleteAccountDialog email={user.email} />}
      </div>
    </Section>
  );
}
