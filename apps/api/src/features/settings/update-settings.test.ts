import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { requireSettings } = await import('./get-settings.ts');
const { updateSettings, updateSettingsInput } = await import('./update-settings.ts');

const setup = (t: TestContext) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite, 1250);
  sqlite.prepare("INSERT INTO user_currency (user_id, code) VALUES (?, 'COP'), (?, 'EUR')").run(USER_ID, USER_ID);
  return { sqlite, db: createDb(d1) };
};

const scalars = { locale: 'es', timezone: 'UTC', spendingTarget: 45.67, reminderLeadDays: 5 } as const;

test('settings accept 20 currencies and reject 21', () => {
  const codes = [
    'COP',
    ...Intl.supportedValuesOf('currency')
      .filter((code) => code !== 'COP')
      .slice(0, 20),
  ];
  assert.equal(updateSettingsInput.safeParse({ currencies: codes.slice(0, 20) }).success, true);
  assert.equal(updateSettingsInput.safeParse({ currencies: codes }).success, false);
});

test('omitting the primary currency leaves every setting unchanged', async (t) => {
  const { db } = setup(t);
  const before = await requireSettings(db, USER_ID);

  await assert.rejects(updateSettings(db, USER_ID, { ...scalars, currencies: ['USD'] }), {
    code: 'primary_currency_required',
  });
  assert.deepEqual(await requireSettings(db, USER_ID), before);
});

test('a currency insert failure rolls back scalar changes and currency deletions', async (t) => {
  const { sqlite, db } = setup(t);
  const before = await requireSettings(db, USER_ID);
  sqlite.exec(`
    CREATE TRIGGER reject_usd BEFORE INSERT ON user_currency WHEN new.code = 'USD'
    BEGIN SELECT RAISE(ABORT, 'currency write failed'); END
  `);

  await assert.rejects(updateSettings(db, USER_ID, { ...scalars, currencies: ['COP', 'USD'] }));
  assert.deepEqual(await requireSettings(db, USER_ID), before);
});

test('scalar and currency changes persist together, and nullable fields can be cleared on their own', async (t) => {
  const { db } = setup(t);
  const result = await updateSettings(db, USER_ID, { ...scalars, currencies: ['COP', 'USD'] });

  assert.equal(result.locale, 'es');
  assert.equal(result.timezone, 'UTC');
  assert.equal(result.spendingTargetCents, 4567);
  assert.equal(result.reminderLeadDays, 5);
  assert.deepEqual([...result.currencies].sort(), ['COP', 'USD']);

  const cleared = await updateSettings(db, USER_ID, { spendingTarget: null, reminderLeadDays: null });
  assert.equal(cleared.spendingTargetCents, null);
  assert.equal(cleared.reminderLeadDays, null);
});
