import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@dqfinance/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Logo } from '#/shared/ui/logo';
import { Separator } from '@dqfinance/ui/separator';
import { Spinner } from '@dqfinance/ui/spinner';
import { authClient, isOAuthFlow } from './auth-client';
import { signUpOffered, useAuthConfig } from './auth-config-api';
import { AuthLink } from './auth-link';
import { LocaleSwitch } from './locale-switch';
import { MIN_PASSWORD_LENGTH } from './password-rule';

export function SignInForm() {
  const navigate = useNavigate();
  const { refetch: refetchSession } = authClient.useSession();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  // The reset link is only worth offering when the server can send one.
  const { data: config } = useAuthConfig();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setPending(true);
    setError(undefined);
    let result;
    try {
      result = await authClient.signIn.email({ email, password });
    } catch {
      setPending(false);
      return setError(m.error_network({ url: location.origin }));
    }
    if (result.error) {
      setPending(false);
      return setError(result.error.message ?? m.error_generic());
    }
    // During an OAuth flow the auth client redirects back to the agent on its own.
    if (isOAuthFlow()) return;
    // Refresh the cached session first, or the signed-in shell still sees null and bounces back here.
    await refetchSession();
    void navigate({ to: '/overview' });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {m.auth_sign_in_title()}{' '}
          {/* The bowl (51 of 85 units) matches the cap height and its bottom (17 units) drops below the baseline. */}
          <Logo className="inline-block align-[-0.3em]" />
        </CardTitle>
        {isOAuthFlow() && <CardDescription>{m.auth_oauth_notice()}</CardDescription>}
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit}>
          <FieldGroup>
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
                autoComplete="current-password"
                required
              />
            </Field>
            <FieldError>{error}</FieldError>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner data-icon="inline-start" />}
              {pending ? m.auth_pending_sign_in() : m.auth_submit_sign_in()}
            </Button>
            {signUpOffered(config) && <AuthLink to="/sign-up">{m.auth_link_sign_up()}</AuthLink>}
            {config?.passwordReset && <AuthLink to="/forgot-password">{m.auth_link_forgot_password()}</AuthLink>}
            <Separator />
            <LocaleSwitch id="sign-in-language" />
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
