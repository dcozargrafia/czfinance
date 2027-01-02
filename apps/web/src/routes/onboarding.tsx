import { createFileRoute } from '@tanstack/react-router';
import { onboardingGate } from '#/features/settings/session-guard';
import { OnboardingWizard } from '#/features/onboarding/onboarding-wizard';
import { m } from '#/shared/i18n';
import { pageTitle } from '#/shared/page-title';

export const Route = createFileRoute('/onboarding')({
  ssr: false,
  // The inverse of the app gate, so both sides share one decision. Failing here (no session)
  // falls through to the wizard, which redirects to sign-in.
  beforeLoad: onboardingGate,
  head: pageTitle(m.onboarding_title),
  component: OnboardingWizard,
});
