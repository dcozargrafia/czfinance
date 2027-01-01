import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { memoryBucket, signInGuest, uploadFile } from '../../test/guest.ts';

const post = (app: ReturnType<typeof createTestApp>, path: string, body: object, cookie = '', ip = '203.0.113.9') =>
  app.request(`/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://app.test', cookie, 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });

test('an address may open twenty guests an hour, however far apart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const app = createTestApp();
  const open = async (ip?: string) => {
    t.mock.timers.setTime(Date.now() + 60_000);
    return (await post(app, '/sign-in/anonymous', {}, '', ip)).status;
  };
  for (let index = 0; index < 20; index += 1) assert.equal(await open(), 200);
  assert.equal(await open(), 429);
  assert.equal(await open('198.51.100.7'), 200);
});

test('a guest has no route to delete itself', async () => {
  const app = createTestApp();
  const guest = await signInGuest(app);
  assert.equal((await post(app, '/delete-anonymous-user', {}, guest.cookie)).status, 404);
  assert.ok(app.sqlite.prepare('SELECT id FROM user WHERE id = ?').get(guest.userId));
});

test('a guest that signs up leaves its ledger and its files to the account, and is deleted', async () => {
  const { bucket, files } = memoryBucket();
  const app = createTestApp({ DOCUMENTS: bucket });
  const guest = await signInGuest(app);
  for (let index = 0; index < 5; index += 1) assert.equal((await uploadFile(app, guest)).status, 201);
  const count = (table: string, userId: string) =>
    app.sqlite.prepare(`SELECT count(*) AS n FROM "${table}" WHERE user_id = ?`).get(userId)!.n;
  const movements = count('transaction', guest.userId);
  assert.ok(Number(movements) > 0);

  const password = 'password1234';
  const body = { email: 'ana@example.com', name: 'Ana', password, confirmPassword: password };
  const response = await post(app, '/sign-up/email', body, guest.cookie);
  assert.equal(response.status, 200);
  const { user } = (await response.json()) as { user: { id: string } };

  assert.equal(app.sqlite.prepare('SELECT id FROM user WHERE id = ?').get(guest.userId), undefined);
  assert.equal(count('transaction', user.id), movements);
  assert.equal(count('document', user.id), 5);
  assert.equal(files.size, 5);
  // An account now, so the limit of a guest is gone.
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  assert.equal((await uploadFile(app, { userId: user.id, cookie })).status, 201);
});
