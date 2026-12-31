import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { networkError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { authClient } from '#/features/auth/auth-client';
import { useSeedDemo } from './demo-api';

/** Better Auth's answer to someone who is a guest already. An ordinary account never gets it. */
const ALREADY_GUEST = 'ANONYMOUS_USERS_CANNOT_SIGN_IN_AGAIN_ANONYMOUSLY';

/** Makes the visitor a guest, or keeps the one a try cut halfway already made. */
async function signInAsGuest() {
  const { error } = await authClient.signIn.anonymous().catch((cause: unknown) => {
    throw networkError(cause);
  });
  // Better Auth words this refusal itself, in English and with no code.
  if (error?.status === 429) throw new Error(m.error_rate_limited());
  if (error && error.code !== ALREADY_GUEST) throw new Error(error.message ?? m.error_generic());
}

/**
 * "Try the demo": signs the visitor in as a guest and fills the app with sample data.
 *
 * The guest is a real user with no email the person owns, so the app needs no special case.
 * What the guest cannot do is connect an AI agent (see the MCP guard).
 */
export function DemoButton({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  const navigate = useNavigate();
  const seed = useSeedDemo();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function start() {
    setPending(true);
    setError(undefined);
    try {
      await signInAsGuest();
      await seed.mutateAsync();
    } catch (cause) {
      setPending(false);
      return setError(cause instanceof Error ? cause.message : m.error_generic());
    }
    setPending(false);
    // The app shell reads the session from the cookie, so it finds the guest on its own.
    void navigate({ to: '/overview' });
  }

  return (
    <div className="grid gap-2">
      <Button variant={variant} disabled={pending} onClick={() => void start()}>
        {pending && <Spinner />}
        {pending ? m.landing_cta_demo_pending() : m.landing_cta_demo()}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
