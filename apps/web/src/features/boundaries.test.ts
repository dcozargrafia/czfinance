import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const featuresRoot = dirname(fileURLToPath(import.meta.url));

// Same order as docs/architecture.md#dependency-order; keep both in sync.
const ORDER = [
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
  'webhooks',
  'budgets',
  'bank-sync',
  'closing',
  'demo',
  'landing',
  'legal',
  'scheduled',
];

// A foundation is outside the order: any feature may import it.
const FOUNDATIONS = new Set(['auth']);

// Documented edges the order cannot express: the overview's Gastos block reads the month's
// spending and its share text; spending never reads back. It takes each category's budget from
// budgets; budgets never reads the overview.
// The overview also names how many bank movements wait for review (S12); bank-sync never reads it.
// The recurring screen composes the recurring transfers (design S7); transfers never reads back.
// It also lists the card payments that wait; card-statements never reads back.
// The calendar screen presents the month forecast; spending never reads back.
// A credit card's page holds its statement (D16); card-statements never reads back.
// The accounts page lists the closed sources, and a source's page closes and reopens it; closing never reads back.
// /spending shows each category's budget and changes it (#187); budgets never reads spending.
// A source's page opens the new transfer dialog; transfers never reads back.
const ALLOWED_EDGES = [
  ['balances', 'budgets'],
  ['balances', 'spending'],
  ['balances', 'bank-sync'],
  ['balances', 'card-statements'],
  ['balances', 'transfers'],
  ['balances', 'closing'],
  ['recurring-expenses', 'recurring-transfers'],
  ['recurring-expenses', 'card-statements'],
  ['calendar', 'spending'],
  ['spending', 'budgets'],
];

const isAllowedEdge = (from: string, to: string) =>
  ALLOWED_EDGES.some(([allowedFrom, allowedTo]) => allowedFrom === from && allowedTo === to);

const positions = new Map(ORDER.map((feature, index) => [feature, index]));
const importPattern = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

/** The feature a specifier points at, or undefined when it leaves `features/`. */
function targetFeature(file: string, specifier: string): string | undefined {
  const fromAlias = specifier.startsWith('#/');
  if (!fromAlias && !specifier.startsWith('.')) return undefined;
  // `#/` is `apps/web/src/`, so its base is the parent of `features/`.
  const base = fromAlias ? resolve(featuresRoot, '..') : dirname(file);
  const path = resolve(base, fromAlias ? specifier.slice(2) : specifier);
  if (!path.startsWith(featuresRoot + sep)) return undefined;
  return relative(featuresRoot, path).split(sep)[0];
}

function isPageFile(file: string, specifier: string): boolean {
  const base = specifier.startsWith('#/') ? resolve(featuresRoot, '..') : dirname(file);
  const path = resolve(base, specifier.startsWith('#/') ? specifier.slice(2) : specifier);
  return basename(path)
    .replace(/\.tsx?$/, '')
    .endsWith('-page');
}

function collectViolations(): string[] {
  const violations: string[] = [];
  for (const file of sourceFiles(featuresRoot)) {
    const from = relative(featuresRoot, file).split(sep)[0];
    if (FOUNDATIONS.has(from) === false && positions.has(from) === false) {
      violations.push(`${relative(featuresRoot, file)}: unknown feature "${from}"`);
      continue;
    }
    const source = readFileSync(file, 'utf8');
    for (const [, specifier] of source.matchAll(importPattern)) {
      const to = targetFeature(file, specifier);
      if (!to || to === from) continue;
      const edge = `${relative(featuresRoot, file)}: ${from} → ${to} (${specifier})`;
      if (FOUNDATIONS.has(from)) {
        violations.push(`${edge}: a foundation imports a feature`);
        continue;
      }
      if (FOUNDATIONS.has(to)) continue;
      if (isPageFile(file, specifier)) {
        violations.push(`${edge}: imports another feature's page file`);
        continue;
      }
      if (!positions.has(to)) {
        violations.push(`${edge}: unknown feature`);
        continue;
      }
      // The order alone would accept the way back of a documented edge, and that closes a cycle.
      if (isAllowedEdge(to, from)) {
        violations.push(`${edge}: closes a cycle with a documented edge`);
        continue;
      }
      if (positions.get(to)! > positions.get(from)! && !isAllowedEdge(from, to)) {
        violations.push(`${edge}: imports a later feature`);
      }
    }
  }
  return violations;
}

test('features import only from earlier features, and never another feature page file', () => {
  const violations = collectViolations();
  assert.deepEqual(violations, [], `\n${violations.join('\n')}\n`);
});
