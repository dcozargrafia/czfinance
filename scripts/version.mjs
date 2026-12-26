import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST_PATHS = [
  'package.json',
  'apps/api/package.json',
  'apps/catalogue/package.json',
  'apps/web/package.json',
  'packages/i18n/package.json',
  'packages/ui/package.json',
];

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const UNRELEASED_HEADING = /^## \[Unreleased\][ \t]*$/m;

/** Where each pull request leaves its changelog entry, so parallel branches never edit the same lines. */
export const FRAGMENT_DIR = 'changelog/unreleased';
const FRAGMENT_NAME = /^(\d+)-[a-z0-9-]+\.md$/;
// Keep a Changelog's order, then Development: what only contributors see, kept apart so it never reads as a
// feature of the app or bumps the minor. A fragment heading outside this list is a typo, not a new section.
const SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security', 'Development'];

/** Computes the next SemVer string from `current` and a bump keyword or explicit version. */
export function nextVersion(current, target) {
  const cur = SEMVER_RE.exec(current);
  if (!cur) throw new Error(`Invalid current version: "${current}"`);
  const [, major, minor, patch] = cur.map(Number);

  if (target === 'major') return `${major + 1}.0.0`;
  if (target === 'minor') return `${major}.${minor + 1}.0`;
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (SEMVER_RE.test(target)) return target;

  throw new Error(`Invalid version target "${target}". Use major, minor, patch, or X.Y.Z.`);
}

/** Moves the content under `## [Unreleased]` into a new dated release section. */
export function stampChangelog(content, version, date) {
  const match = UNRELEASED_HEADING.exec(content);
  if (!match) return content;
  const insertAt = match.index + match[0].length;
  return `${content.slice(0, insertAt)}\n\n## [${version}] - ${date}${content.slice(insertAt)}`;
}

/** Splits `### Section` blocks into their entry lines, keyed by section. */
function parseSections(text, source) {
  const sections = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const heading = /^### (.+?)\s*$/.exec(line);
    if (heading) {
      if (!SECTIONS.includes(heading[1])) throw new Error(`${source}: unknown section "${heading[1]}"`);
      current = heading[1];
      if (!sections.has(current)) sections.set(current, []);
    } else if (line.trim()) {
      if (!current) throw new Error(`${source}: an entry comes before any "### Section" heading`);
      sections.get(current).push(line);
    }
  }
  return sections;
}

/** Folds fragments, oldest issue first, into the `## [Unreleased]` section, merged with what it already holds. */
export function foldFragments(content, fragments) {
  const match = UNRELEASED_HEADING.exec(content);
  if (!match || fragments.length === 0) return content;
  const bodyStart = match.index + match[0].length;
  const nextHeading = content.slice(bodyStart).search(/^## \[/m);
  const bodyEnd = nextHeading === -1 ? content.length : bodyStart + nextHeading;

  const merged = parseSections(content.slice(bodyStart, bodyEnd), 'CHANGELOG.md');
  const ordered = [...fragments].sort(
    (a, b) => Number(FRAGMENT_NAME.exec(a.name)[1]) - Number(FRAGMENT_NAME.exec(b.name)[1]),
  );
  for (const fragment of ordered) {
    for (const [section, lines] of parseSections(fragment.text, fragment.name)) {
      merged.set(section, [...(merged.get(section) ?? []), ...lines]);
    }
  }

  const body = SECTIONS.filter((section) => merged.get(section)?.length)
    .map((section) => `### ${section}\n\n${merged.get(section).join('\n')}`)
    .join('\n\n');
  const tail = content.slice(bodyEnd);
  return `${content.slice(0, bodyStart)}\n\n${body}\n${tail ? `\n${tail}` : ''}`;
}

/** Reads the fragment files; any other file in the folder (its README) is left alone. */
export function readFragments(rootDir) {
  const dir = resolve(rootDir, FRAGMENT_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => FRAGMENT_NAME.test(name))
    .map((name) => ({ name, path: join(dir, name), text: readFileSync(join(dir, name), 'utf8') }));
}

/** Updates all workspace manifests in lockstep, folds the changelog fragments and stamps CHANGELOG.md if present. */
export function bumpWorkspaceVersion(rootDir, target, date = new Date().toISOString().slice(0, 10)) {
  const rootPkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
  const next = nextVersion(rootPkg.version ?? '0.0.0', target);

  for (const rel of MANIFEST_PATHS) {
    const file = resolve(rootDir, rel);
    const raw = readFileSync(file, 'utf8');
    const pkg = JSON.parse(raw);
    pkg.version = next;
    writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  const changelogPath = resolve(rootDir, 'CHANGELOG.md');
  if (existsSync(changelogPath)) {
    const current = readFileSync(changelogPath, 'utf8');
    if (!current.includes(`## [${next}]`)) {
      const fragments = readFragments(rootDir);
      writeFileSync(changelogPath, stampChangelog(foldFragments(current, fragments), next, date));
      for (const fragment of fragments) rmSync(fragment.path);
    }
  }

  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, ...rest] = process.argv.slice(2);
  if (!target) {
    console.error('Usage: pnpm version:bump <patch|minor|major|X.Y.Z> [--date YYYY-MM-DD]');
    process.exit(1);
  }
  const dateIdx = rest.indexOf('--date');
  const date = dateIdx !== -1 ? rest[dateIdx + 1] : undefined;
  const rootDir = resolve(fileURLToPath(import.meta.url), '../..');
  const version = bumpWorkspaceVersion(rootDir, target, date);
  console.log(`Bumped workspace to v${version}`);
  console.log(`Next: review CHANGELOG.md, commit, and tag after merging to main:`);
  console.log(`  git tag -a v${version} -m "v${version}"`);
}
