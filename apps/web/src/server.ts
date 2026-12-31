// apps/api type-checks this file too, through its bindings, without the types of Vite's client.
/// <reference types="vite/types/importMeta.d.ts" />
import api, { createDb, pushConfigFrom, runScheduled } from '@dqfinance/api';
import { paraglideMiddleware } from '@dqfinance/i18n/server';
import handler from '@tanstack/react-start/server-entry';
import { createNonce, withSecurityHeaders } from './shared/security-headers';

// Paths apps/api owns; everything else is the web app. Same origin, so the session cookie is first-party.
const isApiPath = (path: string) => path.startsWith('/api/') || path.startsWith('/.well-known/') || path === '/mcp';

// Vite's dev server writes inline scripts of its own, so the policy would only report those.
const newPageNonce = () => (import.meta.env.DEV ? undefined : createNonce());

/** A page of the web app. The router puts the nonce on every script it writes (`router.tsx`). */
async function servePage(request: Request) {
  const nonce = newPageNonce();
  return withSecurityHeaders(await handler.fetch(request, { context: { nonce } }), nonce);
}

export default {
  // Typed from Hono's fetch: apps/web has DOM types, not the Workers globals.
  fetch(...args: Parameters<typeof api.fetch>) {
    const [request] = args;
    // The middleware reads the locale cookie and holds it for the request, so the server
    // renders the same language the browser asks for. Without it the server falls back to
    // the base locale and the page that the server sent does not match the one the client
    // renders (React's hydration error 418).
    return paraglideMiddleware(request, async () =>
      isApiPath(new URL(request.url).pathname) ? withSecurityHeaders(await api.fetch(...args)) : servePage(request),
    );
  },
  // The daily cron (`triggers` in wrangler.jsonc): deletes abandoned guests, checks bill reminders,
  // and syncs the bank accounts whose turn it is. The secret is what unseals a user's bank key.
  scheduled(_controller: unknown, env: CloudflareBindings, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    // Optional secrets, so they are not among the generated bindings: apps/api's AppEnv declares them
    // the same way. Absent keys turn the feature off instead of throwing.
    const secrets = env as {
      BANK_CREDENTIALS_KEY?: string;
      VAPID_PUBLIC_KEY?: string;
      VAPID_PRIVATE_KEY?: string;
      VAPID_SUBJECT?: string;
    };
    ctx.waitUntil(
      runScheduled(createDb(env.DB), undefined, {
        bankSecret: secrets.BANK_CREDENTIALS_KEY,
        push: pushConfigFrom(secrets),
        documents: env.DOCUMENTS,
      }),
    );
  },
};
