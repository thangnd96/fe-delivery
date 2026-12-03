---
name: fe-setup
description: Set up fe-delivery in the current front-end repository (profile, settings, Spec Kit, pilothify graph and git hooks, CLAUDE.md block). Run only when the user invokes /fe-delivery:fe-setup.
disable-model-invocation: true
---

# fe-setup

Prepare this repository for fe-delivery. Inspect first, then show a plan and wait for the user's approval before changing anything. Every install command needs the user's approval.

**All repository files are written by `fe install`, never by hand.** `fe install` records each change in `.fe-delivery/install-manifest.json`, so that `/fe-delivery:fe-uninstall` can revert exactly that footprint.

## 1. Inspect and report
- Repo root, branch and `git status` (the working tree should be clean); the package manager and package scripts; monorepo layout.
- Existing `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.mcp.json` and `.specify/`.
- Test tooling: vitest/jest, MSW, Storybook, Playwright.
- MCP servers: note which Atlassian and Figma servers are connected; their tool prefixes decide which permission rules apply. If an Atlassian server uses the deprecated v1 endpoint, remind the user that it can be reconnected on `https://mcp.atlassian.com/v2/mcp`. Do not change the user's MCP configuration.
- Run `node "<plugin>/scripts/fe.mjs" doctor`.

## 2. Prerequisites (each needs approval)
- **Spec Kit,** pinned to `compat/speckit.json` → `speckit.tested`: `uv tool install specify-cli==<tested>`.
  - An existing Spec Kit project: `specify integration install claude`.
  - Otherwise use the documented init. Explain what it touches; no `--force` unless the user approves.
  - Note whether **this setup** installed Spec Kit into the repository. You pass that to `fe install` below.
- **Bug extension:** `specify extension add bug`.
- **Do not install the Spec Kit `git` extension.** Its mandatory `before_specify` hook creates `{number}-{slug}` branches, while fe-delivery names branches from `jira.branch_template`. If it is already installed, tell the user and propose `specify extension remove git`.
- **pilothify,** from GitHub only, pinned to `compat/speckit.json` → `pilothify.install` (0.1.6 or newer: `update --full`, `hook install --no-merge-driver`). Never `pip install pilothify` and never `pilothify install`. Its git hooks are installed in step 6, through `fe git-hooks install`.

## 3. Profile
Run `node "<plugin>/scripts/fe.mjs" profile suggest` for a draft read from the repository (package manager, the real check scripts, the dev server port, ticket keys seen in git history, the template risk globs that match existing files, generated-code globs); its notes on stderr say what it could not find. Review the draft with the user and show it:
- checks from the real package scripts (use `null` when a script does not exist). `checks.ui_smoke` is an optional UI test command (Playwright, Storybook test runner): when it is set, `fe run end` runs it as the L2 result whenever the UI changed, so the fe-verifier is needed only for what the script does not cover. Offer to run each one on the clean checkout and report which are red. Explain that a run reaches READY FOR REVIEW only when every configured check passes; the user decides whether to fix a red check, use a narrower command, or set it to `null`;
- risk globs adapted to the real tree, plus the files of the hubs from `pilothify god-nodes --json --top 30` (graph nodes carry `source_file`);
- Jira project keys from the user, used only to recognise ticket keys in prompts (no Jira site is needed; leave the list empty when the team does not use Jira);
- `rollout.mode`: ask the user. `full` (the default) enables implementation; `shadow` makes every run stop after planning, which suits a trial without code changes.
- `graph.enforce`: ask the user.
  - `warn` (the default) refreshes the graph at run start (in full) and at each checkpoint, and reports skipped graph steps as warnings.
  - `block` also refuses an intake without graph queries, intake searches made before any query, and a reviewer started on a stale graph.
  - `off` leaves the graph alone.
- `graph.git_hooks`: `true` (the default), so every clone keeps the graph fresh after commits, branch switches, merges and rebases; `false` when the team does not want pilothify's git hooks.
- `comments.enforce`: ask the user.
  - `warn` (the default) lets every edit through. When a new comment records context (a ticket, spec, Figma or review reference, who asked, change history, the reason behind a decision, a workaround, a TODO-style note, "we") or only repeats the code, the hook tells the agent which comment and how to fix it, and the report lists it.
  - `block` also denies an edit that adds a context comment and keeps a run from ending while its diff has one. A comment that only repeats the code is still advice. Comments written through Bash outside a run are not checked at either level.
  - `off` checks nothing.
- `comments.ignore`: globs for generated code (the template has `*.gen.ts`, `**/generated/**`, `**/__generated__/**`). Adapt them to the repository's codegen output.
- `team.share_summaries`: ask the user. When `true`, each ended run writes a summary without source text (plugin version, tier, timings, check and UI results, denials, the git author name) to `.fe-delivery/summaries/<run-id>.json`, to commit with the change; `fe stats --team` then reports for the whole team. Default off. It cannot work where `.fe-delivery/` is git-ignored (the summaries never reach git): say so instead of offering it there.
- The agent cannot loosen `comments` (G8): the user edits it by hand. When the profile is tracked in git, a change takes effect once committed; until then the hooks apply the stricter of the working-tree and committed profile.

## 4. Install (writes files and the manifest)
Run, with the approved profile on stdin:

```
node "<plugin>/scripts/fe.mjs" install --profile - [--speckit-installed-by-setup]
```

`fe install` will:
- create the profile;
- merge `templates/settings.example.json` into `.claude/settings.json`. It adds only missing keys and rules, never overwrites your values, and reports conflicts;
- append marked blocks to `CLAUDE.md` and `.gitignore`;
- create `.pilothifyignore` and `.pilothifyrc` only when they do not exist yet.

If the Bash sandbox blocks the write, ask the user to run the same command with the `!` prefix, or in a terminal. `.claude/` is a protected path.

Report the conflicts `fe install` printed. For example, `sandbox.enabled` kept at `false` means hook-zone protection is weaker.

## 5. Constitution
Write `.specify/memory/constitution.md` from the real conventions, and ask before resolving conflicting rules. This file belongs to Spec Kit, not to fe-delivery, and uninstall leaves it in place.

## 6. Graph, git hooks, baseline, commit
- Build the graph with `fe graph ensure`. Report the node count and build time.
  - Tell the user the first builds are the slow ones, so a long wait is not a hang.
  - Measured inside the sandbox on a 3,440-file front end: the first build took 26 s with pilothify 0.1.7 (17 s with 0.1.5), and the first `update --full` after it (at `fe run start`) took 22 s although every file came from the cache. Later refreshes took 11–13 s, branch switches that change the lockfile included.
- Unless the profile sets `graph.git_hooks: false`, ask the user to run, outside the sandbox (the `!` prefix or a terminal; git hooks are a protected path):
  `node "<plugin>/scripts/fe.mjs" git-hooks install`
  - It runs `pilothify hook install --no-merge-driver`: post-commit, post-checkout, post-merge and post-rewrite hooks that rebuild the graph in the background. There is no merge driver, because `pilothify-out/` is gitignored and `graph.json` is never merged.
  - Hooks a repository manager already owns (Husky, `core.hooksPath`) are appended to, never overwritten. When those files are tracked, the user decides whether to commit them.
  - Hooks live in each clone, so every teammate runs the same command once; session start reminds them. Linked worktrees do not need it: there the hooks skip rebuilds and fe refreshes the graph itself.
  - `.claude/settings.json` gets `env.PILOTHIFY_REBUILD_LOG = pilothify-out/rebuild.log` from `fe install`, so rebuilds started from Claude Code log inside the repository.
- Tell the user to record the token baseline from a pilothify checkout: `python -m tools.adherence <this repo>`. It reads Claude Code transcripts of this path on the machine that runs it (kept about 30 days by default), so each developer who already uses Claude Code here runs it on their own machine.
- Ask the user to review `git status` and commit the profile, the manifest and the merged files together.

## 7. Contributors
Every contributor runs, after trusting the folder:
`claude plugin install fe-delivery@piloth-marketplace --scope project`
`enabledPlugins` alone does not install the plugin.

Then, once per clone and outside the sandbox: `node "<plugin>/scripts/fe.mjs" git-hooks install` (skip when `graph.git_hooks` is `false`).

## 8. Shadow run
Offer a shadow run on 3 tickets the user names: `/fe-delivery:fe-deliver <KEY>` when `rollout.mode` is `shadow`, otherwise `/fe-delivery:fe-deliver [stop-after:plan] <KEY>`. Hooks deny product-source edits (`[G7]`); report the classifications.
