import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import type { DocumentBucket } from './document-bucket.ts';

const { createDb } = await import('../../db.ts');
const { deleteDocument } = await import('./document-storage.ts');
const { uploadDocument } = await import('./upload-document.ts');

test('uploadDocument cleans up R2 object best-effort when D1 insert fails', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);

  // The D1 insert throws after bucket.put succeeds.
  sqlite.exec(`create trigger refuse before insert on document begin select raise(abort, 'no'); end`);

  const stored = new Set<string>();
  const deleted: string[] = [];
  const bucket: DocumentBucket = {
    put: async (key) => {
      stored.add(key);
    },
    get: async () => null,
    delete: async (key) => {
      deleted.push(key);
      stored.delete(key);
    },
  };

  const file = new File(['hello'], 'statement.pdf', { type: 'application/pdf' });
  await assert.rejects(
    uploadDocument(bucket, createDb(d1), USER_ID, {
      sourceType: 'product',
      sourceId: 'product-1',
      file,
    }),
  );
  assert.equal(deleted.length, 1, 'R2 object must be cleaned up after D1 insert failure');
  assert.equal(stored.size, 0, 'no orphan R2 object left behind');
});

test('deleteDocument deletes R2 before D1 so a transient R2 failure can be retried cleanly', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    insert into document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at)
    values ('doc-1', 'user-1', 'product-1', 'statement.pdf', 'application/pdf', 5, 'user-1/doc-1', 1)
  `);
  const db = createDb(d1);

  let attempts = 0;
  const bucket: DocumentBucket = {
    put: async () => {},
    get: async () => null,
    delete: async () => {
      attempts++;
      if (attempts === 1) throw new Error('R2 temporary outage');
    },
  };

  // First call fails on R2 -> D1 row must still exist.
  await assert.rejects(deleteDocument(bucket, db, USER_ID, 'doc-1'), /R2 temporary outage/);
  const stillThere = sqlite.prepare(`select id from document where id = 'doc-1'`).get();
  assert.ok(stillThere, 'D1 row must remain when R2 delete fails');

  // Retry succeeds and removes D1 row.
  const result = await deleteDocument(bucket, db, USER_ID, 'doc-1');
  assert.deepEqual(result, { id: 'doc-1' });
  const gone = sqlite.prepare(`select id from document where id = 'doc-1'`).get();
  assert.equal(gone, undefined);
});
