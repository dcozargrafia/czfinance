import type { QueryClient } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import { settingsQuery } from './settings-api';
import { ApiError } from '#/shared/api';
import { authClient } from '#/features/auth/auth-client';
import {
  appGateDecision,
  onboardingGateDecision,
  type GateDecision,
  type SettingsState,
} from '#/features/auth/session-gate';
import { m } from '#/shared/i18n';

type GateArgs = { context: { queryClient: QueryClient } };

/**
 * Settings as the gate sees them. `fetchQuery` awaits a stale answer, unlike `ensureQueryData`,
 * which returns it while refetching: right after onboarding the cache still holds the previous
 * null, and deciding on it would send the user back to the wizard.
 */
async function readSettings(queryClient: QueryClient): Promise<SettingsState> {
  try {
    const settings = await queryClient.fetchQuery(settingsQuery);
    return settings ? 'ready' : 'missing';
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return 'unauthorized';
    // A failed request is not a missing profile: the route's error state shows it, never the wizard.
    throw error;
  }
}

async function readSession() {
  const { data, error } = await authClient.getSession();
  // Only a 401 ends the session. A throttled or broken read is a failure the route's error state
  // shows: read as signed-out, it would send the user to sign-in for a cause they cannot see.
  if (error && error.status !== 401) {
    throw new ApiError('session_unreadable', m.error_generic(), error.status);
  }
  // Fill the client's session store, so the shell renders without a second request.
  if (data) authClient.hydrateSession(data);
  return { state: data ? ('signed-in' as const) : ('signed-out' as const), guest: Boolean(data?.user.isAnonymous) };
}

function apply(decision: GateDecision) {
  if (decision.type === 'redirect') throw redirect({ to: decision.to });
}

/** `/_app` beforeLoad: the one place the shell admits or redirects a visitor. */
export async function appGate({ context }: GateArgs) {
  const session = await readSession();
  // No session means no settings to read: one request less for every signed-out visitor.
  const settings = session.state === 'signed-out' ? 'pending' : await readSettings(context.queryClient);
  apply(appGateDecision({ session: session.state, settings, guest: session.guest }));
}

/** `/onboarding` beforeLoad: the inverse, so both sides share one decision. */
export async function onboardingGate({ context }: GateArgs) {
  apply(onboardingGateDecision({ settings: await readSettings(context.queryClient) }));
}
