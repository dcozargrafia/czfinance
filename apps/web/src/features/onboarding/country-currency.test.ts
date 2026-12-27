import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countriesByLabel, currenciesByLabel } from '../../shared/currencies.ts';
import { currencyOfCountry } from './country-currency.ts';

test('a country proposes its own currency', () => {
  const expected = {
    ES: 'EUR',
    CO: 'COP',
    US: 'USD',
    EC: 'USD',
    HR: 'EUR',
    BG: 'EUR',
    CW: 'XCG',
    PA: 'PAB',
    LS: 'LSL',
  };
  for (const [country, currency] of Object.entries(expected)) assert.equal(currencyOfCountry(country), currency);
});

test('no country, an unknown one, or one without a clear currency proposes nothing', () => {
  for (const country of ['', 'ZZ', 'AQ', 'PS']) assert.equal(currencyOfCountry(country), null);
});

test('every other country in the picker proposes a currency the currency picker offers', () => {
  const offered = new Set(currenciesByLabel('en').map(({ code }) => code));
  const without = countriesByLabel('en')
    .map(({ code }) => code)
    .filter((country) => !offered.has(currencyOfCountry(country) ?? ''));
  assert.deepEqual(without.sort(), ['AQ', 'PS']);
});

test('a currency this browser does not know is not proposed', (t) => {
  t.mock.method(Intl, 'supportedValuesOf', () => ['EUR']);
  assert.equal(currencyOfCountry('CW'), null);
  assert.equal(currencyOfCountry('ES'), 'EUR');
});
