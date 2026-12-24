import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countsInstallments, monthTotals, netWorth, totalsIn } from './totals.ts';

test('period totals sum one currency in cents', () => {
  const rows = [
    { type: 'income' as const, currency: 'COP', amount: 0.1 },
    { type: 'income' as const, currency: 'COP', amount: 0.2 },
    { type: 'expense' as const, currency: 'COP', amount: 45000.5 },
    { type: 'expense' as const, currency: 'USD', amount: 9 },
  ];
  assert.deepEqual(totalsIn(rows, 'COP'), { income: 0.3, expense: 45000.5, net: -45000.2 });
  assert.deepEqual(totalsIn(rows, 'EUR'), { income: 0, expense: 0, net: 0 });
});

test('net worth keeps currencies apart and lists the primary first', () => {
  const assets = [
    { currency: 'USD', balance: 10.1 },
    { currency: 'COP', balance: 20000 },
    { currency: 'COP', balance: 0.2 },
  ];
  const debts = [
    { currency: 'COP', amount: 5000.1 },
    { currency: 'EUR', amount: 3 },
  ];
  assert.deepEqual(netWorth(assets, debts, 'COP'), [
    { currency: 'COP', assets: 20000.2, liabilities: 5000.1, net: 15000.1 },
    { currency: 'EUR', assets: 0, liabilities: 3, net: -3 },
    { currency: 'USD', assets: 10.1, liabilities: 0, net: 10.1 },
  ]);
  assert.deepEqual(netWorth([], [], 'COP'), [{ currency: 'COP', assets: 0, liabilities: 0, net: 0 }]);
});

test('the net of a month runs in cents', () => {
  assert.deepEqual(monthTotals(0.3, 0.1), { income: 0.3, expense: 0.1, net: 0.2 });
});

const expense = (currency: string, amount: number) => ({ type: 'expense' as const, currency, amount });

test('a month whose movements and spending agree has no installments', () => {
  const movements = [expense('EUR', 0.3), { type: 'income' as const, currency: 'EUR', amount: 2400 }];
  assert.equal(countsInstallments(movements, [{ currency: 'EUR', total: 0.1 + 0.2 }]), false);
  assert.equal(countsInstallments([], []), false);
});

test('a purchase in installments weighs less than its movement in the month it was made', () => {
  assert.equal(countsInstallments([expense('EUR', 600)], [{ currency: 'EUR', total: 100 }]), true);
});

test('a later month pays a share with no movement of its own', () => {
  assert.equal(countsInstallments([], [{ currency: 'EUR', total: 100 }]), true);
});

test('installments in any currency count, each compared with its own', () => {
  const movements = [expense('EUR', 50), expense('COP', 600000)];
  const spent = (cop: number) => [
    { currency: 'EUR', total: 50 },
    { currency: 'COP', total: cop },
  ];
  assert.equal(countsInstallments(movements, spent(100000)), true);
  assert.equal(countsInstallments(movements, spent(600000)), false);
});
