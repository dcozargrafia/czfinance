import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedSyncRow } from '../../test/bank-sync-provider.ts';
import { convertedChargeSetup } from '../../test/converted-charge.ts';

const { createRecurringExpense } = await import('../recurring-expenses/create-recurring-expense.ts');
const { confirmRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');

// #271: a bank text longer than a title is kept whole, and nothing that recognises a movement reads it.

const LONG = `TRANSFERENCIA A FAVOR DE LA COMUNIDAD DE VECINOS ${'DERRAMA DEL TEJADO '.repeat(6)}ULTIMA PALABRA`;
const CUT = LONG.slice(0, 120);

type Row = {
  id: string;
  title: string;
  statementFullText: string | null;
  description: string | null;
  duplicate: boolean;
  suggestedTitle: string | null;
  suggestedCategoryId: string | null;
  bills: { key: string }[];
};
type Setup = Awaited<ReturnType<typeof convertedChargeSetup>>;

const setup = (t: Parameters<typeof convertedChargeSetup>[0], name: string | null = 'Finca Ruzafa') =>
  convertedChargeSetup(t, { remittance_information: [LONG], creditor: name ? { name } : null });
const waiting = async (s: Setup) => ((await s.inbox()).groups as unknown as { rows: Row[] }[]).flatMap((g) => g.rows);
const texts = (s: Setup) =>
  s.sqlite
    .prepare(`select title, statement_title as compared, statement_full_text as whole, description from "transaction"`)
    .all()
    .map((row) => ({ ...row }));

test('the inbox and the movement booked from it have the whole text, and the name of the other party', async (t) => {
  const s = await setup(t);
  const [row] = await waiting(s);
  assert.deepEqual([row!.title, row!.statementFullText, row!.description], [CUT, LONG, 'Finca Ruzafa']);

  await s.accept('ref-1');
  assert.deepEqual(texts(s), [{ title: CUT, compared: CUT, whole: LONG, description: 'Finca Ruzafa' }]);
  const [listed] = (await s.send('/transactions')).body as Row[];
  assert.equal(listed!.statementFullText, LONG);

  const exported = (await s.send('/user-data/export')).body;
  const tables = JSON.stringify(exported);
  assert.equal(tables.split(LONG).length - 1, 2, 'the export has it in the movement and in the inbox row');
});

test('a charge that joins an expense already recorded leaves it the whole text', async (t) => {
  const s = await setup(t);
  s.sqlite.exec(`insert into category (id, user_id, name, kind, created_at)
    values ('home', '${s.userId}', 'Home', 'expense', 1)`);
  const bill = await createRecurringExpense(s.db, s.userId, {
    name: 'Comunidad',
    amount: 45.5,
    source: { type: 'product', id: 'account' },
    categoryId: 'home',
    frequency: 'monthly',
    startsOn: '2026-11-20',
  });
  await confirmRecurringExpense(s.db, s.userId, { id: bill.id, occurredAt: '2026-11-20T12:00:00.000Z' });

  const [row] = await waiting(s);
  await s.send('/bank-sync/inbox/accept', 'POST', { rowIds: [row!.id], bills: { [row!.id]: row!.bills[0]!.key } });

  assert.deepEqual(texts(s), [{ title: 'Comunidad', compared: CUT, whole: LONG, description: 'Finca Ruzafa' }]);
});

test('Undo gives a converted movement its whole text back', async (t) => {
  const s = await setup(t);
  await s.accept('ref-1');
  const before = texts(s);
  const id = await s.convert();
  assert.equal(texts(s).length, 0);
  assert.equal((await s.undo(id)).status, 200);
  assert.deepEqual(texts(s), before);
});

for (const whole of [true, false])
  test(`a movement without the bank's id is a duplicate of its charge, stored ${whole ? 'whole' : 'cut, as before'}`, async (t) => {
    const s = await setup(t, null);
    await s.accept('ref-1');
    s.sqlite.exec(`update "transaction" set external_id = null; delete from bank_sync_row;`);
    if (!whole) s.sqlite.exec(`update "transaction" set statement_full_text = null`);

    await s.sync();

    const [row] = await waiting(s);
    assert.deepEqual([row!.statementFullText, row!.duplicate], [LONG, true]);
  });

for (const name of ['Finca Ruzafa', null])
  test(`the title and the category given to a long text are proposed again, ${name ? 'by name' : 'by text'}`, async (t) => {
    const s = await setup(t, name);
    s.sqlite.exec(`insert into category (id, user_id, name, kind, created_at)
      values ('home', '${s.userId}', 'Home', 'expense', 1)`);
    const first = s.row()!.id as string;
    await s.send('/bank-sync/inbox/accept', 'POST', {
      rowIds: [first],
      titles: { [first]: 'Comunidad' },
      categoryIds: { [first]: 'home' },
    });

    // One stored before the whole text was: only the cut one says what it is.
    const old = { linkId: 'uid-account', externalId: 'old', bookedOn: '2026-10-20', title: CUT, description: name };
    seedSyncRow(s.sqlite, s.userId, old);

    const [row] = await waiting(s);
    assert.deepEqual([row!.suggestedTitle, row!.suggestedCategoryId], ['Comunidad', 'home']);
  });
