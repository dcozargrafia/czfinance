import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import { memoryBucket, signInGuest, uploadFile } from '../../test/guest.ts';

const MB = 1024 * 1024;

const setup = () => {
  const { bucket, files } = memoryBucket();
  const app = createTestApp({ DOCUMENTS: bucket });
  const rows = () => app.sqlite.prepare('SELECT r2_key FROM document ORDER BY r2_key').all();
  return { app, files, keys: () => rows().map((row) => String(row.r2_key)) };
};

test('a guest keeps up to five files, and has room again after deleting one', async () => {
  const { app, files, keys } = setup();
  const guest = await signInGuest(app);
  for (let index = 0; index < 5; index += 1) assert.equal((await uploadFile(app, guest)).status, 201);

  const refused = await uploadFile(app, guest);
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), {
    code: 'guest_document_limit',
    message: 'A guest can keep up to 5 files, 10 MB in all. Create an account to upload more.',
  });
  assert.equal(files.size, 5);

  const { id } = app.sqlite.prepare('SELECT id FROM document LIMIT 1').get()!;
  const headers = { cookie: guest.cookie, origin: 'https://app.test' };
  assert.equal((await app.request(`/api/documents/${id}`, { method: 'DELETE', headers })).status, 200);
  assert.equal((await uploadFile(app, guest)).status, 201);
  assert.deepEqual(keys(), [...files].sort());
});

test('a guest keeps up to 10 MB in all', async () => {
  const { app, files } = setup();
  const guest = await signInGuest(app);

  assert.equal((await uploadFile(app, guest, 6 * MB)).status, 201);
  assert.equal((await uploadFile(app, guest, 4 * MB + 1)).status, 409);
  assert.equal((await uploadFile(app, guest, 4 * MB)).status, 201);
  assert.equal(files.size, 2);
});

test('uploads sent together stop at the limit too, and leave no file without its row', async () => {
  const { app, files, keys } = setup();
  const guest = await signInGuest(app);

  const answers = await Promise.all(Array.from({ length: 12 }, () => uploadFile(app, guest)));
  assert.equal(answers.filter(({ status }) => status === 201).length, 5);
  assert.equal(answers.filter(({ status }) => status === 409).length, 7);
  assert.equal(keys().length, 5);
  assert.deepEqual(keys(), [...files].sort());
});

test('an account has no such limit, and its row holds what was uploaded', async () => {
  const { app } = setup();
  const user = await app.signUp();
  seedSettings(app.sqlite, user.userId);
  seedProduct(app.sqlite, user.userId, 'product-1');
  const before = Date.now();

  for (let index = 0; index < 7; index += 1) assert.equal((await uploadFile(app, user, 2 * MB)).status, 201);

  const { id, r2_key, created_at, ...row } = app.sqlite.prepare('SELECT * FROM document LIMIT 1').get()!;
  assert.equal(r2_key, `${user.userId}/${id}`);
  assert.ok(Number(created_at) >= before && Number(created_at) <= Date.now());
  assert.deepEqual(
    { ...row },
    {
      user_id: user.userId,
      product_id: 'product-1',
      cash_wallet_id: null,
      card_id: null,
      name: 'terms.pdf',
      content_type: 'application/pdf',
      size_bytes: 2 * MB,
    },
  );
});
