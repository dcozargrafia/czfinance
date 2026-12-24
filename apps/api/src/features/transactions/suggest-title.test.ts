import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { suggestTitles } = await import('./suggest-title.ts');

type Renamed = Parameters<typeof suggestTitles>[0][number];

const STATEMENT = 'PAGO MOVIL EN MERCADONA 802518';

/** A movement the user renamed to "Mercadona", unless the test says otherwise. */
const renamed = (overrides: Partial<Renamed> = {}): Renamed => ({
  type: 'expense',
  title: 'Mercadona',
  statementTitle: STATEMENT,
  description: null,
  bookedOn: '2026-11-01',
  ...overrides,
});

const pending = (title: string | null, description: string | null = null) => ({
  type: 'expense' as const,
  title,
  description,
});

test('the title given most often wins, the most recent on a tie', () => {
  const suggest = suggestTitles([
    renamed({ title: 'Merca', bookedOn: '2026-11-10' }),
    renamed({ title: 'Mercadona' }),
    renamed({ title: 'Mercadona', bookedOn: '2026-11-02' }),
  ]);
  assert.equal(suggest(pending('PAGO MOVIL EN MERCADONA 114477')), 'Mercadona');

  const tie = suggestTitles([renamed({ title: 'Merca', bookedOn: '2026-11-10' }), renamed()]);
  assert.equal(tie(pending(STATEMENT)), 'Merca');
});

test('a movement left with its statement text teaches nothing', () => {
  assert.equal(suggestTitles([renamed({ title: STATEMENT })])(pending(STATEMENT)), undefined);
});

test('the counterparty name keys the rename when the bank sent one, as categories and contacts learn', () => {
  const suggest = suggestTitles([renamed({ statementTitle: '', description: 'Mercadona S.A.' })]);
  assert.equal(suggest(pending('COMPRA 1234', 'MERCADONA s.a.')), 'Mercadona');
  assert.equal(suggest(pending(null, 'Ikea')), undefined);
});

test('a rename of an expense never names an income', () => {
  assert.equal(suggestTitles([renamed()])({ ...pending(STATEMENT), type: 'income' }), undefined);
});
