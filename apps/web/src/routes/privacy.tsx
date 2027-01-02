import { createFileRoute } from '@tanstack/react-router';
import { LegalPage } from '#/features/legal/legal-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

/** The public privacy page: what is stored, who receives what, and how to delete it. */
export function PrivacyPage() {
  return (
    <LegalPage
      title={m.privacy_title()}
      intro={m.privacy_intro()}
      sections={[
        { heading: m.privacy_store_heading(), paragraphs: [m.privacy_store_body()] },
        { heading: m.privacy_bank_heading(), paragraphs: [m.privacy_bank_body()] },
        { heading: m.privacy_send_heading(), paragraphs: [m.privacy_send_body()] },
        { heading: m.privacy_operator_heading(), paragraphs: [m.privacy_operator_body()] },
        { heading: m.privacy_assistant_heading(), paragraphs: [m.privacy_assistant_body()] },
        { heading: m.privacy_delete_heading(), paragraphs: [m.privacy_delete_body()] },
      ]}
    />
  );
}

export const Route = createFileRoute('/privacy')({
  head: pageTitle(m.privacy_title),
  component: PrivacyPage,
});
