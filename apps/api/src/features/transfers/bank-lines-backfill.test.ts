import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import '../../test/ts-imports.ts';

const { parseBankLines } = await import('./bank-lines.ts');

const migrations = fileURLToPath(new URL('../../../migrations/', import.meta.url).href);

test('the migration gives each inbox transfer the lines of its rows, and leaves the rest (#242)', () => {
  const files = readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const read = (name: string) => readFileSync(join(migrations, name), 'utf8');
  const addColumn = files.findIndex((name) => read(name).includes('ADD `bank_lines`'));
  assert.notEqual(addColumn, -1);
  const sqlite = new DatabaseSync(':memory:');
  for (const name of files.slice(0, addColumn)) sqlite.exec(read(name));
  // Only the lines matter here, so the banks and products behind the rows are left out.
  sqlite.exec(`PRAGMA foreign_keys = OFF;
    insert into transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, created_at)
    values ('pair', 'ana', 'a', 'b', 100, 'EUR', 100, 'EUR', 1, 1),
      ('by-hand', 'ana', 'a', 'b', 100, 'EUR', 100, 'EUR', 1, 1);
    insert into bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, title, status, transfer_id, created_at)
    values ('1', 'ana', 'x', 'out', 'expense', 100, '2026-11-20', 'TRASPASO', 'accepted', 'pair', 1),
      ('2', 'ana', 'y', 'in', 'income', 100, '2026-11-21', null, 'accepted', 'pair', 1),
      ('3', 'ana', 'x', 'waiting', 'expense', 100, '2026-11-20', null, 'pending', null, 1);`);

  sqlite.exec(read(files[addColumn]!));

  const rows = sqlite.prepare('select id, bank_lines as lines from transfer order by id').all() as {
    id: string;
    lines: string | null;
  }[];
  assert.equal(rows[0]!.lines, null, 'a transfer recorded by hand has no line');
  const common = { amountCents: 100, description: null, hasBankId: true, booked: true };
  assert.deepEqual(
    parseBankLines(rows[1]!.lines).sort((a, b) => a.day.localeCompare(b.day)),
    [
      { ...common, side: 'from', day: '2026-11-20', title: 'TRASPASO' },
      { ...common, side: 'to', day: '2026-11-21', title: null },
    ],
  );
});
