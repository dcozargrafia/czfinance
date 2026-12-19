import { authClient } from '#/features/auth/auth-client';
import { m } from '#/shared/i18n';
import { Button } from '#/shared/ui/button';
import { Section } from '#/shared/ui/page';

/** Sign out of this browser's session. */
export function SessionSection() {
  return (
    <Section label={m.settings_session()}>
      <Button variant="outline" onClick={() => void authClient.signOut()}>
        {m.action_sign_out()}
      </Button>
    </Section>
  );
}
