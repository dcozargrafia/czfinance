import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countriesByLabel, currenciesByLabel, currencyLabel } from './currencies.ts';
import { formatCompact, formatMoney, formatNumber } from './money.ts';

test('money keeps COP cents and strips decimals only for whole amounts', () => {
  assert.equal(formatMoney(1250.5, 'COP', 'en'), 'COP\u00a01,250.50');
  assert.equal(formatMoney(1250, 'COP', 'en'), 'COP\u00a01,250');
  assert.equal(formatMoney(1250.5, 'COP', 'es'), '1250,50\u00a0COP');
  assert.equal(formatMoney(1250.5, 'USD', 'en'), '$1,250.50');
  assert.equal(formatNumber(1250.5, 'en'), '1,250.50');
  assert.equal(formatNumber(1250, 'en'), '1,250');
});

test('number formatters reuse instances only for matching options', (t) => {
  const constructor = t.mock.method(Intl, 'NumberFormat');
  formatMoney(1, 'CAD', 'en');
  formatMoney(2, 'CAD', 'en');
  formatMoney(2, 'CAD', 'es');
  formatMoney(2, 'EUR', 'en');
  formatNumber(1, 'es');
  formatNumber(2, 'es');
  formatCompact(1240, 'en', 3);
  formatCompact(1240, 'en', 4);
  formatCompact(1241, 'en', 3);
  assert.equal(constructor.mock.callCount(), 6);
});

test('option lists are cached per locale and kind without changing labels or sort order', (t) => {
  const constructor = t.mock.method(Intl, 'DisplayNames');
  const label = currencyLabel('USD', 'es');
  const currencies = currenciesByLabel('es');
  assert.strictEqual(currenciesByLabel('es'), currencies);
  assert.equal(currencies.find(({ code }) => code === 'USD')?.label, label);
  assert.notEqual(currencyLabel('USD', 'en'), label);
  assert.deepEqual(
    currencies.map(({ label }) => label),
    currencies.map(({ label }) => label).toSorted((a, b) => a.localeCompare(b, 'es')),
  );
  const countries = countriesByLabel('es');
  assert.strictEqual(countriesByLabel('es'), countries);
  assert.equal(countries.find(({ code }) => code === 'CO')?.label, 'Colombia');
  assert.equal(constructor.mock.callCount(), 3);
});
