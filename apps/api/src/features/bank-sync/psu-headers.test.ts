import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coversPsuHeaders, psuHeadersFromRequest } from './psu-headers.ts';

// S2: the headers that tell the bank a person is in front of the app, built from the request itself.

test('a browser request becomes every PSU header the bank can check (S2)', () => {
  const headers = new Headers({
    'cf-connecting-ip': '203.0.113.7',
    'user-agent': 'Mozilla/5.0 (Macintosh)',
    referer: 'https://app.test/accounts',
    accept: 'application/json',
    'accept-charset': 'utf-8',
    'accept-encoding': 'gzip',
    'accept-language': 'es-ES,es;q=0.9',
  });

  assert.deepEqual(psuHeadersFromRequest(headers), {
    'Psu-Ip-Address': '203.0.113.7',
    'Psu-User-Agent': 'Mozilla/5.0 (Macintosh)',
    'Psu-Referer': 'https://app.test/accounts',
    'Psu-Accept': 'application/json',
    'Psu-Accept-Charset': 'utf-8',
    'Psu-Accept-Encoding': 'gzip',
    'Psu-Accept-language': 'es-ES,es;q=0.9',
  });
});

test('a request that lacks a header sends none of it, never an empty value (S2)', () => {
  assert.deepEqual(psuHeadersFromRequest(new Headers()), {});
  assert.deepEqual(psuHeadersFromRequest(new Headers({ 'cf-connecting-ip': '203.0.113.7', accept: '   ' })), {
    'Psu-Ip-Address': '203.0.113.7',
  });
});

test('a declared requirement is covered only when the header is really there (S2)', () => {
  const built = psuHeadersFromRequest(new Headers({ 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Mozilla/5.0' }));

  assert.equal(coversPsuHeaders([], built), true, 'a bank that declares nothing asks for nothing');
  assert.equal(coversPsuHeaders(['Psu-Ip-Address', 'Psu-User-Agent'], built), true);
  // HTTP names are case-insensitive, so a bank that spells them differently still matches.
  assert.equal(coversPsuHeaders(['psu-ip-address'], built), true);
  assert.equal(coversPsuHeaders(['Psu-Ip-Address', 'Psu-Geo-Location'], built), false);
});
