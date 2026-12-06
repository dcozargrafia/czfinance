import assert from 'node:assert/strict'
import { createECDH, generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { Hono } from 'hono'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'

const { createDb } = await import('../../db.ts')
const { getWaitUntil, schedulePush } = await import('./send-push.ts')

test('scheduled push limits concurrent sends and gives every endpoint its own timeout', { timeout: 5_000 }, async (t) => {
  const { sqlite, d1 } = openTestDb()
  t.after(() => sqlite.close())
  seedCardUser(sqlite)
  const clientKey = createECDH('prime256v1').generateKeys().toString('base64url')
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const { x, y, d } = privateKey.export({ format: 'jwk' })
  assert.ok(x && y && d)
  const publicKey = Buffer.concat([Buffer.of(4), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')])
  const config = { subject: 'mailto:push@example.com', publicKey: publicKey.toString('base64url'), privateKey: d }
  const insert = sqlite.prepare(
    'INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, 1)',
  )
  for (let i = 0; i < 6; i++) {
    insert.run(`sub-${i}`, USER_ID, `https://push.example.com/${i}`, clientKey, Buffer.alloc(16).toString('base64url'))
  }

  const timeouts = new Map<AbortSignal, AbortController>()
  const timeout = t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 5_000)
    const controller = new AbortController()
    timeouts.set(controller.signal, controller)
    return controller.signal
  })
  const log = t.mock.method(console, 'error', () => {})
  let active = 0
  let peak = 0
  const signals = new Set<AbortSignal>()
  let batchStarted!: () => void
  let release!: () => void
  const firstBatch = new Promise<void>((resolve) => {
    batchStarted = resolve
  })
  const holdBatch = new Promise<void>((resolve) => {
    release = resolve
  })
  t.after(release)
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const signal = init.signal!
    signals.add(signal)
    peak = Math.max(peak, ++active)
    if (active === 5) batchStarted()
    await holdBatch
    active--
    if (url.endsWith('/0')) {
      timeouts.get(signal)?.abort(new DOMException('Timed out', 'TimeoutError'))
      signal.throwIfAborted()
    }
    return new Response(null, { status: url.endsWith('/1') ? 410 : 201 })
  })

  const tasks: Promise<void>[] = []
  assert.equal(schedulePush((task) => tasks.push(task), createDb(d1), USER_ID, 'en', config), undefined)
  assert.equal(tasks.length, 1)
  // Let either a completed (broken) task or the full first batch unblock the assertion.
  await Promise.race([firstBatch, tasks[0]])
  release()
  await tasks[0]
  assert.equal(peak, 5)
  assert.equal(fetch.mock.callCount(), 6)
  assert.equal(timeout.mock.callCount(), 6)
  assert.equal(signals.size, 6)
  assert.ok([...signals].every((signal) => timeouts.has(signal)))
  assert.equal(log.mock.callCount(), 1)
  assert.equal(sqlite.prepare("SELECT id FROM push_subscription WHERE id = 'sub-1'").get(), undefined)
})

test('push safely falls back to an inline task when Hono has no execution context', async (t) => {
  const { d1, sqlite } = openTestDb()
  t.after(() => sqlite.close())
  t.mock.method(d1, 'prepare', () => {
    throw new Error('D1 unavailable')
  })
  const log = t.mock.method(console, 'error', () => {})
  const app = new Hono().get('/', async (c) => {
    assert.equal(getWaitUntil(c), undefined)
    await schedulePush(getWaitUntil(c), createDb(d1), USER_ID, 'en', {
      subject: 'mailto:push@example.com',
      publicKey: 'unused',
      privateKey: 'unused',
    })
    assert.equal(log.mock.callCount(), 1)
    return c.text('ok')
  })

  const response = await app.request('/')
  assert.equal(response.status, 200)
})
