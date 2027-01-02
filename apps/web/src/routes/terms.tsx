import { createFileRoute } from '@tanstack/react-router';
import { LegalPage } from '#/features/legal/legal-page';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

/** The public terms page: what the software is, with no warranty, and who the user deals with. */
export function TermsPage() {
  return (
    <LegalPage
      title={m.terms_title()}
      intro={m.terms_intro()}
      sections={[
        { heading: m.terms_software_heading(), paragraphs: [m.terms_software_body()] },
        { heading: m.terms_warranty_heading(), paragraphs: [m.terms_warranty_body()] },
        { heading: m.terms_data_heading(), paragraphs: [m.terms_data_body()] },
        { heading: m.terms_bank_heading(), paragraphs: [m.terms_bank_body()] },
        { heading: m.terms_assistant_heading(), paragraphs: [m.terms_assistant_body()] },
        { heading: m.terms_operator_heading(), paragraphs: [m.terms_operator_body()] },
      ]}
    />
  );
}

export const Route = createFileRoute('/terms')({
  head: pageTitle(m.terms_title),
  component: TermsPage,
});
