// The steps `deploy-production` (.github/workflows/ci.yml) adds around `pnpm run deploy:migrate` and
// `pnpm run deploy:worker`. None of them changes production: they read it and report. The recovery itself
// is by hand, in docs/git-and-deploy.md. Everything printed here is public, like the repository's logs.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const WRANGLER = fileURLToPath(new URL('../apps/web/node_modules/.bin/wrangler', import.meta.url));
const CONFIG = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
const GUIDE = 'https://github.com/dcozargrafia/czfinance/blob/main/docs/git-and-deploy.md#recovering-production';

const BOOKMARK = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/;
const VERSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const WORKERS_DEV = /^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev)\/?$/;

/** What `--json` printed, without the lines wrangler may add around it. Null when it is not JSON. */
function parseJson(output) {
  let value = null;
  try {
    value = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
  } catch {
    // Not JSON: the caller says what is missing. The output stays out of the log, which is public.
  }
  return value;
}

/** The bookmark in `wrangler d1 time-travel info --json`, or null. */
export function bookmarkFrom(output) {
  const bookmark = parseJson(output)?.bookmark;
  return typeof bookmark === 'string' && BOOKMARK.test(bookmark) ? bookmark : null;
}

/** The version with all the traffic in `wrangler deployments status --json`, or null. */
export function liveVersionFrom(output) {
  const versions = parseJson(output)?.versions;
  const live = Array.isArray(versions) ? versions.find((version) => version?.percentage === 100) : undefined;
  return VERSION_ID.test(live?.version_id ?? '') ? live.version_id : null;
}

/** The *.workers.dev address in the file wrangler writes at WRANGLER_OUTPUT_FILE_PATH, or null. */
export function deployedUrlFrom(ndjson) {
  const deploy = ndjson
    .split('\n')
    .map(parseJson)
    .findLast((entry) => entry?.type === 'deploy');
  const hosts = (deploy?.targets ?? []).map((target) => WORKERS_DEV.exec(target)?.[1]).filter(Boolean);
  return hosts.length > 0 ? `https://${hosts[0]}` : null;
}

/** An error text safe for a public log: no account, database or version id, and no email. */
export function redact(text) {
  return text
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32}/gi, '<id>')
    .replace(/[^\s@"']+@[^\s@"']+/g, '<email>');
}

/** The job summary to recover from: what was live before anything changed, and how to go back to it. */
export function restorePointSummary({ bookmark, version }) {
  const rollback = version ?? '<version-id>';
  return [
    '## Before this deploy',
    '',
    `- Database bookmark: \`${bookmark}\``,
    `- Worker version: ${version ? `\`${version}\`` : 'not found; `wrangler deployments list` shows it'}`,
    '',
    `Read [the guide](${GUIDE}) first: most failures need only the first command, and the second one loses data.`,
    '',
    '```bash',
    `pnpm --filter @dqfinance/web exec wrangler rollback ${rollback} --name dqfinance`,
    `pnpm --filter @dqfinance/web exec wrangler d1 time-travel restore dqfinance-db --bookmark=${bookmark}`,
    '```',
    '',
  ].join('\n');
}

/** Why the API's answer is not a healthy one, or null. It reads two tables, so it fails without the database. */
export function apiProblem({ status, body }) {
  let problem = null;
  if (status !== 200) problem = `answered ${status}`;
  else if (typeof parseJson(body)?.needsSetup !== 'boolean') problem = 'answered 200 without the expected JSON';
  return problem;
}

/** Why the home page's answer is not a healthy one, or null. */
export function pageProblem({ status, contentType, body }) {
  let problem = null;
  if (status !== 200) problem = `answered ${status}`;
  else if (!contentType.includes('text/html') || !body.includes('</html>')) problem = 'answered 200 without a page';
  return problem;
}

const CHECKS = [
  { path: '/api/auth-config', problemOf: apiProblem },
  { path: '/', problemOf: pageProblem },
];

async function probe(url, { path, problemOf }, { fetchFn, timeoutMs }) {
  let problem;
  try {
    const response = await fetchFn(`${url}${path}`, {
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    problem = problemOf({
      status: response.status,
      contentType: response.headers.get('content-type') ?? '',
      body: await response.text(),
    });
  } catch (error) {
    problem = error?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : 'no connection';
  }
  return problem && `${path}: ${problem}`;
}

/**
 * Asks until `streak` rounds in a row are healthy, at most `rounds` times. Right after a deploy a Cloudflare
 * location can still serve the previous version, and the answer does not say which one it came from: the first
 * wait and the streak make a false green unlikely, not impossible.
 */
export async function checkApp(url, options = {}) {
  const { rounds = 8, streak = 3, timeoutMs = 10_000, firstWaitMs = 10_000, pauseMs = 5_000 } = options;
  const { fetchFn = fetch, wait = sleep, log = console.log } = options;
  let healthy = 0;
  let problems = [];
  await wait(firstWaitMs);
  for (let round = 1; round <= rounds && healthy < streak; round += 1) {
    if (round > 1) await wait(pauseMs);
    problems = (await Promise.all(CHECKS.map((check) => probe(url, check, { fetchFn, timeoutMs })))).filter(Boolean);
    healthy = problems.length === 0 ? healthy + 1 : 0;
    log(`Round ${round}: ${problems.join('; ') || 'healthy'}`);
  }
  return { ok: healthy >= streak, problems };
}

/** What a failed job left in production, from the outcome of its steps. Each one is a different recovery. */
export function productionState({ migrate, worker, check }) {
  let state;
  if (!migrate || migrate === 'skipped') {
    state = 'Nothing was migrated or deployed. Production is as it was: nothing to recover.';
  } else if (migrate !== 'success') {
    state =
      'The migrations stopped halfway and the Worker was not deployed. The migration that failed was undone, but the ones before it in this deploy stay applied, under the previous Worker.';
  } else if (worker !== 'success') {
    state =
      'The database was migrated but the Worker deploy failed: the previous Worker is most likely running on the new schema. Confirm which one is live with `wrangler deployments status`.';
  } else if (check !== 'success') {
    state = 'Migrated and deployed, but the app did not pass the check. The new version is live.';
  } else {
    state = 'Migrated, deployed and answering. What failed came after.';
  }
  return state;
}

function wrangler(args) {
  const { status, stdout, stderr } = spawnSync(WRANGLER, [...args, '--json', '-c', CONFIG], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (status !== 0) console.log(redact(stderr || `wrangler ${args[0]} did not finish`));
  return status === 0 ? stdout : '';
}

function summarize(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

function fail(title, message) {
  console.log(`::error title=${title}::${message}`);
  process.exitCode = 1;
}

function recordRestorePoint() {
  const bookmark = bookmarkFrom(wrangler(['d1', 'time-travel', 'info', 'DB']));
  if (!bookmark) {
    fail('No database bookmark', 'Cloudflare gave no bookmark to go back to, so nothing is migrated.');
    return;
  }
  const version = liveVersionFrom(wrangler(['deployments', 'status']));
  if (!version) console.log('::warning title=No Worker version::The version now live was not found.');
  const summary = restorePointSummary({ bookmark, version });
  console.log(summary);
  summarize(summary);
}

async function checkDeployedApp() {
  const url = deployedUrlFrom(readFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, 'utf8'));
  if (!url) {
    fail('No address to check', 'wrangler reported no *.workers.dev address (is workers_dev off?).');
    return;
  }
  const { ok, problems } = await checkApp(url);
  if (!ok) fail('The app is not answering', problems.join('; ') || 'It did not stay healthy long enough.');
}

function reportState() {
  const { MIGRATE, WORKER, CHECK } = process.env;
  const state = productionState({ migrate: MIGRATE, worker: WORKER, check: CHECK });
  console.log(`::error title=State of production::${state} Guide: ${GUIDE}`);
  summarize(`## This deploy failed\n\n${state}\n\nWhat to do: [the guide](${GUIDE}).\n`);
}

const COMMANDS = { 'restore-point': recordRestorePoint, check: checkDeployedApp, state: reportState };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = COMMANDS[process.argv[2]];
  if (!command) throw new Error(`Usage: production-deploy.mjs <${Object.keys(COMMANDS).join('|')}>`);
  await command();
}
