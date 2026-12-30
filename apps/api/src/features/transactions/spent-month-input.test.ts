import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { listTransactionsPageInput } = await import('./list-transactions.ts');

const MONTH = { spentMonth: '2026-12', spentCurrency: 'EUR' };

test('a spent month goes with its currency and the filters that narrow it', () => {
  assert.ok(listTransactionsPageInput.safeParse({ ...MONTH, type: 'expense', categoryId: 'c1', q: 'sofa' }).success);
  assert.ok(listTransactionsPageInput.safeParse(MONTH).success);
});

for (const [reason, input] of [
  ['without its currency', { spentMonth: '2026-12' }],
  ['missing, with a currency', { spentCurrency: 'EUR' }],
  ['with a start date', { ...MONTH, from: '2026-12-01' }],
  ['with an end date', { ...MONTH, to: '2027-01-01' }],
  ['with income', { ...MONTH, type: 'income' }],
  ['that is not a month', { ...MONTH, spentMonth: '2026-13' }],
  ['outside the years a day can be read in', { ...MONTH, spentMonth: '9999-12' }],
] as const) {
  test(`a spent month is refused ${reason}`, () => {
    assert.equal(listTransactionsPageInput.safeParse(input).success, false);
  });
}
