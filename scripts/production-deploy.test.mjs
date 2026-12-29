import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bookmarkFrom,
  checkApp,
  deployedUrlFrom,
  liveVersionFrom,
  productionState,
  redact,
  restorePointSummary,
} from './production-deploy.mjs';

const BOOKMARK = '00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683';
const VERSION = 'dc8dcd28-271b-4367-9840-6c244f84cb40';
const SCRIPT = fileURLToPath(new URL('./production-deploy.mjs', import.meta.url));

test('bookmarkFrom reads the bookmark and refuses anything else', () => {
  assert.equal(bookmarkFrom(JSON.stringify({ bookmark: BOOKMARK }, null, 2)), BOOKMARK);
  assert.equal(bookmarkFrom(`a notice\n{"bookmark":"${BOOKMARK}"}\n`), BOOKMARK);
  for (const output of ['', 'Time Traveling...', '{}', '{"bookmark":null}', '{"bookmark":"$(rm)"}', '{"bookmark":']) {
    assert.equal(bookmarkFrom(output), null, output);
  }
});

test('liveVersionFrom takes the version with all the traffic', () => {
  const status = (versions) => JSON.stringify({ id: 'x', author_email: 'a@b.c', versions });
  assert.equal(liveVersionFrom(status([{ version_id: VERSION, percentage: 100 }])), VERSION);
  assert.equal(liveVersionFrom(status([{ version_id: VERSION, percentage: 50 }])), null);
  assert.equal(liveVersionFrom(status([{ version_id: 'nope', percentage: 100 }])), null);
  assert.equal(liveVersionFrom(status(undefined)), null);
  assert.equal(liveVersionFrom('error'), null);
});

test('deployedUrlFrom finds the workers.dev address, with or without the scheme', () => {
  const line = (targets) => JSON.stringify({ type: 'deploy', version: 1, targets });
  const session = JSON.stringify({ type: 'wrangler-session', version: 1 });
  const expected = 'https://app.someone.workers.dev';
  assert.equal(
    deployedUrlFrom(`${session}\n${line(['app.someone.workers.dev', 'schedule: 17 13 * * *'])}\n`),
    expected,
  );
  assert.equal(deployedUrlFrom(line(['https://app.someone.workers.dev'])), expected);
  assert.equal(deployedUrlFrom(line(['schedule: 17 13 * * *', 'app.example.com (custom domain)'])), null);
  assert.equal(deployedUrlFrom(line(undefined)), null);
  assert.equal(deployedUrlFrom(session), null);
  assert.equal(deployedUrlFrom(''), null);
});

test('redact keeps ids and emails out of a public log', () => {
  const text = redact(`/accounts/${'a'.repeat(32)}/d1/database/${VERSION} for dani@example.com failed [code: 7403]`);
  assert.equal(text, '/accounts/<id>/d1/database/<id> for <email> failed [code: 7403]');
});

test('the summary carries what to go back to, even without a Worker version', () => {
  const summary = restorePointSummary({ bookmark: BOOKMARK, version: VERSION });
  assert.match(summary, new RegExp(`rollback ${VERSION} --name dqfinance\n`));
  assert.match(summary, new RegExp(`restore dqfinance-db --bookmark=${BOOKMARK}\n`));
  assert.match(restorePointSummary({ bookmark: BOOKMARK, version: null }), /Worker version: not found/);
});

test('productionState tells the recoveries apart', () => {
  assert.match(productionState({ migrate: 'skipped', worker: 'skipped', check: 'skipped' }), /^Nothing was migrated/);
  assert.match(productionState({}), /^Nothing was migrated/);
  assert.match(productionState({ migrate: 'failure', worker: 'skipped' }), /stopped halfway/);
  assert.match(productionState({ migrate: 'cancelled', worker: 'skipped' }), /stopped halfway/);
  assert.match(productionState({ migrate: 'success', worker: 'failure' }), /previous Worker .* on the new schema/);
  assert.match(productionState({ migrate: 'success', worker: 'success', check: 'failure' }), /did not pass the check/);
  assert.match(productionState({ migrate: 'success', worker: 'success', check: 'success' }), /answering/);
});

const healthy = (request, response) => {
  if (request.url === '/') response.setHeader('content-type', 'text/html; charset=utf-8').end('<html></html>');
  else response.setHeader('content-type', 'application/json').end('{"needsSetup":false}');
};

/** Runs checkApp against a real local server, without the waits between rounds. */
async function checkAgainst(handler, options) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const lines = [];
  try {
    const result = await checkApp(`http://127.0.0.1:${server.address().port}`, {
      timeoutMs: 1_000,
      wait: async () => {},
      log: (line) => lines.push(line),
      ...options,
    });
    return { ...result, rounds: lines.length };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('checkApp passes after three healthy rounds in a row', async () => {
  assert.deepEqual(await checkAgainst(healthy), { ok: true, problems: [], rounds: 3 });
});

test('checkApp recovers from a bad start, and starts the streak again', async () => {
  let requests = 0;
  const result = await checkAgainst((request, response) => {
    requests += 1;
    // Rounds 1 and 3 fail: two requests each.
    if ([1, 2, 5, 6].includes(requests)) response.writeHead(503).end();
    else healthy(request, response);
  });
  assert.deepEqual(result, { ok: true, problems: [], rounds: 6 });
});

test('checkApp fails on a 500, and names the path', async () => {
  const result = await checkAgainst((request, response) => {
    if (request.url === '/') healthy(request, response);
    else response.writeHead(500).end('{"needsSetup":false}');
  });
  assert.deepEqual(result, { ok: false, problems: ['/api/auth-config: answered 500'], rounds: 8 });
});

test('checkApp fails when only the web is broken, or a 200 is not the app', async () => {
  const web = await checkAgainst((request, response) => {
    if (request.url === '/') response.writeHead(302, { location: '/api/auth-config' }).end();
    else healthy(request, response);
  });
  assert.deepEqual(web.problems, ['/: answered 302']);
  const other = await checkAgainst((_request, response) => response.end('hello'));
  assert.deepEqual(other.problems, [
    '/api/auth-config: answered 200 without the expected JSON',
    '/: answered 200 without a page',
  ]);
});

test('checkApp gives up on an answer that is late, or whose body never ends', async () => {
  const silent = await checkAgainst(() => {}, { timeoutMs: 50, rounds: 3 });
  assert.deepEqual(silent.problems, ['/api/auth-config: no answer in 0.05 s', '/: no answer in 0.05 s']);
  const endless = await checkAgainst((_request, response) => response.write('{'), { timeoutMs: 50, rounds: 3 });
  assert.equal(endless.ok, false);
  assert.match(endless.problems[0], /no answer/);
});

test('checkApp fails when nothing listens', async () => {
  const refused = async () => {
    throw new TypeError('fetch failed');
  };
  const { ok, problems } = await checkAgainst(healthy, { fetchFn: refused });
  assert.equal(ok, false);
  assert.deepEqual(problems, ['/api/auth-config: no connection', '/: no connection']);
});

test('the commands end red, and write the state in the summary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dqfinance-deploy-'));
  try {
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'wrangler.ndjson');
    writeFileSync(output, '{"type":"deploy","targets":["schedule: 17 13 * * *"]}\n');
    const run = (command, env) =>
      spawnSync(process.execPath, [SCRIPT, command], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: summary, ...env },
      });
    const check = run('check', { WRANGLER_OUTPUT_FILE_PATH: output });
    assert.equal(check.status, 1);
    assert.match(check.stdout, /::error title=No address to check::/);
    run('state', { MIGRATE: 'success', WORKER: 'failure', CHECK: 'skipped' });
    assert.match(readFileSync(summary, 'utf8'), /previous Worker is most likely running on the new schema/);
    assert.notEqual(run('nothing', {}).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
