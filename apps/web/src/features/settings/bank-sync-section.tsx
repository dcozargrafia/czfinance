import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { formatDay, isoToDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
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
} from '@dqfinance/ui/alert-dialog';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Section } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { useBankCredentials, useDeleteBankCredentials, useSaveBankCredentials } from './bank-sync-api';

/** The redirect URL the user must whitelist, on this instance. */
function CallbackUrl() {
  // Read after hydration: the server renders the path, the browser adds this instance's origin.
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  return <p>{m.bank_sync_callback({ url: `${origin}/api/bank-sync/callback` })}</p>;
}

/** The key's reach and the URL to whitelist: what the user has to know before uploading one. */
function Explanation() {
  return (
    <div className="grid gap-2 text-sm text-muted-foreground">
      <p>{m.bank_sync_security()}</p>
      <CallbackUrl />
    </div>
  );
}

/** The app ID and the key: the key is read here and never comes back from the API. */
function CredentialsForm() {
  const save = useSaveBankCredentials();
  const [privateKey, setPrivateKey] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string>();

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(undefined);
    if (!file) return setPrivateKey('');
    setReading(true);
    try {
      setPrivateKey(await file.text());
    } catch {
      setPrivateKey('');
      setError(m.error_generic());
    } finally {
      setReading(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const form = new FormData(event.currentTarget);
    save.mutate(
      { appId: String(form.get('appId')), privateKey },
      { onSuccess: () => toast.success(m.bank_sync_saved()), onError: (failure) => setError(failure.message) },
    );
  }

  return (
    <form onSubmit={submit} className="max-w-md">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="bank-sync-app-id">{m.bank_sync_app_id()}</FieldLabel>
          <Input id="bank-sync-app-id" name="appId" required autoComplete="off" />
          <FieldDescription>{m.bank_sync_app_id_hint()}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="bank-sync-private-key">{m.bank_sync_private_key()}</FieldLabel>
          <Input
            id="bank-sync-private-key"
            type="file"
            accept=".pem"
            required
            onChange={(event) => void choose(event)}
          />
          <FieldDescription>{m.bank_sync_private_key_hint()}</FieldDescription>
        </Field>
        <FieldError>{error}</FieldError>
        <div>
          <Button type="submit" disabled={save.isPending || reading || !privateKey}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {m.bank_sync_add()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/**
 * What is stored: only the application ID is shown, and the way to the bank connections it enables.
 * Deleting the key turns bank sync off, removes the connections it carried, and says plainly when a
 * consent is still live at the bank.
 */
function Configured({ appId, onNotice }: { appId: string; onNotice: (notice: string | undefined) => void }) {
  const remove = useDeleteBankCredentials();

  // A consent that could not be revoked is still live at the bank until its expiry, and that is the
  // one thing the user has to act on: it stays on screen, not in a toast that disappears.
  const announce = ({ revoked, validUntil }: { revoked: boolean; validUntil: string | null }) => {
    if (revoked) return toast.success(m.bank_sync_deleted());
    // Without a stored expiry the consent still needs revoking, so the warning cannot wait for a date.
    if (!validUntil) return onNotice(m.bank_sync_deleted_unrevoked_undated());
    onNotice(m.bank_sync_deleted_unrevoked({ date: formatDay(isoToDay(validUntil)) }));
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-line py-4">
        <p className="break-all text-ink">{m.bank_sync_configured({ appId })}</p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="sm" disabled={remove.isPending}>
              {m.action_delete()}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{m.action_delete()}</AlertDialogTitle>
              <AlertDialogDescription>{m.bank_sync_delete_hint()}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  remove.mutate(undefined, {
                    onSuccess: announce,
                    onError: (failure) => onNotice(failure.message),
                  })
                }
              >
                {m.action_delete()}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="grid gap-2">
        <div>
          <Button variant="link" asChild>
            <Link to="/accounts">
              {m.bank_sync_manage()}
              <span aria-hidden>→</span>
            </Link>
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{m.bank_sync_manage_hint()}</p>
      </div>
    </div>
  );
}

/** Settings → Bank sync: the user's own Enable Banking application credentials. */
export function BankSyncSection() {
  const credentials = useBankCredentials();
  // A consent that could not be revoked outlives the delete that reported it: the form replaces the
  // configured view, so the warning has to live above both of them or the user never sees it.
  const [notice, setNotice] = useState<string>();

  return (
    <Section label={m.bank_sync_title()}>
      <LoadError queries={[credentials]} />
      {isLoading(credentials) ? (
        <ListSkeleton rows={2} />
      ) : credentials.data === undefined ? null : (
        <div className="grid gap-8">
          {credentials.data.enabled ? (
            <>
              <p className="text-sm text-muted-foreground">{m.bank_sync_hint()}</p>
              {notice && (
                <p role="alert" className="text-sm text-destructive">
                  {notice}
                </p>
              )}
              {credentials.data.configured && credentials.data.appId ? (
                <Configured appId={credentials.data.appId} onNotice={setNotice} />
              ) : (
                <CredentialsForm />
              )}
              <Explanation />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{m.bank_sync_disabled()}</p>
          )}
        </div>
      )}
    </Section>
  );
}
