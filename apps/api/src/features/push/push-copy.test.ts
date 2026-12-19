import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pushCopy, type PushKind } from './push-copy.ts';

test('income and expense notifications name the movement', () => {
  const income = pushCopy('income', 'es');
  const expense = pushCopy('expense', 'es');
  assert.match(income.title, /ingreso/);
  assert.match(expense.title, /gasto/);
  assert.equal(income.body, expense.body);
  assert.notEqual(pushCopy('income', 'en').title, pushCopy('expense', 'en').title);
});

test('every write kind has its own localized title and the shared body', () => {
  const kinds: PushKind[] = ['income', 'expense', 'transfer', 'transfer_received', 'balance_adjustment', 'import'];
  for (const locale of ['en', 'es'] as const) {
    const copies = kinds.map((kind) => pushCopy(kind, locale));
    assert.equal(new Set(copies.map((copy) => copy.title)).size, kinds.length, `${locale} titles differ`);
    assert.equal(new Set(copies.map((copy) => copy.body)).size, 1, `${locale} shares one body`);
  }
  assert.match(pushCopy('transfer', 'es').title, /transferencia/);
  assert.match(pushCopy('transfer_received', 'en').title, /received/i);
  assert.match(pushCopy('balance_adjustment', 'en').title, /balance/i);
  assert.match(pushCopy('import', 'en').title, /import/i);
  assert.match(pushCopy('import', 'es').title, /importa/i);
});

test('the bank consent reminder says the consent is about to expire and what to do, in both languages (S9)', () => {
  const en = pushCopy('bank_consent_expiring', 'en');
  const es = pushCopy('bank_consent_expiring', 'es');
  assert.match(en.title, /consent/i);
  assert.match(en.title, /expir/i);
  assert.match(en.body, /reconnect/i);
  assert.match(es.title, /consentimiento/i);
  assert.match(es.title, /caduc/i);
  assert.match(es.body, /reconecta/i);
  // It announces no movement, so it does not reuse the body that says balances changed.
  assert.notEqual(en.body, pushCopy('expense', 'en').body);
});

test('the due bill and recurring transfer notifications each say what is due and what to do (S8)', () => {
  assert.deepEqual(pushCopy('bill_due', 'es'), {
    title: 'Un gasto recurrente vence pronto',
    body: 'Abre la app para confirmarlo antes de que venza.',
  });
  assert.deepEqual(pushCopy('bill_due', 'en'), {
    title: 'A recurring expense is due soon',
    body: "Open the app to confirm it before it's due.",
  });
  assert.deepEqual(pushCopy('recurring_transfer_due', 'es'), {
    title: 'Una transferencia recurrente vence pronto',
    body: 'Abre la app para confirmar el monto.',
  });
  assert.deepEqual(pushCopy('recurring_transfer_due', 'en'), {
    title: 'A recurring transfer is due soon',
    body: 'Open the app to confirm the amount.',
  });
});

test('budget alerts name the budget and its category, and tell 80% from over', () => {
  assert.deepEqual(pushCopy({ budget: 'close', category: 'Comida' }, 'es'), {
    title: 'Presupuesto de Comida al 80 %',
    body: 'Ya usaste el 80 % de lo previsto este mes.',
  });
  assert.deepEqual(pushCopy({ budget: 'over', category: 'Comida' }, 'es'), {
    title: 'Presupuesto de Comida superado',
    body: 'Ya gastaste todo lo previsto este mes.',
  });
  assert.deepEqual(pushCopy({ budget: 'close', category: 'Food' }, 'en'), {
    title: 'Food budget at 80%',
    body: "You have used 80% of this month's budget.",
  });
  assert.equal(pushCopy({ budget: 'over', category: 'Food' }, 'en').title, 'Food budget used up');
});
