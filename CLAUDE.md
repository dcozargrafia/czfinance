@AGENTS.md

## Claude Code

- Skills live in `.agents/skills/`, shared with other agents; `.claude/skills` is a symlink to it, so install or remove a skill there and keep `skills-lock.json` in step.
- `issue-write`, `issue-work`, `security-audit` and `release` are this repository's own skills, so `skills-lock.json` does not list them.
