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
    body: 'Abre la app para confirmar la cantidad.',
  });
  assert.deepEqual(pushCopy('recurring_transfer_due', 'en'), {
    title: 'A recurring transfer is due soon',
    body: 'Open the app to confirm the amount.',
  });
});

test('budget alerts name the budget and its category, tell 80% from over, and open the category (#187)', () => {
  const place = { categoryId: 'cat-1', currency: 'EUR' };
  const url = '/spending?category=cat-1&currency=EUR';
  assert.deepEqual(pushCopy({ budget: 'close', category: 'Comida', ...place }, 'es'), {
    title: 'Presupuesto de Comida al 80 %',
    body: 'Ya usaste el 80 % del presupuesto de este mes.',
    url,
  });
  assert.deepEqual(pushCopy({ budget: 'over', category: 'Comida', ...place }, 'es'), {
    title: 'Presupuesto de Comida superado',
    body: 'Ya gastaste todo el presupuesto de este mes.',
    url,
  });
  assert.deepEqual(pushCopy({ budget: 'close', category: 'Food', ...place }, 'en'), {
    title: 'Food budget at 80%',
    body: "You have used 80% of this month's budget.",
    url,
  });
  assert.equal(pushCopy({ budget: 'over', category: 'Food', ...place }, 'en').title, 'Food budget used up');
});

test('the monthly summary names the month, the total, the change and the highlight, and opens the spending page (#60, #142)', () => {
  const summary = {
    month: '2026-11',
    currency: 'EUR',
    totalCents: 123_456,
    changePercent: -8,
    highlight: { kind: 'riser' as const, category: 'Restaurantes' },
  };
  const es = pushCopy({ summary }, 'es');
  assert.equal(es.title, 'Noviembre: gastaste 1234,56\u00a0€');
  assert.equal(es.body, '−8\u00a0% frente a octubre. Lo que más subió: Restaurantes');
  assert.equal(es.url, '/spending');

  const en = pushCopy(
    { summary: { ...summary, currency: 'USD', changePercent: 12, highlight: { kind: 'top', category: 'Rent' } } },
    'en',
  );
  assert.equal(en.title, 'November: you spent $1,234.56');
  assert.equal(en.body, '+12% vs October. Biggest spend: Rent');
});

test('a monthly summary with no month before to compare says only its highlight (#60)', () => {
  const copy = pushCopy(
    {
      summary: {
        month: '2027-01',
        currency: 'COP',
        totalCents: 5_000_000,
        changePercent: null,
        highlight: { kind: 'top', category: 'Mercado' },
      },
    },
    'es',
  );
  assert.match(copy.title, /^Enero: gastaste /);
  assert.equal(copy.body, 'Lo que más gastaste: Mercado');
});

test('a card payment names the card, its date and what is left, and opens the card (#177)', () => {
  const cardPayment = { cardId: 'card-1', name: 'Visa', dueOn: '2027-01-05', amountCents: 41_230, currency: 'EUR' };
  assert.deepEqual(pushCopy({ cardPayment }, 'es'), {
    title: 'Pago de Visa: 5 de enero',
    body: 'Falta por pagar 412,30\u00a0€.',
    url: '/accounts/card/card-1',
  });
  assert.deepEqual(pushCopy({ cardPayment }, 'en'), {
    title: 'Visa payment: January 5',
    body: '€412.30 left to pay.',
    url: '/accounts/card/card-1',
  });
});

test('a card payment without its statement says the date and what is missing, never an amount (#177)', () => {
  const cardPayment = { cardId: 'card-1', name: 'Visa', dueOn: '2027-01-05', amountCents: null, currency: 'EUR' };
  const es = pushCopy({ cardPayment }, 'es');
  assert.equal(es.title, 'Pago de Visa: 5 de enero');
  assert.match(es.body, /Falta anotar el extracto/);
  assert.match(pushCopy({ cardPayment }, 'en').body, /statement is not recorded/);
});
