import api, { createDb, runScheduled } from '@dqfinance/api'
import { paraglideMiddleware } from '@dqfinance/i18n/server'
import handler from '@tanstack/react-start/server-entry'

// Paths apps/api owns; everything else is the web app. Same origin, so the session cookie is first-party.
const isApiPath = (path: string) => path.startsWith('/api/') || path.startsWith('/.well-known/') || path === '/mcp'

export default {
  // Typed from Hono's fetch: apps/web has DOM types, not the Workers globals.
  fetch(...args: Parameters<typeof api.fetch>) {
    const [request] = args
    // The middleware reads the locale cookie and holds it for the request, so the server
    // renders the same language the browser asks for. Without it the server falls back to
    // the base locale and the page that the server sent does not match the one the client
    // renders (React's hydration error 418).
    return paraglideMiddleware(request, () =>
      isApiPath(new URL(request.url).pathname) ? api.fetch(...args) : handler.fetch(request),
    )
  },
  // The daily cron (`triggers` in wrangler.jsonc): deletes abandoned guests, checks bill reminders,
  // and syncs the bank accounts whose turn it is. The secret is what unseals a user's bank key.
  scheduled(_controller: unknown, env: CloudflareBindings, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    // An optional secret, absent when the instance leaves bank sync off (S2), so it is not one of the
    // generated bindings: apps/api's AppEnv declares it the same way.
    const bankSecret = (env as { BANK_CREDENTIALS_KEY?: string }).BANK_CREDENTIALS_KEY
    ctx.waitUntil(runScheduled(createDb(env.DB), undefined, { bankSecret }))
  },
}
