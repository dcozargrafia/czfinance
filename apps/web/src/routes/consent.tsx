import { createFileRoute } from '@tanstack/react-router';
import { FocusLayout } from '#/shared/ui/focus-layout';
import { ConsentCard } from '#/features/auth/consent-card';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

// OAuth consentPage: Better Auth sends the user here when an MCP client asks for access.
export const Route = createFileRoute('/consent')({
  ssr: false,
  head: pageTitle(m.consent_page_title),
  component: () => (
    <FocusLayout>
      <ConsentCard />
    </FocusLayout>
  ),
});
