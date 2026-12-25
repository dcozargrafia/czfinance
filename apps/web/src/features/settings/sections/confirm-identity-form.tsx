import type { UseMutationResult } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Spinner } from '@dqfinance/ui/spinner';
import type { ConfirmIdentityBody } from '../account-data-api';

/** Every refusal the form knows in the reader's language. */
const IDENTITY_ERRORS = {
  guest_not_allowed: m.error_guest_not_allowed,
  email_confirmation_mismatch: m.error_email_confirmation_mismatch,
  wrong_password: m.error_wrong_password,
  rate_limited: m.error_rate_limited,
  last_super_admin: m.error_last_super_admin,
  invalid_input: m.error_invalid_input,
  unauthorized: m.error_unauthorized,
};

/** The inline message for a refused confirmation: a known code from the catalog, else what the API said. */
function identityErrorMessage(failure: unknown) {
  if (failure instanceof ApiError) {
    const known = IDENTITY_ERRORS[failure.code as keyof typeof IDENTITY_ERRORS];
    if (known) return known();
    if (failure.message) return failure.message;
  }
  return failure instanceof Error && failure.message ? failure.message : m.error_generic();
}

type ConfirmIdentityFormProps = {
  email: string;
  /** What the action deletes and keeps, above the fields. */
  children: ReactNode;
  submitLabel: string;
  mutation: UseMutationResult<unknown, Error, ConfirmIdentityBody>;
  onDone: () => void;
  close: () => void;
};

/** The confirmation of what cannot be undone: the password and the account's own email, typed. */
export function ConfirmIdentityForm({
  email,
  children,
  submitLabel,
  mutation,
  onDone,
  close,
}: ConfirmIdentityFormProps) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string>();

  const matches = confirmation.trim().toLowerCase() === email.trim().toLowerCase();
  const ready = matches && password.length > 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || mutation.isPending) return;
    setError(undefined);
    mutation.mutate(
      { password, confirmation },
      { onSuccess: onDone, onError: (failure) => setError(identityErrorMessage(failure)) },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <div className="grid gap-2 text-sm text-muted-foreground">{children}</div>
        <Field>
          <FieldLabel htmlFor="confirm-identity-password">{m.label_password()}</FieldLabel>
          <Input
            id="confirm-identity-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="confirm-identity-email">{m.account_delete_email_label()}</FieldLabel>
          <Input
            id="confirm-identity-email"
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
          <Button type="submit" variant="destructive" disabled={!ready || mutation.isPending}>
            {mutation.isPending && <Spinner data-icon="inline-start" />}
            {submitLabel}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
