#!/usr/bin/env node
/**
 * Runs Prettier on the files git would commit: tracked ones, plus untracked ones no ignore
 * file hides. `prettier .` honours only the root .gitignore and .prettierignore, so local tool
 * state hidden by a nested .gitignore (`.atl/`) or the global git ignore
 * (`.claude/settings.local.json`) failed the check on one machine and never in CI.
 * Asking git for the list covers every ignore source git knows; .prettierignore still applies.
 *
 * Usage: node scripts/prettier-git-files.mjs --check | --write
 */
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';

const listGitFiles = () =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(isRegularFile);

// Git lists a tracked file deleted in the working tree until the deletion is staged, and a
// tracked symlink (.claude/skills) as a path: Prettier errors on both when named explicitly.
const isRegularFile = (path) => path !== '' && lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;

const prettierArgs = [...process.argv.slice(2), '--ignore-unknown', ...listGitFiles()];

try {
  execFileSync('prettier', prettierArgs, { stdio: 'inherit' });
} catch (error) {
  process.exitCode = error.status ?? 1;
}
