import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import { memoryBucket, signInGuest, uploadFile } from '../../test/guest.ts';
import '../../test/ts-imports.ts';

const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 86_400_000;

/** A guest and an account, each with files, and what one run logs. */
async function setup(t: TestContext) {
  const { bucket, files, refuse } = memoryBucket();
  const app = createTestApp({ DOCUMENTS: bucket });
  const guest = await signInGuest(app);
  const user = await app.signUp();
  seedSettings(app.sqlite, user.userId);
  seedProduct(app.sqlite, user.userId, 'product-1');
  for (const owner of [guest, guest, user]) assert.equal((await uploadFile(app, owner)).status, 201);

  const lines: string[] = [];
  for (const method of ['error', 'log', 'info'] as const)
    t.mock.method(console, method, (line: unknown) => void lines.push(String(line)));
  const run = async (days: number) => {
    lines.length = 0;
    await runScheduled(app.db, new Date(Date.now() + days * DAY_MS), { documents: bucket });
    return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  };
  const guests = () => app.sqlite.prepare('SELECT id FROM user WHERE is_anonymous = 1').all().length;
  return { app, files, refuse, run, guests, guest, user };
}

test('the files of a guest go with it, and nobody else’s', async (t) => {
  const { files, run, guests, user } = await setup(t);

  await run(1);
  assert.equal(files.size, 3, 'a recent guest keeps them');

  const [cleanup] = await run(30);
  assert.equal(guests(), 0);
  assert.deepEqual(
    [...files].map((key) => key.split('/')[0]),
    [user.userId],
  );
  assert.equal(cleanup!.files, 2);
  assert.equal(cleanup!.filesLeft, 0);
});

test('a delete that fails is tried once more', async (t) => {
  const { files, refuse, run } = await setup(t);
  refuse(1);

  assert.equal((await run(30))[0]!.filesLeft, 0);
  assert.equal(files.size, 1);
});

test('files that cannot be deleted are counted, and the cleanup and the rest of the run finish', async (t) => {
  const { files, refuse, run, guests, guest } = await setup(t);
  refuse(2);

  const events = await run(30);
  assert.equal(guests(), 0);
  assert.equal(files.size, 3);
  const left = events.find(({ event }) => event === 'scheduled.guest_files_left')!;
  assert.equal(left.count, 2);
  assert.ok(!JSON.stringify(events).includes(guest.userId), 'no key and no id is logged');
  assert.deepEqual(
    events.filter(({ event }) => event === 'scheduled.job_summary').map(({ job, failed }) => [job, failed]),
    ['guest_cleanup', 'due_bills', 'expiry_reminder', 'bank_sync', 'monthly_summary'].map((job) => [job, false]),
  );
});
