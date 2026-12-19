import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { encodeCsv } = await import('./csv-encode.ts');

test('a CSV starts with a UTF-8 BOM and uses CRLF line endings with RFC 4180 quoting', () => {
  const csv = encodeCsv(
    ['name', 'description'],
    [
      ['plain', 'comma, inside'],
      ['quote', 'say "hello"'],
      ['line', 'first\nsecond'],
      ['crlf', 'first\r\nsecond'],
    ],
  );

  assert.equal(
    csv,
    '\uFEFFname,description\r\n' +
      'plain,"comma, inside"\r\n' +
      'quote,"say ""hello"""\r\n' +
      'line,"first\nsecond"\r\n' +
      'crlf,"first\r\nsecond"\r\n',
  );
});

test('cells that could be formulas are prefixed with an apostrophe, except numeric cells', () => {
  const csv = encodeCsv(
    ['text', 'amount'],
    [
      ['=SUM(A1)', '-12.5'],
      ['+cmd', '3.5'],
      ['-dash', '0'],
      ['@handle', '10'],
      ['\ttab', '10'],
      ['\rcr', '10'],
      ['safe', '10'],
    ],
    [1],
  );

  const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
  assert.equal(lines[0], 'text,amount');
  assert.equal(lines[1], "'=SUM(A1),-12.5");
  assert.equal(lines[2], "'+cmd,3.5");
  assert.equal(lines[3], "'-dash,0");
  assert.equal(lines[4], "'@handle,10");
  assert.equal(lines[5], "'\ttab,10");
  assert.equal(lines[6], '"\'\rcr",10');
  assert.equal(lines[7], 'safe,10');
});

test('a formula prefix is applied before quoting, so quoting still keeps the cell intact', () => {
  const csv = encodeCsv(['text'], [['=HYPERLINK("https://example.test")']]);
  assert.equal(csv, '\uFEFFtext\r\n"\'=HYPERLINK(""https://example.test"")"\r\n');
});
