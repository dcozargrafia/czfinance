import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transferRoute, transferSideLabel, type TransferSide } from './transfer-side.ts';

const side = (over: Partial<TransferSide> = {}): TransferSide => ({
  type: 'product',
  id: 'id',
  name: 'Principal',
  bankName: 'Bancolombia',
  last4: '9845',
  ...over,
});
const cash = side({ type: 'cash_wallet', name: 'Efectivo', bankName: null, last4: null });

test('the full label says the bank, the account and its digits', () => {
  assert.equal(transferSideLabel(side()), 'Bancolombia · Principal ••••\u00a09845');
  assert.equal(transferSideLabel(side({ last4: null })), 'Bancolombia · Principal');
  assert.equal(transferSideLabel(side({ bankName: null })), 'Principal ••••\u00a09845');
  assert.equal(transferSideLabel(cash), 'Efectivo');
});

test('between two banks the banks lead and the accounts are the detail', () => {
  assert.deepEqual(transferRoute(side(), side({ name: 'Nómina', bankName: 'Santander' })), {
    from: 'Bancolombia',
    to: 'Santander',
    detail: ['Principal', 'Nómina'],
  });
});

test('inside one bank the accounts lead and the bank is the detail (#254)', () => {
  assert.deepEqual(transferRoute(side(), side({ name: 'Ahorro', last4: '2001' })), {
    from: 'Principal',
    to: 'Ahorro',
    detail: ['Bancolombia'],
  });
});

test('a card of the same bank leads with its own name', () => {
  assert.equal(transferRoute(side(), side({ type: 'card', name: 'Visa Signature' })).to, 'Visa Signature');
});

test('two accounts of one bank with the same name are told apart by their digits', () => {
  const { from, to } = transferRoute(side(), side({ last4: '2001' }));
  assert.deepEqual([from, to], ['Principal ••••\u00a09845', 'Principal ••••\u00a02001']);
});

test('a cash wallet has no bank, so its name leads and only the other side has a detail', () => {
  assert.deepEqual(transferRoute(side(), cash), { from: 'Bancolombia', to: 'Efectivo', detail: ['Principal'] });
});

test('two sides without a bank are not one bank: their names lead, with no detail', () => {
  assert.deepEqual(transferRoute(side({ bankName: null }), cash), { from: 'Principal', to: 'Efectivo', detail: [] });
});
