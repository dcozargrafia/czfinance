import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { vapidConfig } from '../../test/push-provider.ts';
import '../../test/ts-imports.ts';

const { runScheduled } = await import('./run-scheduled.ts');

test('a run that a job stops is logged with its query, and still fails with an error that says nothing of it', async (t) => {
  const app = createTestApp();
  app.sqlite.exec('ALTER TABLE user_settings RENAME TO user_settings_gone');
  t.mock.method(console, 'log', () => {});
  const errors = t.mock.method(console, 'error', () => {});

  await assert.rejects(runScheduled(app.db, undefined, { push: vapidConfig() }), (error: Error) => {
    assert.equal(error.message, 'the scheduled run failed');
    assert.equal(error.cause, undefined);
    return true;
  });

  const entries = errors.mock.calls.map((call) => JSON.parse(String(call.arguments[0])));
  const [entry] = entries.filter(({ event }) => event === 'scheduled.run_failed');
  assert.match(entry.error.message, /^Failed query: .*"user_settings"/s);
  assert.equal(entry.error.message.includes('params'), false);
});
