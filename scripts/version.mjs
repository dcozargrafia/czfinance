import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MANIFEST_PATHS = [
  'package.json',
  'apps/api/package.json',
  'apps/web/package.json',
  'packages/i18n/package.json',
]

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/
const UNRELEASED_HEADING = /^## \[Unreleased\][ \t]*$/m

/** Computes the next SemVer string from `current` and a bump keyword or explicit version. */
export function nextVersion(current, target) {
  const cur = SEMVER_RE.exec(current)
  if (!cur) throw new Error(`Invalid current version: "${current}"`)
  const [, major, minor, patch] = cur.map(Number)

  if (target === 'major') return `${major + 1}.0.0`
  if (target === 'minor') return `${major}.${minor + 1}.0`
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`
  if (SEMVER_RE.test(target)) return target

  throw new Error(`Invalid version target "${target}". Use major, minor, patch, or X.Y.Z.`)
}

/** Moves the content under `## [Unreleased]` into a new dated release section. */
export function stampChangelog(content, version, date) {
  const match = UNRELEASED_HEADING.exec(content)
  if (!match) return content
  const insertAt = match.index + match[0].length
  return `${content.slice(0, insertAt)}\n\n## [${version}] - ${date}${content.slice(insertAt)}`
}

/** Updates all workspace manifests in lockstep and stamps CHANGELOG.md if present. */
export function bumpWorkspaceVersion(rootDir, target, date = new Date().toISOString().slice(0, 10)) {
  const rootPkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'))
  const next = nextVersion(rootPkg.version ?? '0.0.0', target)

  for (const rel of MANIFEST_PATHS) {
    const file = resolve(rootDir, rel)
    const raw = readFileSync(file, 'utf8')
    const pkg = JSON.parse(raw)
    pkg.version = next
    writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`)
  }

  const changelogPath = resolve(rootDir, 'CHANGELOG.md')
  if (existsSync(changelogPath)) {
    const current = readFileSync(changelogPath, 'utf8')
    if (!current.includes(`## [${next}]`)) {
      writeFileSync(changelogPath, stampChangelog(current, next, date))
    }
  }

  return next
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, ...rest] = process.argv.slice(2)
  if (!target) {
    console.error('Usage: pnpm version:bump <patch|minor|major|X.Y.Z> [--date YYYY-MM-DD]')
    process.exit(1)
  }
  const dateIdx = rest.indexOf('--date')
  const date = dateIdx !== -1 ? rest[dateIdx + 1] : undefined
  const rootDir = resolve(fileURLToPath(import.meta.url), '../..')
  const version = bumpWorkspaceVersion(rootDir, target, date)
  console.log(`Bumped workspace to v${version}`)
  console.log(`Next: review CHANGELOG.md, commit, and tag after merging to main:`)
  console.log(`  git tag -a v${version} -m "v${version}"`)
}
