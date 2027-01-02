import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError, api, unwrap } from '#/shared/api';
import { m } from '#/shared/i18n';
import { invalidateFor } from '#/shared/invalidation';

const SYNCED_SUBSCRIPTION_KEY = 'dqfinance:push-synced';

/** Per account: what one person turns off says nothing about the next one on this browser. */
const turnedOffKey = (userId: string) => `dqfinance:push-off:${userId}`;

/**
 * Whether the user turned notifications off in Settings on this browser. The browser's permission
 * stays granted, and a sign-out drops the subscription too, so neither tells it (#277).
 */
function isTurnedOff(userId: string): boolean {
  try {
    return localStorage.getItem(turnedOffKey(userId)) !== null;
  } catch {
    return false;
  }
}

function rememberTurnedOff(userId: string, off: boolean) {
  try {
    if (off) localStorage.setItem(turnedOffKey(userId), '1');
    else localStorage.removeItem(turnedOffKey(userId));
  } catch {
    // Storage can be blocked; it must not prevent turning them on or off.
  }
}

/** Standard base64 (what `atob` reads) to the base64url the server and Web Push speak. */
function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** The server's VAPID key is base64url; `applicationServerKey` wants bytes. */
function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  // atob rejects a VAPID key that omitted its padding.
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return new Uint8Array([...binary].map((character) => character.charCodeAt(0)));
}

function subscriptionKeys(subscription: PushSubscription) {
  const p256dh = subscription.getKey('p256dh');
  const auth = subscription.getKey('auth');
  if (!p256dh || !auth) throw new Error(m.error_generic());
  return { p256dh: toBase64Url(new Uint8Array(p256dh)), auth: toBase64Url(new Uint8Array(auth)) };
}

function subscriptionPayload(subscription: PushSubscription) {
  return { endpoint: subscription.endpoint, ...subscriptionKeys(subscription) };
}

async function subscribe() {
  const { publicKey } = await unwrap(api.api['push-subscriptions']['vapid-public-key'].$get());
  await navigator.serviceWorker.register('/push-sw.js');
  // register() resolves while the worker is still installing. subscribe() requires it active.
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: fromBase64Url(publicKey),
  });
}

/** Tells the page that the shell subscribed this browser by itself, which can end after Settings has looked. */
const subscribedListeners = new Set<() => void>();

export function onPushSubscribed(listener: () => void) {
  subscribedListeners.add(listener);
  return () => {
    subscribedListeners.delete(listener);
  };
}

const isOwnedElsewhere = (caught: unknown) => caught instanceof ApiError && caught.code === 'push_subscription_owned';

/**
 * Stores this browser's subscription and returns the payload stored. One the server refuses as
 * another account's was left by a session that ended without the sign-out button (it expired):
 * the browser drops it and subscribes again. A new subscription brings a new endpoint, so no
 * account takes over another's row, and the old one goes at its next push (410) (#126).
 */
async function saveSubscription(subscription: PushSubscription) {
  const json = subscriptionPayload(subscription);
  try {
    await unwrap(api.api['push-subscriptions'].$put({ json }));
    return json;
  } catch (caught) {
    if (!isOwnedElsewhere(caught)) throw caught;
  }
  await subscription.unsubscribe();
  const renewed = subscriptionPayload(await subscribe());
  await unwrap(api.api['push-subscriptions'].$put({ json: renewed }));
  return renewed;
}

/** Turned on in Settings: registers the worker, subscribes with the server's VAPID key, and stores the subscription. */
export async function enablePush(userId: string) {
  rememberTurnedOff(userId, false);
  await saveSubscription(await subscribe());
}

/** Turned off in Settings: it stays off on this browser until the user turns it on again. */
export async function disablePush(userId: string) {
  rememberTurnedOff(userId, true);
  await dropSubscription();
}

/** Unsubscribes this browser and forgets the endpoint server-wide. */
async function dropSubscription() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  try {
    localStorage.removeItem(SYNCED_SUBSCRIPTION_KEY);
  } catch {
    // Storage can be blocked; it must not prevent unsubscribing.
  }
  await subscription.unsubscribe();
  await unwrap(api.api['push-subscriptions'].$delete({ json: { endpoint } }));
}

/**
 * Sign-out: this browser stops receiving the account's pushes (#126). Best effort, because nothing
 * may keep someone from signing out: the browser's unsubscribe alone stops delivery, and a row the
 * server still holds goes at its next push (410).
 */
export async function dropPushOnSignOut() {
  if (!pushSupported()) return;
  await dropSubscription().catch(() => {});
}

function currentSubscription() {
  return navigator.serviceWorker.getRegistration().then((registration) => registration?.pushManager.getSubscription());
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const hasPushSubscription = async (userId: string) =>
  !isTurnedOff(userId) && Boolean(await currentSubscription());

/**
 * Whether the Worker has its VAPID keys. A 503 push_not_configured means it does not; any other
 * failure (server unreachable) is not this question, so it stays out of the section's message.
 */
export async function pushServerConfigured(): Promise<boolean> {
  try {
    await unwrap(api.api['push-subscriptions']['vapid-public-key'].$get());
    return true;
  } catch (caught) {
    return !(caught instanceof ApiError && caught.code === 'push_not_configured');
  }
}

/**
 * Signed-in shell: refresh the stored subscription the browser already allowed, and refresh the
 * finance queries when a push reaches this tab. Permission is asked for on the settings page only.
 *
 * A new password deletes every subscription the server holds, and leaves this device, or one that
 * signs in again, with a new session. So the session is part of what is remembered as sent: a new
 * one sends the subscription again.
 */
export function usePushUpdates(userId: string | undefined, sessionId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId || !sessionId || !pushSupported()) return;
    let active = true;

    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== 'finance-changed') return;
      // A recorded expense; balances are computed, so nothing is patched into the cache.
      void invalidateFor(queryClient, 'money');
    };
    navigator.serviceWorker.addEventListener('message', onMessage);

    // Store a fingerprint, not the endpoint or Web Push auth secret.
    async function fingerprintOf(json: ReturnType<typeof subscriptionPayload>) {
      const input = new TextEncoder().encode(JSON.stringify([userId, sessionId, json]));
      const digest = await crypto.subtle.digest('SHA-256', input);
      return toBase64Url(new Uint8Array(digest));
    }

    async function sync(owner: string) {
      const current = await currentSubscription();
      if (!active) return;
      if (isTurnedOff(owner)) {
        // Not this account's: another one left it when its session expired. Its row goes at the next push (410).
        await current?.unsubscribe();
        return;
      }
      const subscription = current ?? (await subscribe());
      const fingerprint = await fingerprintOf(subscriptionPayload(subscription));
      try {
        if (localStorage.getItem(SYNCED_SUBSCRIPTION_KEY) === fingerprint) return;
      } catch {
        // Sync normally if storage is blocked.
      }
      if (!active) return;
      const saved = await saveSubscription(subscription);
      subscribedListeners.forEach((tell) => tell());
      if (active) localStorage.setItem(SYNCED_SUBSCRIPTION_KEY, await fingerprintOf(saved));
    }

    // Only successful saves are remembered; the next page load retries a failure.
    if (Notification.permission === 'granted') void sync(userId).catch(() => {});

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, [userId, sessionId, queryClient]);
}
