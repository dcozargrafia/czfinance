/**
 * The one redirect decision for both sides of the gate: the signed-in shell and the wizard.
 * Pure on purpose, so it tests without the router or the network; the routes turn a decision
 * into a navigation.
 */

export type SessionState = 'pending' | 'signed-in' | 'signed-out';
export type SettingsState = 'pending' | 'ready' | 'missing' | 'unauthorized';

export type GateDecision =
  { type: 'wait' } | { type: 'stay' } | { type: 'redirect'; to: '/sign-in' | '/onboarding' | '/overview' };

/**
 * Welcome to the app, or send the visitor where it belongs. A guest is a user with no email:
 * it explores the seeded demo, so missing settings are its normal state, not a wizard to finish.
 */
export function appGateDecision(input: {
  session: SessionState;
  settings: SettingsState;
  guest: boolean;
}): GateDecision {
  if (input.session === 'pending') return { type: 'wait' };
  if (input.session === 'signed-out') return { type: 'redirect', to: '/sign-in' };
  if (input.settings === 'pending') return { type: 'wait' };
  if (input.settings === 'unauthorized') return { type: 'redirect', to: '/sign-in' };
  if (input.settings === 'missing' && !input.guest) return { type: 'redirect', to: '/onboarding' };
  return { type: 'stay' };
}

/** The inverse: someone who already finished onboarding never sees the wizard again. */
export function onboardingGateDecision(input: { settings: SettingsState }): GateDecision {
  return input.settings === 'ready' ? { type: 'redirect', to: '/overview' } : { type: 'stay' };
}
