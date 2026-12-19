import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  BYTE_LIMIT,
  DOC_BYTE_LIMIT,
  DOC_TOKEN_LIMIT,
  TOKEN_LIMIT,
  buildReport,
  checkStagedFiles,
  isIgnored,
  limitFor,
  overLimit,
  tierFor,
  tokens,
} from './check-file-size.mjs';

test('the limit is 5,000 tokens at 4 bytes per token', () => {
  assert.equal(TOKEN_LIMIT, 5_000);
  assert.equal(BYTE_LIMIT, 20_000);
  assert.equal(tokens(20_000), 5_000);
  assert.equal(tokens(626_717), 156_679.25);
});

test('prose and reference get a higher tier of 12,000 tokens at 4 bytes per token', () => {
  assert.equal(DOC_TOKEN_LIMIT, 12_000);
  assert.equal(DOC_BYTE_LIMIT, 48_000);
  assert.equal(tokens(DOC_BYTE_LIMIT), DOC_TOKEN_LIMIT);
});

test('markdown and design/ paths are judged against the doc limit, code against the code limit', () => {
  for (const file of [
    'README.md',
    'docs/architecture.md',
    'docs/git-and-deploy.md',
    'apps/web/notes/screens.md',
    'design/tokens.md',
    'design/tokens.json',
  ]) {
    assert.equal(limitFor(file), DOC_BYTE_LIMIT, file);
  }
  for (const file of [
    'apps/api/src/features/foo/everything.ts',
    'scripts/check-file-size.mjs',
    'docs/architecture.json',
    '.githooks/pre-commit',
  ]) {
    assert.equal(limitFor(file), BYTE_LIMIT, file);
  }
});

test('a design/ folder below the root does not get the doc tier', () => {
  assert.equal(limitFor('apps/web/src/design/probe.ts'), BYTE_LIMIT);
  assert.equal(limitFor('src/design/tokens.ts'), BYTE_LIMIT);
  assert.equal(limitFor('packages/tokens/design/scale.css'), BYTE_LIMIT);
});

test('a root folder spelled Design/ still resolves to the docs tier', () => {
  assert.equal(limitFor('Design/system.md'), DOC_BYTE_LIMIT);
  assert.equal(limitFor('Design/probe.ts'), DOC_BYTE_LIMIT);
});

test('the limit a file is judged against and the reported tier name come from one descriptor', () => {
  const cases = [
    ['apps/api/src/features/foo/everything.ts', 'code', TOKEN_LIMIT, BYTE_LIMIT],
    ['docs/architecture.md', 'docs', DOC_TOKEN_LIMIT, DOC_BYTE_LIMIT],
    ['design/tokens.json', 'docs', DOC_TOKEN_LIMIT, DOC_BYTE_LIMIT],
  ];
  for (const [file, name, tokenLimit, byteLimit] of cases) {
    const tier = tierFor(file);
    assert.deepEqual(tier, { name, tokenLimit, byteLimit }, file);
    assert.equal(limitFor(file), tier.byteLimit, file);

    const report = buildReport([{ file, bytes: byteLimit + 1 }]);
    assert.ok(
      report.includes(`over the ${name} limit (${byteLimit.toLocaleString('en-US')} bytes)`),
      `report does not name the ${name} limit for ${file}`,
    );
  }
});

test('a markdown file between the two tiers passes', () => {
  const file = 'docs/architecture.md';
  assert.equal(overLimit(file, 20_001), false, file);
  assert.equal(overLimit(file, 32_000), false, file);
  assert.equal(overLimit(file, DOC_BYTE_LIMIT), false, file);
});

test('a design/ file between the two tiers passes', () => {
  const file = 'design/screens.md';
  assert.equal(overLimit(file, 20_001), false, file);
  assert.equal(overLimit(file, 32_000), false, file);
  assert.equal(overLimit('design/tokens.json', 32_000), false, 'design/tokens.json');
});

test('a nested design/ folder is judged by the code limit', () => {
  assert.equal(overLimit('apps/web/src/design/probe.ts', 20_001), true);
  assert.equal(overLimit('apps/web/src/design/probe.ts', 20_000), false);
});

test('a code file over 20,000 bytes fails and one at the limit passes', () => {
  assert.equal(overLimit('apps/api/src/features/foo/everything.ts', 20_000), false);
  assert.equal(overLimit('apps/api/src/features/foo/everything.ts', 20_001), true);
});

test('a markdown file over the doc limit fails and the report names the doc limit', () => {
  const file = 'docs/architecture.md';
  assert.equal(overLimit(file, 48_001), true, file);
  assert.equal(overLimit(file, DOC_BYTE_LIMIT), false, file);

  const report = buildReport([{ file, bytes: 52_000 }]);
  assert.match(report, /docs: 12,000 tokens = 48,000 bytes/);
  assert.match(report, /13,000 tokens, 52,000 bytes, 4,000 over the docs limit \(48,000 bytes\)/);
  assert.doesNotMatch(report, /over the code limit/);
});

test('a design/ file over the doc limit fails and the report names the doc limit', () => {
  assert.equal(overLimit('design/tokens.json', 48_001), true);
  const report = buildReport([{ file: 'design/tokens.json', bytes: 60_000 }]);
  assert.match(report, /15,000 tokens, 60,000 bytes, 12,000 over the docs limit \(48,000 bytes\)/);
});

test('checkStagedFiles applies the per-path limit to the staged blobs it reads', () => {
  const root = mkdtempSync(join(tmpdir(), 'file-size-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs/architecture.md'), 'a'.repeat(21_000));
    writeFileSync(join(root, 'probe.ts'), 'a'.repeat(21_000));
    execFileSync('git', ['add', 'docs/architecture.md', 'probe.ts'], { cwd: root });

    assert.deepEqual(checkStagedFiles(root), [{ file: 'probe.ts', bytes: 21_000 }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ignores what no agent authors: lockfiles, codegen, build output and binaries', () => {
  const ignored = [
    'pnpm-lock.yaml',
    'apps/web/package-lock.json',
    'apps/api/worker-configuration.d.ts',
    'apps/api/src/features/auth/auth.schema.ts',
    'apps/api/migrations/0000_broad_groot.sql',
    'apps/api/migrations/meta/0000_snapshot.json',
    'apps/web/src/routeTree.gen.ts',
    'packages/i18n/src/paraglide/messages/en.js',
    'packages/i18n/project.inlang/cache/plugins/x',
    'packages/i18n/messages/en.json',
    'packages/i18n/messages/es.json',
    'apps/web/public/logo.png',
    'apps/web/public/fonts/Geist.woff2',
    'internal/thing.lock',
    'skills-lock.json',
    '.agents/skills/hono/SKILL.md',
    '.agents/skills/design-taste-frontend-v2-experimental/SKILL.md',
  ];
  for (const file of ignored) assert.equal(isIgnored(file), true, file);
});

test('checks authored files, including paths that look like the ignored ones', () => {
  const checked = [
    'apps/api/src/features/transactions/create-transaction.ts',
    'apps/web/src/features/balances/compute-balances.ts',
    'apps/api/migrations.routes.ts',
    'apps/web/public/favicon.svg',
    'scripts/check-file-size.mjs',
    'README.md',
    'docs/glossary.md',
    '.githooks/pre-commit',
    'apps/web/src/skills/thing.ts',
    'packages/i18n/messages/en.json5',
    'apps/web/messages/en.json',
  ];
  for (const file of checked) assert.equal(isIgnored(file), false, file);
});

test('the failure report names the file, the numbers and how to split it', () => {
  const report = buildReport([{ file: 'apps/api/src/features/foo/everything.ts', bytes: 33_728 }]);

  assert.match(report, /ERROR: 1 staged file exceeds [^\n]*code: 5,000 tokens = 20,000 bytes[^\n]*1 token = 4 bytes/);
  assert.match(report, /apps\/api\/src\/features\/foo\/everything\.ts/);
  assert.match(report, /8,432 tokens, 33,728 bytes, 13,728 over the code limit \(20,000 bytes\)/);
  for (const instruction of [
    'Split at a concept seam',
    'One file, one job',
    'create-thing.ts, list-things.ts, thing.schema.ts, thing.routes.ts, thing.tools.ts',
    'types and zod schemas',
    'constants and literals',
    'tests and fixtures',
    'Extract the pure logic',
    'git add <paths>',
    'git commit --no-verify',
  ]) {
    assert.ok(report.includes(instruction), `report is missing: ${instruction}`);
  }
});

test('pluralises the heading for more than one file', () => {
  const report = buildReport([
    { file: 'a.ts', bytes: 20_001 },
    { file: 'b.ts', bytes: 40_000 },
  ]);
  assert.match(report, /ERROR: 2 staged files exceed [^\n]*code: 5,000 tokens = 20,000 bytes/);
  assert.match(report, /10,000 tokens, 40,000 bytes, 20,000 over the code limit \(20,000 bytes\)/);
});
