import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ApiError, networkError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { isLoading, isMissing } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { Button } from '@dqfinance/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@dqfinance/ui/card';
import { FieldError } from '@dqfinance/ui/field';
import { Skeleton } from '@dqfinance/ui/skeleton';
import { authClient } from './auth-client';
import { authErrorMessage } from './auth-error';

const scopeLabel = (scope: string) =>
  (
    ({
      'finance:read': m.consent_scope_finance_read,
      'finance:write': m.consent_scope_finance_write,
      profile: m.consent_scope_profile,
      email: m.consent_scope_email,
      offline_access: m.consent_scope_offline_access,
      openid: m.consent_scope_openid,
    }) as Record<string, () => string>
  )[scope];

/** Who asks for access. An agent may have registered no name: that is an answer, not a failure. */
const agentQuery = (clientId: string) =>
  queryOptions({
    queryKey: ['oauth-client', clientId],
    // Read once for the decision: a later refetch that failed would cast doubt on a known agent.
    staleTime: Infinity,
    queryFn: async () => {
      const query = { client_id: clientId };
      const { data, error } = await authClient.oauth2.publicClient({ query }).catch((cause: unknown) => {
        throw networkError(cause);
      });
      if (error || !data) throw new ApiError('agent_unreadable', m.error_load(), error?.status ?? 0);
      // The public record hides the redirect URIs. The full one answers only to the agent's owner, so
      // a refusal is the usual case, and the address of the signed request stands in for it.
      const registered = data.redirect_uris?.length
        ? data
        : (await authClient.oauth2.getClient({ query }).catch(() => null))?.data;
      return { name: data.client_name, redirectUri: registered?.redirect_uris?.[0] };
    },
  });

export function ConsentCard() {
  const params = new URLSearchParams(window.location.search);
  const clientId = params.get('client_id') ?? '';
  // The authorization request is signed by the server, so its redirect URI is the one that
  // will receive the code.
  const requestedRedirectUri = params.get('redirect_uri') ?? '';
  const scopes = (params.get('scope') ?? '').split(' ').filter(scopeLabel);
  const agent = useQuery(agentQuery(clientId));
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  // A guest may explore the app, but it never hands its ledger to an agent.
  const { data: session } = authClient.useSession();
  const isGuest = Boolean(session?.user.isAnonymous);

  async function decide(accept: boolean) {
    setPending(true);
    setError(undefined);
    // On success Better Auth answers with a redirect back to the agent, which the client follows.
    try {
      const { error } = await authClient.oauth2.consent({ accept });
      if (error) setError(authErrorMessage(error));
    } catch {
      setError(m.error_network());
    }
    setPending(false);
  }

  if (isGuest) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{m.consent_guest_title()}</CardTitle>
          <CardDescription>{m.guest_mcp_denied()}</CardDescription>
        </CardHeader>
        <CardFooter className="justify-end gap-2">
          <Button variant="outline" asChild>
            <Link to="/sign-up">{m.auth_link_sign_up()}</Link>
          </Button>
          <Button asChild>
            <Link to="/">{m.action_back()}</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const title = isMissing(agent)
    ? m.consent_unreadable_title()
    : m.consent_title({ client: agent.data?.name || m.consent_unknown_client(), app: m.app_name() });
  const redirectUri = agent.data && (agent.data.redirectUri ?? requestedRedirectUri);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{m.consent_description()}</CardDescription>
      </CardHeader>
      <CardContent>
        {/* The name is the client's own, so the screen also says where the code goes and who asks. */}
        <section aria-label={title} aria-busy={isLoading(agent)} className="mb-6">
          <LoadError queries={[agent]} />
          <dl className="grid gap-4">
            {(isLoading(agent) || redirectUri) && (
              <div className="grid gap-1">
                <dt className="label-mono text-muted-foreground">{m.consent_redirect_label()}</dt>
                <dd className="label-mono normal-case break-all text-ink">
                  {redirectUri || <Skeleton className="h-[1lh] w-48" />}
                </dd>
              </div>
            )}
            <div className="grid gap-1">
              <dt className="label-mono text-muted-foreground">{m.consent_client_id_label()}</dt>
              <dd className="label-mono normal-case break-all text-ink">{clientId}</dd>
            </div>
          </dl>
        </section>
        <ul className="divide-y divide-line border-y border-line text-sm">
          {scopes.map((scope) => (
            <li key={scope} className="flex gap-3 py-3 text-ink">
              <span aria-hidden className="text-signal">
                ✓
              </span>
              {scopeLabel(scope)!()}
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <FieldError>{error}</FieldError>
        </div>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline" disabled={pending} onClick={() => void decide(false)}>
          {m.action_deny()}
        </Button>
        {/* Nobody can allow an agent the page has not identified. */}
        <Button disabled={pending || !agent.data} onClick={() => void decide(true)}>
          {m.action_allow()}
        </Button>
      </CardFooter>
    </Card>
  );
}
