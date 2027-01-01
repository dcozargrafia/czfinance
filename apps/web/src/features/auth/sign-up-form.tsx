import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@dqfinance/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Separator } from '@dqfinance/ui/separator';
import { Spinner } from '@dqfinance/ui/spinner';
import { authClient, isOAuthFlow, isOAuthSearch } from './auth-client';
import { useAuthConfig } from './auth-config-api';
import { authErrorMessage } from './auth-error';
import { AuthLink } from './auth-link';
import { LocaleSwitch } from './locale-switch';
import { MIN_PASSWORD_LENGTH, passwordProblem, passwordProblemMessage } from './password-rule';

export function SignUpForm() {
  const navigate = useNavigate();
  const { searchStr } = useLocation();
  const oauthFlow = isOAuthSearch(searchStr);
  // An invite link is `/sign-up?invite=<token>`; the field starts with it.
  const invite = new URLSearchParams(searchStr).get('invite') ?? '';
  const { data: config, refetch: refetchConfig } = useAuthConfig();
  // The first account is always allowed: it becomes the administrator, so no code and no closed door.
  const closed = config?.registrationMode === 'closed' && !config.needsSetup;
  const inviteRequired = config?.registrationMode === 'invite_only' && !config.needsSetup;
  const { refetch: refetchSession } = authClient.useSession();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  const problem = passwordProblem(password, confirmPassword);
  const repeatError = confirmPassword && problem ? passwordProblemMessage(problem) : undefined;
  const ready = password.length >= MIN_PASSWORD_LENGTH && password === confirmPassword;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(undefined);
    let result;
    try {
      // `confirmPassword` and `inviteCode` are not part of Better Auth's type, but the server checks them before the route runs.
      const inviteCode = String(form.get('inviteCode') ?? invite);
      const body = {
        name: String(form.get('name')),
        email: String(form.get('email')),
        password,
        confirmPassword,
        ...(inviteCode && { inviteCode }),
      };
      result = await authClient.signUp.email(body);
    } catch {
      setPending(false);
      return setError(m.error_network());
    }
    if (result.error) {
      setPending(false);
      if (result.error.code === 'REGISTRATION_CLOSED' || result.error.code === 'SIGNUP_INVITE_CODE_INVALID') {
        void refetchConfig();
      }
      return setError(authErrorMessage(result.error));
    }
    // During an OAuth flow the auth client redirects back to the agent on its own.
    if (isOAuthFlow()) return;
    // Refresh the cached session first, or the signed-in shell still sees null and bounces back here.
    await refetchSession();
    void navigate({ to: '/overview' });
  }

  if (closed) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{m.auth_registration_closed_title()}</CardTitle>
          <CardDescription>{m.auth_registration_closed()}</CardDescription>
        </CardHeader>
        <CardContent>
          <AuthLink to="/sign-in">{m.auth_link_sign_in()}</AuthLink>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.auth_sign_up_title()}</CardTitle>
        {oauthFlow && <CardDescription>{m.auth_oauth_notice()}</CardDescription>}
        {config?.needsSetup && <CardDescription>{m.auth_first_admin_notice()}</CardDescription>}
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="name">{m.label_name()}</FieldLabel>
              <Input id="name" name="name" autoComplete="name" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="email">{m.label_email()}</FieldLabel>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="password">{m.label_password()}</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </Field>
            <Field data-invalid={Boolean(repeatError)}>
              <FieldLabel htmlFor="confirmPassword">{m.label_repeat_password()}</FieldLabel>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                aria-invalid={Boolean(repeatError)}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
              {repeatError && <FieldError>{repeatError}</FieldError>}
            </Field>
            {inviteRequired && (
              <Field>
                <FieldLabel htmlFor="inviteCode">{m.auth_invite_code()}</FieldLabel>
                <Input id="inviteCode" name="inviteCode" defaultValue={invite} autoComplete="off" required />
              </Field>
            )}
            <FieldError>{error}</FieldError>
            <Button type="submit" disabled={pending || !ready}>
              {pending && <Spinner data-icon="inline-start" />}
              {pending ? m.auth_pending_sign_up() : m.auth_submit_sign_up()}
            </Button>
            <AuthLink to="/sign-in">{m.auth_link_sign_in()}</AuthLink>
            <Separator />
            <LocaleSwitch id="sign-up-language" />
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
