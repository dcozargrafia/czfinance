import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const SRC_ROOT = path.resolve(import.meta.dirname, '..');
const FEATURES_ROOT = path.join(SRC_ROOT, 'features');
const SHARED_ROOT = path.join(SRC_ROOT, 'shared');

/** Feature dependency order documented in docs/architecture.md (earlier -> later). */
const FEATURE_ORDER = [
  'admin',
  'categories',
  'settings',
  'accounts',
  'onboarding',
  'documents',
  'expected-incomes',
  'transactions',
  'recurring-expenses',
  'recurring-transfers',
  'balances',
  'balance-adjustments',
  'transfers',
  'calendar',
  'card-statements',
  'spending',
  'due-reminders',
  'budgets',
  'bank-sync',
  'closing',
  'demo',
  'user-data',
  'scheduled',
  'mcp',
] as const;

/** Cross-cutting foundations that any feature may import. */
const FOUNDATIONS = new Set(['auth', 'email', 'push']);

/**
 * Documented backward data-reference exceptions (see docs/architecture.md).
 * Adding a new backward edge fails this test unless explicitly documented and allowlisted.
 */
const ALLOWED_BACKWARD_EDGES = new Set([
  'accounts/open-guard.ts -> transactions/transaction.schema',
  'accounts/open-guard.ts -> transfers/transfer.schema',
  'accounts/update-product.ts -> balance-adjustments/balance-adjustment.schema',
  'accounts/update-product.ts -> transactions/transaction.schema',
  'accounts/update-product.ts -> transfers/transfer.schema',
  'balances/get-balances.ts -> balance-adjustments/balance-adjustment.schema',
  'balances/get-balances.ts -> transfers/transfer.schema',
  'calendar/get-calendar.ts -> card-statements/card-payments',
  'calendar/get-calendar.ts -> card-statements/list-card-cycles',
  'categories/delete-category.ts -> budgets/budget.schema',
  'categories/delete-category.ts -> recurring-expenses/recurring-expense.schema',
  'categories/delete-category.ts -> transactions/transaction.schema',
  'categories/merge-categories.ts -> budgets/budget.schema',
  'categories/merge-categories.ts -> recurring-expenses/recurring-expense.schema',
  'categories/merge-categories.ts -> transactions/transaction.schema',
  'categories/merge-categories.ts -> transfers/transfer.schema',
  'expected-incomes/answer-expected-income.ts -> transactions/counted-movement',
  'expected-incomes/answer-expected-income.ts -> transactions/transaction.schema',
  'expected-incomes/income-match.ts -> recurring-expenses/similar-amount',
  'expected-incomes/income-match.ts -> transactions/named-in',
  'expected-incomes/settle-expected-income.ts -> transactions/transaction.schema',
  'recurring-transfers/confirm-recurring-transfer.ts -> transfers/create-transfer',
  'recurring-transfers/confirm-recurring-transfer.ts -> transfers/transfer.schema',
  'recurring-transfers/convert-recurring-expense.ts -> transfers/convert-to-transfer',
  'recurring-transfers/recognize-recurring-transfer.ts -> transfers/transfer.schema',
  'transfers/list-transfers.ts -> bank-sync/bank-sync-row.schema',
  'transfers/bank-charges.ts -> bank-sync/bank-account-link.schema',
  'transfers/bank-charges.ts -> bank-sync/bank-sync-row.schema',
  'transfers/delete-transfer.ts -> bank-sync/bank-sync-row.schema',
  'transfers/undo-transfer-conversion.ts -> bank-sync/bank-sync-row.schema',
  'recurring-transfers/reopen-due-date.ts -> transfers/transfer.schema',
  'recurring-transfers/update-recurring-transfer.ts -> transfers/transfer.schema',
  'transactions/held-charges.ts -> transfers/transfer.schema',
  'transactions/delete-transaction.ts -> bank-sync/bank-sync-row.schema',
  'transactions/delete-transaction.ts -> recurring-expenses/next-due-date',
  'transactions/delete-transaction.ts -> recurring-expenses/recurring-expense.schema',
  'transactions/delete-transaction.ts -> recurring-expenses/same-schedule',
  'transactions/list-transactions.ts -> bank-sync/bank-account-link.schema',
  'transactions/list-transactions.ts -> bank-sync/bank-sync-row.schema',
  'transactions/list-transactions.ts -> recurring-expenses/next-due-date',
  'transactions/list-transactions.ts -> recurring-expenses/recurring-expense.schema',
  'transactions/import-transactions.ts -> recurring-expenses/bill-match',
  'transactions/import-transactions.ts -> recurring-expenses/bill-payments',
  'transactions/import-transactions.ts -> transfers/bank-lines',
  'transactions/import-transactions.ts -> transfers/card-payment',
  'transactions/import-transactions.ts -> transfers/transfer-legs',
  'transactions/import-transactions.ts -> transfers/transfer-match',
  'transactions/recorded-movements.ts -> recurring-expenses/bill-payments',
  'transactions/transaction.schema.ts -> recurring-expenses/recurring-expense.schema',
  'transactions/transaction.schema.ts -> recurring-transfers/recurring-transfer.schema',
  'transactions/transaction.schema.ts -> transfers/transfer.schema',
]);

const IMPORT_RE = /\bfrom\s+['"]([^'"]+)['"]/g;

function stripTsExt(spec: string) {
  return spec.replace(/\.ts$/, '');
}

test('shared/ never imports from features/', () => {
  const violations: string[] = [];
  for (const file of fs.readdirSync(SHARED_ROOT)) {
    // constants.ts is the package's pure subpath barrel (@dqfinance/api/constants) re-exporting pure domain constants.
    if (!file.endsWith('.ts') || file.endsWith('.test.ts') || file === 'constants.ts') continue;
    const src = fs.readFileSync(path.join(SHARED_ROOT, file), 'utf8');
    for (const match of src.matchAll(IMPORT_RE)) {
      if (match[1]!.includes('/features/')) {
        violations.push(`shared/${file} -> ${match[1]}`);
      }
    }
  }
  assert.deepEqual(violations, [], `shared/ must not import from features/:\n${violations.join('\n')}`);
});

test('API features respect dependency order, never import features/mcp/, and document all backward edges', () => {
  const orderIndex = new Map<string, number>(FEATURE_ORDER.map((f, i) => [f, i]));
  const violations: string[] = [];
  const unknownFeatures: string[] = [];

  for (const feat of fs.readdirSync(FEATURES_ROOT)) {
    const dir = path.join(FEATURES_ROOT, feat);
    if (!fs.statSync(dir).isDirectory()) continue;
    if (!FOUNDATIONS.has(feat) && !orderIndex.has(feat)) {
      unknownFeatures.push(feat);
      continue;
    }

    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const match of src.matchAll(IMPORT_RE)) {
        const spec = match[1]!;
        if (!spec.startsWith('../')) continue;
        const parts = spec.slice(3).split('/');
        const target = parts[0]!;
        if (target === '..' || target === feat || !fs.existsSync(path.join(FEATURES_ROOT, target))) continue;

        // mcp/ is strictly a leaf adapter: no other feature may import from it.
        if (target === 'mcp') {
          violations.push(`${feat}/${file} -> ${target}/${stripTsExt(parts.slice(1).join('/'))} (mcp is leaf-only)`);
          continue;
        }

        if (FOUNDATIONS.has(target) || FOUNDATIONS.has(feat)) continue;

        const fromIdx = orderIndex.get(feat)!;
        const toIdx = orderIndex.get(target)!;
        if (toIdx > fromIdx) {
          const edge = `${feat}/${file} -> ${target}/${stripTsExt(parts.slice(1).join('/'))}`;
          if (!ALLOWED_BACKWARD_EDGES.has(edge)) {
            violations.push(edge);
          }
        }
      }
    }
  }

  assert.deepEqual(unknownFeatures, [], `Unregistered feature folders: ${unknownFeatures.join(', ')}`);
  assert.deepEqual(violations, [], `Illegal cross-feature imports found:\n${violations.join('\n')}`);
});
