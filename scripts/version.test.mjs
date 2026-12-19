import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  FRAGMENT_DIR,
  MANIFEST_PATHS,
  bumpWorkspaceVersion,
  foldFragments,
  nextVersion,
  stampChangelog,
} from './version.mjs';

test('nextVersion bumps patch, minor, major, and accepts explicit SemVer', () => {
  assert.equal(nextVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(nextVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(nextVersion('0.1.0', 'major'), '1.0.0');
  assert.equal(nextVersion('0.1.0', '1.2.3-rc.1'), '1.2.3-rc.1');
  assert.throws(() => nextVersion('0.1.0', 'invalid'), /Invalid version target/);
});

test('stampChangelog promotes Unreleased content under a dated version heading', () => {
  const before = '# Changelog\n\n## [Unreleased]\n\n### Added\n- Feature A\n\n## [0.1.0] - 2026-12-07\n';
  const after = stampChangelog(before, '0.2.0', '2026-12-20');
  assert.equal(
    after,
    '# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n- Feature A\n\n## [0.1.0] - 2026-12-07\n',
  );
});

test('bumpWorkspaceVersion updates every workspace manifest and CHANGELOG.md in lockstep', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dqfinance-version-'));
  try {
    for (const rel of MANIFEST_PATHS) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, JSON.stringify({ name: rel, version: '0.1.0' }, null, 2) + '\n');
    }
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n### Fixed\n- Bug\n');

    const next = bumpWorkspaceVersion(dir, 'minor', '2026-12-15');
    assert.equal(next, '0.2.0');

    for (const rel of MANIFEST_PATHS) {
      const pkg = JSON.parse(readFileSync(join(dir, rel), 'utf8'));
      assert.equal(pkg.version, '0.2.0', `${rel} should be bumped to 0.2.0`);
    }
    const changelog = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
    assert.match(changelog, /^## \[0\.2\.0\] - 2026-12-15$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('foldFragments merges fragments into Unreleased by section, oldest issue first, keeping what is there', () => {
  const before = '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- Manual fix\n\n## [0.1.0] - 2026-12-07\n';
  const after = foldFragments(before, [
    { name: '95-later.md', text: '### Added\n\n- Later feature\n' },
    { name: '12-earlier.md', text: '### Added\n\n- Earlier feature\n  - detail\n\n### Fixed\n\n- Earlier fix\n' },
  ]);
  assert.equal(
    after,
    '# Changelog\n\n## [Unreleased]\n\n### Added\n\n- Earlier feature\n  - detail\n- Later feature\n\n### Fixed\n\n- Manual fix\n- Earlier fix\n\n## [0.1.0] - 2026-12-07\n',
  );
});

test('foldFragments keeps Development, the contributor-only section, after the Keep a Changelog ones', () => {
  const after = foldFragments('## [Unreleased]\n', [
    { name: '1-a.md', text: '### Development\n\n- New skill\n\n### Fixed\n\n- Bug\n' },
  ]);
  assert.equal(after, '## [Unreleased]\n\n### Fixed\n\n- Bug\n\n### Development\n\n- New skill\n');
});

test('foldFragments refuses an unknown section and an entry without a section', () => {
  const changelog = '## [Unreleased]\n';
  assert.throws(
    () => foldFragments(changelog, [{ name: '1-a.md', text: '### Feature\n\n- x\n' }]),
    /unknown section "Feature"/,
  );
  assert.throws(() => foldFragments(changelog, [{ name: '2-b.md', text: '- x\n' }]), /before any "### Section"/);
});

test('bumpWorkspaceVersion folds the fragments into the release and deletes them, leaving the folder README', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dqfinance-fragments-'));
  try {
    for (const rel of MANIFEST_PATHS) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, JSON.stringify({ name: rel, version: '0.1.0' }, null, 2) + '\n');
    }
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-12-07\n');
    mkdirSync(join(dir, FRAGMENT_DIR), { recursive: true });
    writeFileSync(join(dir, FRAGMENT_DIR, '7-thing.md'), '### Added\n\n- Thing\n');
    writeFileSync(join(dir, FRAGMENT_DIR, 'README.md'), '# Fragments\n');

    bumpWorkspaceVersion(dir, 'minor', '2026-12-20');

    assert.equal(
      readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'),
      '# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n\n- Thing\n\n## [0.1.0] - 2026-12-07\n',
    );
    assert.equal(existsSync(join(dir, FRAGMENT_DIR, '7-thing.md')), false);
    assert.equal(existsSync(join(dir, FRAGMENT_DIR, 'README.md')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
