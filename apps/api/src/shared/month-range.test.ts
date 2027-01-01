import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { log } from './log.ts';
import { addMonths, monthBounds, monthOf } from './month-range.ts';
import { sourceKey } from './source-key.ts';

test('monthOf, addMonths, and monthBounds handle year rollovers and leap years', () => {
  assert.equal(monthOf('2026-03-19'), '2026-03');
  assert.equal(addMonths('2026-03', -24), '2024-03');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2025-12', 1), '2026-01');
  assert.deepEqual(monthBounds('2024-02'), { start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(monthBounds('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(monthBounds('2026-04'), { start: '2026-04-01', end: '2026-04-30' });
});

test('sourceKey builds a stable type:id key', () => {
  assert.equal(sourceKey({ type: 'product', id: 'p1' }), 'product:p1');
  assert.equal(sourceKey({ type: 'card', id: 'c1' }), 'card:c1');
});

test('log.error emits structured JSON with normalized Error fields', () => {
  const calls: string[] = [];
  const spy = mock.method(console, 'error', (msg: string) => calls.push(msg));
  try {
    log.error('http.unhandled_error', {
      requestId: 'req-123',
      path: '/api/test',
      error: new Error('boom'),
    });
    assert.equal(calls.length, 1);
    const parsed = JSON.parse(calls[0]!) as Record<string, unknown>;
    assert.equal(parsed.level, 'error');
    assert.equal(parsed.event, 'http.unhandled_error');
    assert.equal(parsed.requestId, 'req-123');
    assert.equal(parsed.path, '/api/test');
    const { stack, ...error } = parsed.error as { stack: string[] };
    assert.deepEqual(error, { name: 'Error', message: 'boom' });
    assert.ok(stack.length > 0);
    assert.equal(typeof parsed.timestamp, 'string');
  } finally {
    spy.mock.restore();
  }
});
