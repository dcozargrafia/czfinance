import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchTransfers, type TransferCharge, type TransferLeg } from './transfer-match.ts';

const leg = (over: Partial<TransferLeg> = {}): TransferLeg => ({
  key: 'leg:one:from',
  type: 'expense',
  amounts: [20_000],
  days: ['2026-11-10'],
  taken: false,
  ...over,
});
const charge = (over: Partial<TransferCharge> = {}): TransferCharge => ({
  type: 'expense',
  day: '2026-11-10',
  amountCents: 20_000,
  ...over,
});
/** Each charge's candidates as `key`, with a star on the preselected one. */
const matches = (charges: (TransferCharge | null)[], legs: TransferLeg[]) =>
  matchTransfers(charges, legs).map((own) => own.map(({ leg: { key }, suggested }) => (suggested ? `${key}*` : key)));

test('a charge matches the side it is: type, exact amount and at most three days', () => {
  const legs = [leg()];
  assert.deepEqual(matches([charge()], legs), [['leg:one:from*']]);
  assert.deepEqual(matches([charge({ type: 'income' })], legs), [[]]);
  assert.deepEqual(matches([charge({ amountCents: 20_001 })], legs), [[]]);
  assert.deepEqual(matches([charge({ day: '2026-11-13' })], legs), [['leg:one:from']]);
  assert.deepEqual(matches([charge({ day: '2026-11-14' })], legs), [[]]);
  assert.deepEqual(matches([null], legs), [[]]);
});

test('the bank may charge the fee inside the same line', () => {
  const legs = [leg({ amounts: [20_000, 20_350] })];
  assert.deepEqual(matches([charge({ amountCents: 20_350 })], legs), [['leg:one:from*']]);
});

test('any of its days counts: when it left, when it arrived, or the due date it paid', () => {
  const legs = [leg({ days: ['2026-11-10', '2026-11-20'] })];
  assert.deepEqual(matches([charge({ day: '2026-11-19' })], legs), [['leg:one:from*']]);
});

test('a side the bank already brought takes no second charge', () => {
  assert.deepEqual(matches([charge()], [leg({ taken: true })]), [[]]);
});

test('only a lone candidate within a day is preselected', () => {
  assert.deepEqual(matches([charge({ day: '2026-11-11' })], [leg()]), [['leg:one:from*']]);
  assert.deepEqual(matches([charge({ day: '2026-11-12' })], [leg()]), [['leg:one:from']]);
  assert.deepEqual(matches([charge()], [leg(), leg({ key: 'leg:two:from' })]), [['leg:one:from', 'leg:two:from']]);
});

test('of two charges for one side only the strictly nearest is preselected', () => {
  assert.deepEqual(matches([charge(), charge()], [leg()]), [['leg:one:from'], ['leg:one:from']]);
  assert.deepEqual(matches([charge({ day: '2026-11-11' }), charge()], [leg()]), [['leg:one:from'], ['leg:one:from*']]);
});
