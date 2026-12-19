import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planNewAccount, sameName } from './plan-new-account.ts';

const base = {
  name: 'Bancolombia',
  accountChoice: 'new',
  creatingAccount: true,
  openingBalance: 5_000,
};

test('a fresh create makes the bank, the account and the opening adjustment', () => {
  assert.deepEqual(planNewAccount(base), { bankId: undefined, accountId: undefined, adjustBalance: true });
});

test('a bank and account that already exist are reused, and a zero opening makes no adjustment', () => {
  assert.deepEqual(
    planNewAccount({ ...base, matchedBankId: 'b1', creatingAccount: false, accountChoice: 'a1', openingBalance: 0 }),
    { bankId: 'b1', accountId: 'a1', adjustBalance: false },
  );
});

test('a retry after the bank was created reuses it instead of creating it twice', () => {
  assert.deepEqual(planNewAccount({ ...base, createdBank: { id: 'b9', name: 'Bancolombia' } }), {
    bankId: 'b9',
    accountId: undefined,
    adjustBalance: true,
  });
});

test('a retry after the account was created reuses it too, matching the bank without case', () => {
  assert.deepEqual(
    planNewAccount({
      ...base,
      createdBank: { id: 'b9', name: 'bancolombia' },
      createdAccount: { id: 'a9', bankId: 'b9' },
    }),
    { bankId: 'b9', accountId: 'a9', adjustBalance: true },
  );
});

test('an account created under another bank is not reused', () => {
  assert.deepEqual(planNewAccount({ ...base, matchedBankId: 'b1', createdAccount: { id: 'a9', bankId: 'b2' } }), {
    bankId: 'b1',
    accountId: undefined,
    adjustBalance: true,
  });
});

test('a created bank with another name is not reused, and the matched bank wins over it', () => {
  assert.deepEqual(planNewAccount({ ...base, name: 'Davivienda', createdBank: { id: 'b9', name: 'Bancolombia' } }), {
    bankId: undefined,
    accountId: undefined,
    adjustBalance: true,
  });
  assert.deepEqual(planNewAccount({ ...base, matchedBankId: 'b1', createdBank: { id: 'b9', name: 'Bancolombia' } }), {
    bankId: 'b1',
    accountId: undefined,
    adjustBalance: true,
  });
});

test('a bank name matches without case or accent', () => {
  assert.equal(sameName('Bancolombia', 'bancolombia'), true);
  assert.equal(sameName('Bancolombia', 'Davivienda'), false);
});
