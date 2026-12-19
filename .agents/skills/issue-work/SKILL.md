---
name: issue-work
description: Take one GitHub issue of this repository from claimed to closed - claim, branch and worktree, the pull request, and the close after its merge - resuming from whatever state git and GitHub show. Use when told to take, work, pick up or continue an issue, to open its pull request, or that a pull request was merged.
argument-hint: "[issue number]"
---

# Work an issue

Several sessions may work this repository at once, one perhaps coordinating the others, and the session that opens a pull request is rarely the one that hears of its merge. So nothing here lives in your memory: every run starts by **reading the state** from git and GitHub and resumes at the phase it shows. The rules behind each step are in [AGENTS.md](../../../AGENTS.md) (How work flows, Parallel work) and [docs/git-and-deploy.md](../../../docs/git-and-deploy.md).

**Report back** when another session handed you the issue and named itself in the brief: once the pull request is open (step 3), or whenever you stop blocked, send that session a few lines with the pull request URL (or what blocks you and the decision you need), what changed, and what is unverified. Use whatever your harness offers to message another session. A session that took the issue itself, or whose harness cannot message, ends with its reply to the maintainer alone.

## 0. Read the state

```bash
git fetch --prune origin
git worktree list
git branch -a --list "*/<n>-*"
gh pr list --state all --head <branch> --json number,state,url   # once a branch exists
```

| What you find | Phase |
| --- | --- |
| No branch for the issue | 1. Claim and start |
| A branch or worktree, no pull request | 2. Build, when you were handed this work in progress; otherwise another session holds it: stop and say which |
| An open pull request | 4. Wait |
| A merged pull request | 5. Close |

Running in the main checkout (not under `.worktrees/`), sweep first (step 6).

## 1. Claim and start

1. Read the whole issue with its comments: `gh issue view <n> --comments`. When What, Why or Done when is missing, stop and get it defined (`issue-write`) before any code.
2. Pick the branch: `<type>/<n>-<slug>`, the type from the issue (`bug` → `fix`, `enhancement` → `feat`, `documentation` → `docs`, `chore` → `chore`), the slug a few words of its title. It is `hotfix/<n>-<slug>`, based on `origin/main`, only when the maintainer says production cannot wait for the next release.
3. Create the worktree from the fresh remote base, then set it up as **Parallel work** in AGENTS.md says (install, i18n build, local D1 migrations), and work inside it:

   ```bash
   git worktree add .worktrees/<n>-<slug> -b <branch> origin/develop   # origin/main for a hotfix
   ```

   Stay in the main checkout only when no other session is active; say so.

Done when: you are inside the worktree on the new branch, and `pnpm check-types` passes there.

## 2. Build

Work the issue to its Done when, by the repository's rules ([docs/coding-standards.md](../../../docs/coding-standards.md) and the docs AGENTS.md points to). Commit in logical, conventional commits. Something you find out of scope becomes a new issue (`issue-write`), not part of this branch.

Done when: every Done when line of the issue holds, checked, not assumed.

## 3. Open the pull request

1. Add the changelog fragment `changelog/unreleased/<n>-<slug>.md`, in the format of [its README](../../../changelog/unreleased/README.md), unless the change is invisible to users and contributors alike.
2. Bring in what landed meanwhile, by merge (no rebase, no force push):

   ```bash
   git fetch origin && git merge origin/develop   # origin/main for a hotfix
   ```

3. Run `pnpm check-types && pnpm test && pnpm build` (the Node 24 note in AGENTS.md applies) and, for a layout change, render it. Then push and open the pull request from [the template](../../../.github/pull_request_template.md):

   ```bash
   git push -u origin <branch>
   gh pr create --base develop --title "<conventional title>" --body-file <body.md>   # --base main for a hotfix
   ```

   The body says what changed and why, `Closes #<n>`, and under Verified the commands that ran with their result and what was not verified.
4. Put the PR number in the fragment (`(PR #<pr>, #<n>)`), commit and push.

Done when: the pull request exists, its `check` is running or green, and you have given its URL, to the handing session too when you report back. A hotfix then needs `/release` from the maintainer for its version bump; say so.

## 4. Wait

Merging is the maintainer's, from the GitHub web UI. Report the pull request and end: whichever session hears of the merge resumes at step 5. A `check` that goes red is yours to fix on the same branch.

## 5. Close

1. For every issue the pull request closes that is still open, close it with a comment naming the pull request: `gh issue close <n> -c "Done in #<pr>."` (a hotfix into `main` closed it already).
2. Stop any server this session started in the worktree.
3. Inside the worktree: leave it standing and say it is ready to sweep. Removing it from inside would strand this session in a deleted directory. In the main checkout: sweep (step 6).

Done when: the issues are closed and no process of yours runs in the worktree.

## 6. Sweep (main checkout only)

For each worktree under `.worktrees/`:

1. Its branch's pull request is merged: `gh pr view <branch> --json state` says `MERGED`.
2. Nothing runs inside it: `lsof +D .worktrees/<name>` prints nothing. When something does, find whose it is (`ps -o pid,ppid,etime,command -p <pid>`):
   - **A finished worker session** (an agent process and its MCP servers, from a session whose pull request is merged and whose last turn has ended): the harness keeps it alive after the work is done. End it, then check again; in T3 Code, archive its thread.
   - **A session still working, an orphan server, or a process you cannot place:** name it and leave the worktree.
3. Then `git worktree remove --force .worktrees/<name>` and `git branch -D <branch>`. GitHub already deleted the remote branch on merge.

Finish with `git switch develop && git pull --ff-only` when the main checkout has nothing uncommitted.

Done when: every worktree left has an open or unmerged branch, or a process you named.
