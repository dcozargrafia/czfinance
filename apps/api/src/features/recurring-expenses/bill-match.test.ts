import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';
import type { Bill, BillCharge } from './bill-match.ts';

const { matchBills } = await import('./bill-match.ts');

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: 'netflix',
  name: 'Netflix',
  amountCents: 1299,
  startsOn: '2026-01-10',
  nextDueOn: '2026-11-10',
  frequency: 'monthly',
  payable: true,
  movements: [],
  ...over,
});

const charge = (over: Partial<BillCharge> = {}): BillCharge => ({
  day: '2026-11-10',
  amountCents: 1299,
  text: 'NETFLIX.COM AMSTERDAM',
  ...over,
});

const recorded = (day: string, over: Partial<Bill['movements'][number]> = {}) => ({
  id: `movement-${day}`,
  day,
  paidDueOn: null,
  amountCents: 1299,
  fromStatement: false,
  ...over,
});

const keys = (charges: (BillCharge | null)[], bills: Bill[]) =>
  matchBills(charges, bills).map((row) => row.map((candidate) => candidate.key));
const suggested = (charges: (BillCharge | null)[], bills: Bill[]) =>
  matchBills(charges, bills).map((row) => row.find((candidate) => candidate.suggested)?.key ?? null);

test('a charge reaches a due date three days away and not four', () => {
  assert.deepEqual(keys([charge({ day: '2026-11-13' })], [bill()]), [['due:netflix:2026-11-10']]);
  assert.deepEqual(keys([charge({ day: '2026-11-07' })], [bill()]), [['due:netflix:2026-11-10']]);
  assert.deepEqual(keys([charge({ day: '2026-11-14' })], [bill()]), [[]]);
});

test('a variable bill is offered up to 15% away, and preselected only when the bank names it', () => {
  const light = bill({ id: 'light', name: 'Luz', amountCents: 6000 });
  const near = { day: '2026-11-10', amountCents: 6800 };
  assert.deepEqual(keys([{ ...near, text: 'IBERDROLA' }], [light]), [['due:light:2026-11-10']]);
  assert.deepEqual(suggested([{ ...near, text: 'IBERDROLA' }], [light]), [null]);
  // The name has to be a word of its own.
  assert.deepEqual(suggested([{ ...near, text: 'CAJA ANDALUZA' }], [light]), [null]);
  assert.deepEqual(suggested([{ ...near, text: 'RECIBO LUZ NOV' }], [light]), ['due:light:2026-11-10']);
  assert.deepEqual(suggested([{ ...near, amountCents: 6000, text: 'IBERDROLA' }], [light]), ['due:light:2026-11-10']);
  assert.deepEqual(keys([{ ...near, amountCents: 7000, text: 'LUZ' }], [light]), [[]]);
});

test('a bill that cannot be paid here is not offered, and neither is one for a skipped row', () => {
  assert.deepEqual(keys([charge()], [bill({ payable: false })]), [[]]);
  assert.deepEqual(keys([null], [bill()]), [[]]);
  assert.deepEqual(keys([null, charge()], [bill()]), [[], ['due:netflix:2026-11-10']]);
});

test('two bills that fit equally are both offered and none is preselected', () => {
  const other = bill({ id: 'gym', name: 'Gimnasio' });
  assert.deepEqual(keys([charge({ text: 'RECIBO' })], [bill(), other]), [
    ['due:netflix:2026-11-10', 'due:gym:2026-11-10'],
  ]);
  assert.deepEqual(suggested([charge({ text: 'RECIBO' })], [bill(), other]), [null]);
  // The name in the bank's text breaks the tie.
  assert.deepEqual(suggested([charge()], [other, bill()]), ['due:netflix:2026-11-10']);
});

test('one due date is preselected for one charge, the one the bank names', () => {
  assert.deepEqual(suggested([charge({ text: 'CENA' }), charge()], [bill()]), [null, 'due:netflix:2026-11-10']);
});

test('a statement of three months pays three due dates, and a gap stops the proposal', () => {
  const late = bill({ nextDueOn: '2026-09-10' });
  const months = ['2026-09-11', '2026-10-10', '2026-11-12'].map((day) => charge({ day }));
  assert.deepEqual(suggested(months, [late]), [
    'due:netflix:2026-09-10',
    'due:netflix:2026-10-10',
    'due:netflix:2026-11-10',
  ]);
  assert.deepEqual(suggested(months.slice(1), [late]), [null, null]);
  assert.deepEqual(keys(months.slice(1), [late]), [['due:netflix:2026-10-10'], ['due:netflix:2026-11-10']]);
});

test('an expense already recorded is found by its day and by the due date it paid', () => {
  // Due the 10th, confirmed the 19th, charged the 11th.
  const confirmed = bill({
    nextDueOn: '2026-12-10',
    movements: [recorded('2026-11-19', { paidDueOn: '2026-11-10' })],
  });
  assert.deepEqual(suggested([charge({ day: '2026-11-11' })], [confirmed]), ['movement:movement-2026-11-19']);
  assert.deepEqual(suggested([charge({ day: '2026-11-19' })], [confirmed]), ['movement:movement-2026-11-19']);
  assert.deepEqual(keys([charge({ day: '2026-11-15' })], [confirmed]), [[]]);
  // Linked to the bill afterwards, it paid no due date: only its own day counts.
  const linked = bill({ nextDueOn: '2026-12-10', movements: [recorded('2026-11-19')] });
  assert.deepEqual(keys([charge({ day: '2026-11-11' })], [linked]), [[]]);
});

test('the due date an expense paid is the stored one, not the last before it', () => {
  // September paid in November, October and November skipped.
  const late = bill({ nextDueOn: '2026-12-10', movements: [recorded('2026-11-19', { paidDueOn: '2026-09-10' })] });
  assert.deepEqual(keys([charge({ day: '2026-09-11' })], [late]), [['movement:movement-2026-11-19']]);
  assert.deepEqual(keys([charge({ day: '2026-11-11' })], [late]), [[]]);
});

test('two months confirmed on one day each meet the charge of their own month', () => {
  const confirmed = bill({
    nextDueOn: '2026-12-10',
    movements: [
      recorded('2026-11-19', { id: 'a', paidDueOn: '2026-11-10' }),
      recorded('2026-11-19', { id: 'b', paidDueOn: '2026-10-10' }),
    ],
  });
  assert.deepEqual(suggested([charge({ day: '2026-10-11' }), charge({ day: '2026-11-11' })], [confirmed]), [
    'movement:b',
    'movement:a',
  ]);
});

test('an expense that already holds its charge is not offered again', () => {
  const joined = bill({ nextDueOn: '2026-12-10', movements: [recorded('2026-11-10', { fromStatement: true })] });
  assert.deepEqual(keys([charge()], [joined]), [[]]);
});
