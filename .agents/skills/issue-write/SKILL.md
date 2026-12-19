---
name: issue-write
description: Define a bug, feature, chore or docs problem as a GitHub issue of this repository, the problem only. Use when someone reports a bug, has an idea, asks to open or write an issue or ticket, or work turns up something out of scope for the current issue.
---

# Write an issue

An issue states a **problem**: what happens or what is missing, why it matters, and how anyone will tell it is gone. How to solve it is decided later, by whoever works it (`issue-work`). Anyone may read the issue cold, maybe a session with no other context, so it carries everything needed to understand the problem.

## 1. Look before writing

- Search open and closed issues for the same problem: `gh issue list --state all --search "<words>"`. A match means you comment on it or reopen it instead.
- Read the closed `wontfix` issues that touch the area (`gh issue list --state closed --label wontfix`): they are decisions against. Propose one again only with a new reason, and name it.

Done when: you can say which existing issues you checked and why none already covers this.

## 2. Pick the kind

| Kind | Template | Label |
| --- | --- | --- |
| The app does the wrong thing | `.github/ISSUE_TEMPLATE/bug.yml` | `bug` |
| A feature or a change to how the app behaves | `improvement.yml` | `enhancement` |
| Docs only | `improvement.yml` | `documentation` |
| Tooling, dependencies, CI, cleanup | `improvement.yml` | `chore` |

Production broken right now is still a `bug`; whether it ships as a hotfix is decided when it is worked.

## 3. Draw the problem out

Ask the person until every section of the template has a real answer, one topic at a time. Read the code they point at to ground the facts (which screen, route, file or rule), and quote what you find.

- **What** (or *What happened* / *What should have happened*): observable behaviour, in the user's terms or the code's, with the screen, route or file. For a bug, the shortest steps to see it again, and the device (phone at 390 px or desktop).
- **Why:** who it hurts and how much. Link the evidence: feedback, a log, the code that shows it.
- **Notes:** constraints a solver must respect (design decisions D1–D16 in [docs/domain.md](../../../docs/domain.md), D1 limits, migrations), what it depends on or blocks, related issues.
- **Done when:** observable, checkable outcomes, each one a thing a person or a test can verify. For a bug, ideally a test that fails today.

Every sentence describes the world as it is or as it must behave. When the person offers a fix, turn it into the outcome it is meant to produce ("the export finishes in under a second", not "cache the export"), and keep the fix itself for the conversation.

Done when: What, Why and Done when each have content, and every Done when line is something you could check.

## 4. Show it, then open it

Show the draft (title and body) and wait for the person's OK. The title names the problem or the outcome ("Budget alert fires twice for one import"), not the change.

```bash
gh issue create --title "<title>" --label <label> --body-file <draft.md>
```

The body uses the template's headings as `##` sections, in its order. No priority label: the maintainer decides what comes next.

Done when: the issue exists and you have given its URL.
