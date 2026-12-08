import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { MANIFEST_PATHS, bumpWorkspaceVersion, nextVersion, stampChangelog } from './version.mjs'

test('nextVersion bumps patch, minor, major, and accepts explicit SemVer', () => {
  assert.equal(nextVersion('0.1.0', 'patch'), '0.1.1')
  assert.equal(nextVersion('0.1.0', 'minor'), '0.2.0')
  assert.equal(nextVersion('0.1.0', 'major'), '1.0.0')
  assert.equal(nextVersion('0.1.0', '1.2.3-rc.1'), '1.2.3-rc.1')
  assert.throws(() => nextVersion('0.1.0', 'invalid'), /Invalid version target/)
})

test('stampChangelog promotes Unreleased content under a dated version heading', () => {
  const before = '# Changelog\n\n## [Unreleased]\n\n### Added\n- Feature A\n\n## [0.1.0] - 2026-12-07\n'
  const after = stampChangelog(before, '0.2.0', '2026-12-20')
  assert.equal(
    after,
    '# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-20\n\n### Added\n- Feature A\n\n## [0.1.0] - 2026-12-07\n',
  )
})

test('bumpWorkspaceVersion updates every workspace manifest and CHANGELOG.md in lockstep', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dqfinance-version-'))
  try {
    for (const rel of MANIFEST_PATHS) {
      const full = join(dir, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, JSON.stringify({ name: rel, version: '0.1.0' }, null, 2) + '\n')
    }
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n### Fixed\n- Bug\n')

    const next = bumpWorkspaceVersion(dir, 'minor', '2026-12-15')
    assert.equal(next, '0.2.0')

    for (const rel of MANIFEST_PATHS) {
      const pkg = JSON.parse(readFileSync(join(dir, rel), 'utf8'))
      assert.equal(pkg.version, '0.2.0', `${rel} should be bumped to 0.2.0`)
    }
    const changelog = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')
    assert.match(changelog, /^## \[0\.2\.0\] - 2026-12-15$/m)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
