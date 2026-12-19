import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { authClient } from '#/features/auth/auth-client';
import { ApiError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { Button } from '#/shared/ui/button';
import { DialogPanel } from '#/shared/ui/dialog-panel';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '#/shared/ui/field';
import { Input } from '#/shared/ui/input';
import { Eyebrow, Section } from '#/shared/ui/page';
import { Spinner } from '#/shared/ui/spinner';
import { exportMovementsCsv, exportUserData, useDeleteAccount } from '../account-data-api';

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

/** Every delete refusal the dialog knows in the reader's language. */
const DELETE_ERRORS = {
  guest_not_allowed: m.error_guest_not_allowed,
  email_confirmation_mismatch: m.error_email_confirmation_mismatch,
  wrong_password: m.error_wrong_password,
  rate_limited: m.error_rate_limited,
  last_super_admin: m.error_last_super_admin,
  invalid_input: m.error_invalid_input,
  unauthorized: m.error_unauthorized,
};

/** The inline message for a failed delete: a known code from the catalog, else what the API said. */
function deleteErrorMessage(failure: unknown) {
  if (failure instanceof ApiError) {
    const known = DELETE_ERRORS[failure.code as keyof typeof DELETE_ERRORS];
    if (known) return known();
    if (failure.message) return failure.message;
  }
  return failure instanceof Error && failure.message ? failure.message : m.error_generic();
}

function DeleteAccountForm({ email, close }: { email: string; close: () => void }) {
  const navigate = useNavigate();
  const remove = useDeleteAccount();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string>();

  const matches = confirmation.trim().toLowerCase() === email.trim().toLowerCase();
  const ready = matches && password.length > 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || remove.isPending) return;
    setError(undefined);
    remove.mutate(
      { password, confirmation },
      {
        onSuccess: () => void navigate({ to: '/sign-in', search: { deleted: '1' } }),
        onError: (failure) => setError(deleteErrorMessage(failure)),
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <div className="grid gap-2 text-sm text-muted-foreground">
          <p>{m.account_delete_consequences()}</p>
          <ul className="grid list-disc gap-1 pl-5">
            <li>{m.account_delete_ledger()}</li>
            <li>{m.account_delete_documents()}</li>
            <li>{m.account_delete_connections()}</li>
          </ul>
          <p className="text-ink">{m.account_delete_irreversible()}</p>
          <p>{m.account_delete_export_hint()}</p>
        </div>
        <Field>
          <FieldLabel htmlFor="delete-account-password">{m.label_password()}</FieldLabel>
          <Input
            id="delete-account-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="delete-account-email">{m.account_delete_email_label()}</FieldLabel>
          <Input
            id="delete-account-email"
            name="confirmation"
            type="text"
            inputMode="email"
            autoComplete="off"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            required
          />
          <FieldDescription>{m.account_delete_email_hint({ email })}</FieldDescription>
        </Field>
        <FieldError>{error}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" variant="destructive" disabled={!ready || remove.isPending}>
            {remove.isPending && <Spinner data-icon="inline-start" />}
            {m.account_delete()}
          </Button>
        </div>
      </FieldGroup>
    </form>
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

/** Settings → Data and account: export everything, and delete the account. */
export function AccountDataSection() {
  const { data: session } = authClient.useSession();
  const user = session?.user;

  return (
    <Section label={m.settings_data()}>
      <div className="grid gap-10">
        <ExportBlock />
        {user && !user.isAnonymous && <DeleteAccountDialog email={user.email} />}
      </div>
    </Section>
  );
}
