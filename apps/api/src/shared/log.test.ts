import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { DrizzleQueryError } from 'drizzle-orm';
import { log, safeMessage, safePath } from './log.ts';

const SECRET = 'Rent for Ana';

/** The one line `log.error` writes, as text and parsed. */
function written(fields: Record<string, unknown>) {
  const write = mock.method(console, 'error', () => {});
  try {
    log.error('test.failed', fields);
    const line = write.mock.calls[0]?.arguments[0] as string;
    return { line, entry: JSON.parse(line) };
  } finally {
    write.mock.restore();
  }
}

const queryError = () =>
  new DrizzleQueryError(
    'select "id" from "movement"\nwhere "title" = ?',
    [SECRET, 'ana@example.com'],
    new Error('D1_ERROR: UNIQUE constraint failed: user.email: SQLITE_CONSTRAINT'),
  );

test('a failed query is logged with its SQL, its cause and its stack, and without its values', () => {
  const { line, entry } = written({ error: queryError() });
  assert.equal(entry.error.message, 'Failed query: select "id" from "movement"\nwhere "title" = ?');
  assert.equal(entry.error.cause.message, 'D1_ERROR: UNIQUE constraint failed: user.email: SQLITE_CONSTRAINT');
  assert.match(entry.error.stack[0], /^at .*log\.test\.ts/);
  assert.equal(line.includes(SECRET), false);
  assert.equal(line.includes('ana@example.com'), false);
});

test('an error is cleaned wherever it is: a cause, a list, an object or a toJSON of its own', () => {
  const converts = Object.assign(new Error('refused'), { toJSON: () => ({ body: SECRET }) });
  const { line, entry } = written({
    error: new Error('outer', { cause: new Error('middle', { cause: queryError() }) }),
    list: [queryError()],
    nested: { deep: { failure: queryError() } },
    converts,
  });
  assert.equal(line.includes(SECRET), false);
  assert.match(entry.error.cause.cause.message, /^Failed query: select/);
  assert.match(entry.list[0].message, /^Failed query: select/);
  assert.match(entry.nested.deep.failure.message, /^Failed query: select/);
  assert.equal(entry.converts.message, 'refused');
});

test('a chain of causes that never ends is cut', () => {
  const loop = new Error('loop');
  loop.cause = loop;
  assert.match(written({ error: loop }).line, /loop/);
});

test('something thrown that is not an error leaves only its type', () => {
  assert.deepEqual(written({ error: { title: SECRET } }).entry.error, { name: 'object' });
  assert.deepEqual(written({ error: SECRET }).entry.error, { name: 'string' });
  assert.equal('error' in written({ error: undefined }).entry, false);
});

test('a message keeps its reason and loses the data', () => {
  let parseMessage = '';
  try {
    JSON.parse(SECRET);
  } catch (error) {
    parseMessage = (error as Error).message;
  }
  assert.equal(parseMessage.includes('Rent'), true);
  assert.equal(safeMessage(parseMessage).includes('Rent'), false);

  assert.equal(
    safeMessage(`D1_TYPE_ERROR: Type 'object' not supported for value '${SECRET}'`),
    "D1_TYPE_ERROR: Type 'object' not supported",
  );
  assert.equal(safeMessage('smtp: 550 <ana+bank@example.com> refused'), 'smtp: 550 <[email]> refused');
  assert.equal(safeMessage(`first line\n${SECRET}`), 'first line');
  assert.equal(
    safeMessage("Cannot read properties of undefined (reading 'id')"),
    "Cannot read properties of undefined (reading 'id')",
  );
});

test('a stack that does not repeat the message is left out', () => {
  const error = Object.assign(new Error('refused'), { stack: `Error: ${SECRET}\n    at somewhere` });
  assert.equal('stack' in written({ error }).entry.error, false);
});

test('the token of a reset link is not part of the path', () => {
  assert.equal(safePath('/api/auth/reset-password/abc123'), '/api/auth/reset-password/:token');
  assert.equal(safePath('/api/auth/reset-password'), '/api/auth/reset-password');
  assert.equal(safePath('/api/transactions/1'), '/api/transactions/1');
});
