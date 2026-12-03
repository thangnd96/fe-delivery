# fe-delivery

A Claude Code plugin for controlled front-end delivery. From a Jira key, a Figma URL or a plain request, it takes the agent through:

1. an isolated, read-only intake;
2. classification by size (tier) and risk;
3. the Spec Kit steps the tier calls for;
4. human approval gates;
5. verification with recorded evidence;
6. a report.

The rules are enforced by Claude Code hooks, not only written in prompts. The developer stays in charge at the gates; the agent does the heavy lifting; every run leaves a record of what was decided and what was proven.

The full documentation is in Vietnamese ([README.md](README.md)). This page is the overview.

## Why

AI agents write code fast, but they also skip steps, claim checks they did not run, and leave comments that later read like requirements. fe-delivery makes the agent:
- work from a spec and a plan sized to the task;
- stop for human approval where it matters;
- prove its claims with checks the hooks record themselves;
- write few comments, each worth reading.

It also measures itself. `fe stats` reports what the runs delivered, what the checks caught before review, and what the guard cost in denials and held stops.

## Quick start

```text
/plugin marketplace add thangnd96/piloth
/plugin install fe-delivery@piloth-marketplace
/fe-delivery:fe-setup        # in your front-end repository
```

Setup drafts `.fe-delivery/profile.json` from the repository with `fe profile suggest`: package manager, the real check scripts, the dev server port, ticket keys seen in git history, and the risk globs that match existing files. Then it installs Spec Kit integration and the pilothify code graph. See [docs/QUICKSTART.md](docs/QUICKSTART.md) (Vietnamese).

## Rules (hooks)

| Rule | What it enforces |
|---|---|
| G0–G2 | Delivery prompts (Jira/Figma) start a run before any edit. Spec Kit steps run in order. Source edits wait for the required approvals. |
| G3, G4 | Risk areas must be flagged in the classification, and the diff stays within the tier's budget; otherwise re-classify. |
| G5 | No nested `claude` session, no Spec Kit workflow engine, no permission bypass, no access to the hook-only state. Read-only `claude` commands (`--version`, `plugin list`, `mcp list`) are fine; changing plugins, MCP servers or settings is the user's call. Heredocs that are data (PR or commit bodies, JSON for `fe intake save`) are not read as commands. |
| G6, P1 | Gate questions offer exactly Approve/Reject, and only a real "Approve" counts. |
| G7 | Shadow runs (plan only) cannot change product source. |
| G8 | The profile and install manifest cannot change during delivery work. Outside runs they stay editable, but not into an invalid or looser profile. Bash may read them but never write them. |
| G9, G10 | The intake queries the code graph before grepping, and the reviewer starts from a graph that matches the working tree. |
| G11 | Smart comments: a new comment that records context (ticket, spec or Figma refs, who asked, change history, decision reasons, TODOs) or only repeats the code gets advice on how to fix it. It is blocked only when `comments.enforce` is `block`. |
| SA | Read-only subagents may run commands that read; a command whose text shows a write (redirects into the repository, file-writing programs, git commands that change the tree, index or history, package installs, `--write`/`--fix`, snapshot updates, format scripts) is denied. MCP tools that write to the outside world, and the user's signed-in browser, are denied to subagents. |
| P2–P4 | The diff is tracked from git, evidence is trusted only from plain `fe` commands, and the graph refreshes after git operations. |
| T1 | A run with changes cannot stop silently while checks, UI results or approvals are missing. `fe run end` runs the checks that lack fresh results, and the hooks write the report. |

## Measuring value and friction

```text
fe stats                 # this repository, this machine
fe stats --all           # every repository on this machine
fe stats --since 2026-11-24 --until 2026-12-07
fe stats --team          # summaries the team committed (profile team.share_summaries)
```

It also splits each run's time by phase (intake, planning, building, checks, waiting on people) and shows a rework signal: bug runs that changed source files a delivered run had changed in the previous 14 days. The "guard cost" section shows denials per run by rule, and denials and blocked stops per run for each plugin version, so a release can be compared with the one before (runs record their version from 0.6.0 on). A rule that mostly denies harmless work is a bug to fix, not a cost for developers to carry. See [CONTRIBUTING.md](CONTRIBUTING.md) (Vietnamese).

## UI checks and a backstop for read-only agents

Set `checks.ui_smoke` in the profile to a UI test command (Playwright, Storybook test runner): when a run changes the UI, `fe run end` runs it and a pass is the L2 evidence, with no manual fe-verifier step. In a run, if the working tree changes while `fe-intake` or `fe-reviewer` runs a Bash command, the agent is told and the report lists it, whatever the command's text showed.

To trial the plugin with a teammate, see [docs/PILOT.md](docs/PILOT.md) (Vietnamese).

## Requirements and limits

- Node.js ≥ 18, no npm dependencies. Spec Kit and pilothify versions are pinned in `compat/speckit.json`. A weekly canary tests the newest Claude Code and Node.
- The hooks see what a command's text shows. Inline scripts (`node -e`, `python -c`), script files, package scripts other than format/fix/codegen ones (a build, for example), and paths built from shell variables are not inspected. The committed profile is the backstop for the guard configuration.
- Comment checks are heuristics that fix habits; they cannot stop an agent that tries to evade them. The `fe-reviewer` subagent reviews the rest.
