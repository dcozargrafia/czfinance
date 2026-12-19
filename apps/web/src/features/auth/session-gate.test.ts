import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appGateDecision, onboardingGateDecision } from './session-gate.ts';

test('waits while the session is still unknown', () => {
  assert.deepEqual(appGateDecision({ session: 'pending', settings: 'pending', guest: false }), { type: 'wait' });
});

test('a visitor with no session goes to sign-in', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-out', settings: 'pending', guest: false }), {
    type: 'redirect',
    to: '/sign-in',
  });
});

test('waits while the settings are still loading', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-in', settings: 'pending', guest: false }), { type: 'wait' });
});

test('an expired session on the settings call goes to sign-in', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-in', settings: 'unauthorized', guest: false }), {
    type: 'redirect',
    to: '/sign-in',
  });
});

test('a signed-in user without settings goes to onboarding', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-in', settings: 'missing', guest: false }), {
    type: 'redirect',
    to: '/onboarding',
  });
});

test('a guest without settings stays: the demo is its onboarding', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-in', settings: 'missing', guest: true }), { type: 'stay' });
});

test('a user with settings stays', () => {
  assert.deepEqual(appGateDecision({ session: 'signed-in', settings: 'ready', guest: false }), { type: 'stay' });
});

test('onboarding sends a user who already has settings into the app', () => {
  assert.deepEqual(onboardingGateDecision({ settings: 'ready' }), { type: 'redirect', to: '/overview' });
});

test('onboarding stays for a user who still needs it', () => {
  assert.deepEqual(onboardingGateDecision({ settings: 'missing' }), { type: 'stay' });
});
