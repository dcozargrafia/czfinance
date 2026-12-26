import { useSignOut } from '#/features/settings/sign-out';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Section } from '@dqfinance/ui/page';

/** Sign out of this browser's session. */
export function SessionSection() {
  const signOut = useSignOut();
  return (
    <Section label={m.settings_session()}>
      <Button variant="outline" onClick={() => void signOut()}>
        {m.action_sign_out()}
      </Button>
    </Section>
  );
}
