import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pushCopy, type PushKind } from './push-copy.ts'

test('income and expense notifications name the movement', () => {
  const income = pushCopy('income', 'es')
  const expense = pushCopy('expense', 'es')
  assert.match(income.title, /ingreso/)
  assert.match(expense.title, /gasto/)
  assert.equal(income.body, expense.body)
  assert.notEqual(pushCopy('income', 'en').title, pushCopy('expense', 'en').title)
})

test('every write kind has its own localized title and the shared body', () => {
  const kinds: PushKind[] = ['income', 'expense', 'transfer', 'transfer_received', 'balance_adjustment', 'import']
  for (const locale of ['en', 'es'] as const) {
    const copies = kinds.map((kind) => pushCopy(kind, locale))
    assert.equal(new Set(copies.map((copy) => copy.title)).size, kinds.length, `${locale} titles differ`)
    assert.equal(new Set(copies.map((copy) => copy.body)).size, 1, `${locale} shares one body`)
  }
  assert.match(pushCopy('transfer', 'es').title, /transferencia/)
  assert.match(pushCopy('transfer_received', 'en').title, /received/i)
  assert.match(pushCopy('balance_adjustment', 'en').title, /balance/i)
  assert.match(pushCopy('import', 'en').title, /import/i)
  assert.match(pushCopy('import', 'es').title, /importa/i)
})

test('the bank consent reminder says the consent is about to expire and what to do, in both languages (S9)', () => {
  const en = pushCopy('bank_consent_expiring', 'en')
  const es = pushCopy('bank_consent_expiring', 'es')
  assert.match(en.title, /consent/i)
  assert.match(en.title, /expir/i)
  assert.match(en.body, /reconnect/i)
  assert.match(es.title, /consentimiento/i)
  assert.match(es.title, /caduc/i)
  assert.match(es.body, /reconecta/i)
  // It announces no movement, so it does not reuse the body that says balances changed.
  assert.notEqual(en.body, pushCopy('expense', 'en').body)
})
