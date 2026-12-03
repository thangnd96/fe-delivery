// PreToolUse guard. Rules:
//   G0 router: a session whose prompt referenced Jira/Figma may not edit or run Spec Kit
//      skills until a delivery run is active in this checkout.
//   G1 Spec Kit skill ordering, derived from artifacts on disk and recorded approvals.
//   G2 human gates before product-source edits.
//   G3 risk paths must be flagged in the classification.
//   G4 diff budget of the tier.
//   G5 Bash: no nested claude, no Spec Kit workflow engine, no bypass flag, no hook-zone access.
//   G6 AskUserQuestion gate prompts must be well-formed and not pre-answered.
//   G7 shadow runs (stop after planning): no product-source edits, no implementation skills.
//   G8 guard configuration (profile, install manifest) cannot change during delivery work.
//   G9 graph first: during a run, fe-intake searches (grep/rg/find, Grep, Glob) only after the
//      run has a pilothify query; a query that exits 4 is what makes a bounded grep valid.
//   G10 the fe-reviewer starts on a graph that matches the working tree (fe graph ensure).
//   G11 smart comments: when an Edit/Write/MultiEdit adds a comment that records context (a
//      ticket, spec, Figma or review reference, who asked, change history, the reason for a
//      decision, a TODO-style note, "we") or only repeats the code, the agent is told how to fix
//      it; comments.enforce block denies the context ones instead. Comments the file or the
//      base revision already has and comments.ignore paths are exempt. Applies in every
//      fe-delivery repository.
//   SA subagent scoping: fe-intake / fe-reviewer are read-only; fe-verifier cannot edit.
// G9/G10 follow profile graph.enforce: block denies, warn adds context and records the event,
// off does nothing. Every pilothify query/explain/path/affected during a run is recorded.
// G11 follows profile comments.enforce (default warn).
import {
  G11_RULE, adviceFor, commentsAddedByEdit, commentsIgnored, commentsLevel, committedProfile, describeComments, flaggedInEdit,
  isContextHit, simulateEditLoose, withCommittedComments,
} from '../lib/comments.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, posix, resolve, sep } from 'node:path';
import { validateNamed } from '../lib/schema.mjs';
import { normalizeAgentType, relToRoot } from '../lib/context.mjs';
import { budgetExceeded } from '../lib/diff.mjs';
import { graphFreshness } from '../lib/freshness.mjs';
import { GATE_MARKER_RE } from '../lib/gates.mjs';
import { riskCategories } from '../lib/glob.mjs';
import { addContext, denyTool } from '../lib/io.mjs';
import { feCliPath, isArtifactPath, zones } from '../lib/paths.mjs';
import { enforceLevel } from '../lib/pilothify.mjs';
import { artifactExists, flagCategories, gatesFor, loadRun, stopAfter } from '../lib/run.mjs';
import { bashWrites, stripDataHeredocs, stripHeredocs, writesOutsideScratch } from '../lib/bash-writes.mjs';
import { saveStamp } from '../lib/tree-stamp.mjs';
import { programOf, simpleCommands } from '../lib/shell.mjs';
import { appendEvent, appendOutsideEvent, readEvents, readJson, sessionMarkerFile } from '../lib/state.mjs';

export const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const GUARD_CONFIG = new Set(['.fe-delivery/profile.json', '.fe-delivery/install-manifest.json']);
const IMPLEMENT_SKILLS = new Set(['speckit-implement', 'speckit-converge', 'speckit-bug-fix', 'speckit-bug-test']);
const G8_REASON = 'the fe-delivery profile and install manifest are guard configuration and cannot change during delivery work; change them by hand outside a run';
const G8_BASH_IDLE_REASON = 'Bash may read .fe-delivery files and `git add`/`git commit` them, but not write the profile or the install manifest; edit the profile with Edit, and leave the install manifest to `fe install`/`fe uninstall`';
const G8_BASH_REASON = 'Bash may read the fe-delivery profile and install manifest during delivery work, but not write them; use the fe CLI, and change the profile by hand outside a run';

export { stripHeredocs } from '../lib/bash-writes.mjs';
const READ_ONLY_AGENTS = new Set(['fe-intake', 'fe-reviewer']);
const NO_EDIT_AGENTS = new Set(['fe-intake', 'fe-reviewer', 'fe-verifier']);

function inHookZone(file) {
  if (!file) return false;
  const root = zones.hook('').replace(/[\\/]$/, '');
  const abs = resolve(String(file));
  let real = abs;
  try {
    real = realpathSync(abs);
  } catch {
    try {
      real = realpathSync(dirname(abs));
    } catch {
      real = abs;
    }
  }
  const roots = [root];
  try {
    roots.push(realpathSync(root));
  } catch {
    // the hook zone may not exist yet
  }
  return roots.some((r) => abs === r || abs.startsWith(`${r}${sep}`) || real === r || real.startsWith(`${r}${sep}`));
}

// The repo path of an edit target, or of the guard configuration file it links to.
function guardRel(root, file) {
  const rel = relToRoot(root, file);
  if (!rel || GUARD_CONFIG.has(rel)) return rel;
  const abs = resolve(root, file);
  let real = null;
  try {
    real = realpathSync(abs);
  } catch {
    try {
      real = join(realpathSync(dirname(abs)), basename(abs));
    } catch {
      return rel;
    }
  }
  let top = root;
  try {
    top = realpathSync(root);
  } catch {
    // keep the root as given
  }
  const linked = relToRoot(top, real);
  return linked && GUARD_CONFIG.has(linked) ? linked : rel;
}

function editTarget(input) {
  const ti = input.tool_input || {};
  return ti.file_path || ti.notebook_path || ti.path || null;
}

function deny(ctx, runId, rule, reason) {
  if (ctx && runId) appendEvent(ctx.key, runId, { type: 'deny', rule, reason });
  else if (ctx?.key) appendOutsideEvent(ctx.key, { type: 'deny', rule });
  return denyTool(`[${rule}] ${reason}`);
}

// ---------- G5 ----------
const touchesHookZone = (cmd) => cmd.includes('.fe-delivery/hook') || cmd.includes(zones.hook('').replace(/\/$/, ''));

// What the `claude` CLI may do from inside a session: look (version, help, listings, validate),
// not start another session, and not change plugins, MCP servers or settings (removing or
// disabling fe-delivery would switch the guard off).
const CLAUDE_LOOKS = /^(?:-v|--version|-h|--help|doctor)$/;
const CLAUDE_LOOKING_SUBCOMMANDS = { plugin: ['list', 'validate', 'help', '--help', '-h'], mcp: ['list', 'get', 'help', '--help', '-h'], config: ['list', 'get', 'help', '--help', '-h'] };
function claudeViolation(args) {
  const [first, second, third] = args;
  if (first && CLAUDE_LOOKS.test(first)) return null;
  if (first in CLAUDE_LOOKING_SUBCOMMANDS) {
    if (!second || CLAUDE_LOOKING_SUBCOMMANDS[first].includes(second)) return null;
    if (first === 'plugin' && second === 'marketplace' && (!third || third === 'list')) return null;
    return `\`claude ${first} ${second}\` changes Claude Code's ${first === 'mcp' ? 'MCP servers' : first === 'config' ? 'settings' : 'plugins'}; that is the user's call: ask them to run it with the \`!\` prefix`;
  }
  return 'nested Claude Code sessions are not allowed during delivery';
}

export function bashViolation(command) {
  // A PR or commit body in a heredoc may mention Claude Code; a heredoc a shell runs is still read.
  const cmd = stripDataHeredocs(command);
  if (cmd.includes('--dangerously-skip-permissions')) return 'the permission-bypass flag is not allowed';
  if (touchesHookZone(cmd)) return 'the hook-only state directory is off limits';
  for (const simple of simpleCommands(cmd)) {
    const { program, args } = programOf(simple);
    if (program === 'claude' || program === 'claude-code' || program === '@anthropic-ai/claude-code') {
      const v = claudeViolation(args);
      if (v) return v;
      continue;
    }
    if (program === 'specify' && args[0] === 'workflow' && ['run', 'resume'].includes(args[1])) {
      return 'the Spec Kit Workflow Engine is not used for delivery (gates would be self-approvable)';
    }
  }
  if (/\bspecify\s+workflow\s+(run|resume)\b/.test(cmd)) {
    return 'the Spec Kit Workflow Engine is not used for delivery (gates would be self-approvable)';
  }
  return null;
}

// ---------- G9 / G10: the graph ----------
const GRAPH_QUERY_SUBCOMMANDS = new Set(['query', 'explain', 'path', 'affected']);
const SEARCH_PROGRAMS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'find', 'fd']);

// pilothify query/explain/path/affected calls in a Bash command (or the pilothify MCP server).
export function graphQueries(tool, command) {
  if (typeof tool === 'string' && tool.startsWith('mcp__') && /pilothify/i.test(tool)) {
    const verb = tool.split('__').pop();
    return /query|explain|path|affected|neighbo|shortest|node/i.test(verb) ? [verb] : [];
  }
  if (tool !== 'Bash') return [];
  const found = [];
  for (const simple of simpleCommands(stripHeredocs(command))) {
    const { program, args } = programOf(simple);
    if (program === 'pilothify' && GRAPH_QUERY_SUBCOMMANDS.has(args[0])) found.push(args[0]);
  }
  return found;
}

// A code search: the Grep/Glob tools, or grep/rg/find/... (and `git grep`) in Bash.
export function isCodeSearch(tool, command) {
  if (tool === 'Grep' || tool === 'Glob') return true;
  if (tool !== 'Bash') return false;
  return simpleCommands(stripHeredocs(command)).some((simple) => {
    const { program, args } = programOf(simple);
    return SEARCH_PROGRAMS.has(program) || (program === 'git' && args[0] === 'grep');
  });
}

const G9_REASON = 'query the graph first: `pilothify query "<CodeIdentifiers>" --budget 2000` or `pilothify explain "<Name>"`; '
  + 'grep only when a query returns exit 4 (no match), and record that grep as the query\'s fallback in the intake';

// Records the graph queries of a call that the guard lets through.
function recordGraphQueries(ctx, r, input, agent) {
  const queries = graphQueries(input.tool_name, input.tool_input?.command);
  if (queries.length) appendEvent(ctx.key, r.runId, { type: 'graph-query', agent: agent || 'main', via: input.tool_name, subcommands: queries });
}

function graphFirst(ctx, r, input, agent) {
  const tool = input.tool_name;
  const command = input.tool_input?.command;
  if (agent !== 'fe-intake' || !isCodeSearch(tool, command)) return null;
  // `pilothify query X || grep -rn X src` carries its own query.
  if (graphQueries(tool, command).length || readEvents(ctx.key, r.runId).some((e) => e.type === 'graph-query')) return null;
  const level = enforceLevel(ctx.profile);
  if (level === 'off') return null;
  if (level === 'block') return deny(ctx, r.runId, 'G9', G9_REASON);
  appendEvent(ctx.key, r.runId, { type: 'graph-first-skip', agent, via: tool });
  return addContext('PreToolUse', `fe-delivery [G9 warn]: ${G9_REASON}. This search ran before any graph query and is noted in the delivery report.`);
}

function subagentType(toolInput) {
  return normalizeAgentType(toolInput?.subagent_type || toolInput?.agent_type || '');
}

function reviewerGraph(ctx, r, input) {
  if (subagentType(input.tool_input) !== 'fe-reviewer') return null;
  const level = enforceLevel(ctx.profile);
  if (level === 'off') return null;
  const f = graphFreshness(ctx.key, ctx.root);
  if (f.fresh) return null;
  const why = `the pilothify graph is stale (${f.reason}), so the reviewer's \`pilothify affected\` would miss the new code; run \`fe graph ensure\` first`;
  if (level === 'block') return deny(ctx, r.runId, 'G10', why);
  appendEvent(ctx.key, r.runId, { type: 'graph-stale-review', reason: f.reason });
  return addContext('PreToolUse', `fe-delivery [G10 warn]: ${why.replace('the pilothify graph is stale', 'graph is stale')}.`);
}

// ---------- G6 ----------
function gateQuestions(toolInput) {
  return (toolInput?.questions || []).filter((q) => typeof q?.question === 'string' && q.question.includes('[fe-gate:'));
}

export function askViolation(toolInput, activeRunId) {
  const qs = gateQuestions(toolInput);
  if (qs.length === 0) return null;
  const answers = toolInput.answers && Object.keys(toolInput.answers).length > 0;
  const annotations = toolInput.annotations && Object.keys(toolInput.annotations).length > 0;
  if (answers || annotations) return 'gate questions must not carry pre-filled answers';
  for (const q of qs) {
    const m = q.question.match(GATE_MARKER_RE);
    if (!m) return 'malformed gate marker';
    if (!activeRunId || m[1] !== activeRunId) return `gate marker run "${m[1]}" is not the active run`;
    const labels = (q.options || []).map((o) => o.label).sort();
    if (labels.length !== 2 || labels[0] !== 'Approve' || labels[1] !== 'Reject') {
      return 'gate questions must offer exactly the options "Approve" and "Reject"';
    }
    if (q.multiSelect) return 'gate questions must be single-select';
  }
  return null;
}

// ---------- G1 ----------
function skillName(toolInput) {
  return String(toolInput?.skill || toolInput?.name || '').replace(/^\//, '').split(' ')[0];
}

export function skillViolation(ctx, r, skill) {
  if (!skill.startsWith('speckit-') || skill === 'speckit-constitution') return null;
  const c = r.classification;
  if (!c) return 'classify the run first (`fe classify`)';
  const isBugSkill = skill.startsWith('speckit-bug-');
  if (c.tier === 'trivial') return 'the Trivial tier does not use Spec Kit';
  if (c.tier === 'bug' && !isBugSkill) return 'a bug run uses only the speckit-bug-* skills';
  if (c.tier !== 'bug' && isBugSkill) return 'speckit-bug-* skills need a run classified as tier "bug"';
  const { missing } = gatesFor(ctx, r);
  const has = (name) => artifactExists(ctx.root, name);
  const needGate = (g) => missing.includes(g);
  switch (skill) {
    case 'speckit-specify':
      return null;
    case 'speckit-clarify':
    case 'speckit-checklist':
      return has('spec.md') ? null : 'spec.md does not exist yet (run speckit-specify)';
    case 'speckit-plan':
      if (!has('spec.md')) return 'spec.md does not exist yet (run speckit-specify)';
      return needGate('spec') ? 'the "spec" gate needs human approval first' : null;
    case 'speckit-tasks':
      if (!has('plan.md')) return 'plan.md does not exist yet (run speckit-plan)';
      return needGate('plan') ? 'the "plan" gate needs human approval first' : null;
    case 'speckit-analyze':
      return has('tasks.md') ? null : 'tasks.md does not exist yet (run speckit-tasks)';
    case 'speckit-implement': {
      if (!has('tasks.md')) return 'tasks.md does not exist yet (run speckit-tasks)';
      if (missing.length) return `gates still need human approval: ${missing.join(', ')}`;
      if ((c.blocking_questions || []).length) return 'blocking questions are unanswered';
      const over = budgetExceeded(ctx.profile, c.tier, r.diff);
      return over ? `diff budget exceeded (${over}); re-classify` : null;
    }
    case 'speckit-converge':
      return has('tasks.md') ? null : 'tasks.md does not exist yet';
    case 'speckit-bug-fix':
    case 'speckit-bug-test':
      return needGate('assessment') ? 'the "assessment" gate needs human approval first' : null;
    default:
      return null;
  }
}

// ---------- G2 / G3 / G4 ----------
export function editViolation(ctx, r, rel) {
  if (isArtifactPath(rel)) return null;
  const c = r.classification;
  if (!c) return { rule: 'G2', reason: 'classify the run before editing product source (`fe classify`)' };
  if ((c.blocking_questions || []).length) return { rule: 'G2', reason: 'blocking questions are unanswered' };
  const cats = riskCategories(ctx.profile.risk?.globs, rel);
  const flagged = new Set(flagCategories(c));
  const unflagged = cats.filter((x) => !flagged.has(x));
  if (unflagged.length) {
    return { rule: 'G3', reason: `${rel} is in risk area "${unflagged.join(', ')}" that the classification does not flag; re-classify (C3)` };
  }
  if (['small', 'medium', 'large'].includes(c.tier) && !artifactExists(ctx.root, 'tasks.md')) {
    return { rule: 'G2', reason: 'Spec Kit tiers edit source only after tasks.md exists (specify → plan → tasks first)' };
  }
  const { missing } = gatesFor(ctx, { ...r, diff: { ...(r.diff || {}), risk_hits: [...(r.diff?.risk_hits || []), ...cats.map((category) => ({ category, path: rel }))] } });
  if (missing.length) {
    return { rule: 'G2', reason: `gates need human approval before source edits: ${missing.join(', ')} (\`fe gate question <gate>\` + AskUserQuestion)` };
  }
  const over = budgetExceeded(ctx.profile, c.tier, r.diff);
  if (over) return { rule: 'G4', reason: `diff budget for tier "${c.tier}" exceeded (${over}); re-classify (C3)` };
  return null;
}

// ---------- G8: Bash writes to the guard configuration ----------
// The profile, the install manifest, the .fe-delivery directory itself or a glob in it.
const GUARD_TARGET = /^(?:.*\/)?\.fe-delivery(?:\/(?:profile\.json|install-manifest\.json|[^/]*[*?[{][^/]*)?)?$/;
const namesGuardConfig = (word) => [...String(word).matchAll(/(?:[^\s,;()=]*\/)?\.fe-delivery(?![\w-])[^\s,;)}\]`]*/g)]
  .some((m) => GUARD_TARGET.test(posix.normalize(m[0])));

// A Bash command that writes the profile or the install manifest (or the directory holding
// them), as far as its text shows (see bash-writes.mjs for what is and is not seen).
// `root` limits it to this repository's guard configuration (another clone's under /tmp is not).
export const writesGuardConfig = (command, root = null) => {
  const roots = root ? [root, ...(() => {
    try {
      return [realpathSync(root)];
    } catch {
      return [];
    }
  })()] : [];
  const ours = (p) => !roots.length || !p.startsWith('/') || roots.some((r) => p === r || p.startsWith(`${r}/`));
  return bashWrites(command).some((w) => w.path && namesGuardConfig(w.path) && ours(posix.normalize(w.path)));
};

// What a read-only agent's command writes, for the denial message.
function describeWrites(command) {
  const writes = bashWrites(command).filter((w) => !(w.path && /^(?:\/dev\/|\/tmp\/|\/private\/(?:tmp|var\/folders)\/)/.test(w.path)));
  const named = [...new Set(writes.filter((w) => w.path).map((w) => w.path))].slice(0, 3);
  return named.length ? named.join(', ') : [...new Set(writes.map((w) => (w.kind === 'tree' ? 'working-tree files' : `the git ${w.kind}`)))].join(', ');
}

function feUninstallApply(command) {
  return simpleCommands(stripHeredocs(command)).some((simple) => simple.includes(feCliPath()) && /\suninstall(\s|$)/.test(simple) && !/--dry-run/.test(simple));
}

const STRICT = { off: 0, warn: 1, block: 2 };

// Outside delivery work the profile stays editable, but not into an invalid file (every
// fe-delivery rule would stop) or into looser comment settings; the manifest is fe install's.
function guardConfigEdit(ctx, rel, input) {
  if (rel === '.fe-delivery/install-manifest.json') return 'the install manifest is written only by `fe install` and `fe uninstall`';
  let current = '';
  try {
    current = readFileSync(join(ctx.root, rel), 'utf8');
  } catch {
    current = '';
  }
  const next = simulateEditLoose(current, input.tool_name, input.tool_input);
  if (next === null) return 'this edit\'s old_string is not in .fe-delivery/profile.json as written: read the file and use its exact text';
  let data;
  try {
    data = JSON.parse(next);
  } catch {
    return 'this edit leaves .fe-delivery/profile.json as invalid JSON, which turns every fe-delivery rule off';
  }
  if (validateNamed('profile', data).length) return 'this edit leaves .fe-delivery/profile.json invalid against the schema, which turns every fe-delivery rule off';
  let before = ctx.profile || {};
  try {
    before = JSON.parse(current);
  } catch {
    // A profile that is missing or broken on disk: compare with the one in effect.
  }
  const looser = STRICT[commentsLevel(data)] < STRICT[commentsLevel(before)]
    || (data.comments?.ignore || []).some((g) => !(before.comments?.ignore || []).includes(g));
  return looser ? 'loosening comments.enforce or adding comments.ignore globs is the user\'s call: ask them to edit the profile by hand' : null;
}

// ---------- G11 ----------
export function commentViolation(ctx, r, rel, input) {
  const level = commentsLevel(ctx.profile);
  if (level === 'off' || isArtifactPath(rel) || commentsIgnored(ctx.profile, rel)) return null;
  const added = commentsAddedByEdit(ctx.root, rel, input.tool_name, input.tool_input);
  if (!added.length) return null;
  const flagged = flaggedInEdit(ctx, rel, added, r?.state?.base_sha || 'HEAD');
  if (!flagged.length) return null;
  if (level === 'block' && flagged.some((u) => u.hits.some(isContextHit))) {
    return deny(ctx, r?.runId, 'G11', `this edit adds comment(s) that record context: ${describeComments(flagged)}. ${adviceFor(flagged)} ${G11_RULE}`);
  }
  if (r) appendEvent(ctx.key, r.runId, { type: 'comment-advice', path: rel, count: flagged.length });
  else appendOutsideEvent(ctx.key, { type: 'comment-advice', count: flagged.length });
  return addContext('PreToolUse', `fe-delivery [G11]: this edit adds ${flagged.length} comment(s) to rewrite or delete: ${describeComments(flagged)}. ${adviceFor(flagged)}`);
}

// ---------- entry ----------
// fe-delivery is installed but its profile is missing or invalid: the other rules have nothing
// to read, but the hook zone stays closed, G8 keeps the profile from coming back looser than
// the one committed at HEAD (or the defaults), and G11 applies the stricter of its default
// level and the committed profile.
function withoutProfile(input, ctx) {
  const tool = input.tool_name;
  if (tool === 'Bash') {
    const cmd = String(input.tool_input?.command || '');
    if (touchesHookZone(cmd)) return deny(ctx, null, 'G5', 'the hook-only state directory is off limits');
    return writesGuardConfig(cmd, ctx.root) ? deny(ctx, null, 'G8', G8_BASH_IDLE_REASON) : null;
  }
  if (!EDIT_TOOLS.has(tool)) return null;
  if (inHookZone(editTarget(input))) return denyTool('[G5] the hook-only state directory is off limits');
  const rel = guardRel(ctx.root, editTarget(input));
  if (!rel) return null;
  if (GUARD_CONFIG.has(rel)) {
    const why = guardConfigEdit({ ...ctx, profile: committedProfile(ctx.root, ctx.key) || {} }, rel, input);
    return why ? deny(ctx, null, 'G8', why) : null;
  }
  const v = commentViolation({ ...ctx, profile: withCommittedComments(ctx.root, {}, ctx.key) }, null, rel, input);
  if (!denied(v)) return v;
  return denyTool(`${v.hookSpecificOutput.permissionDecisionReason.replace(/^fe-delivery: /, '')} (.fe-delivery/profile.json is missing or invalid, so the other fe-delivery rules are off; tell the user)`);
}

export function onPreToolUse(input, ctx) {
  if (ctx && !ctx.profile) return withoutProfile(input, ctx);
  if (!ctx?.profile) return null;
  const tool = input.tool_name;
  const ti = input.tool_input || {};
  const agent = normalizeAgentType(input.agent_type);
  const r = ctx.activeRunId ? loadRun(ctx) : null;
  const runId = r?.runId || null;

  // Delivery work: an active run, or a prompt in this session that referenced Jira/Figma.
  const delivering = () => Boolean(r) || Boolean(readJson(sessionMarkerFile(input.session_id)));

  if (tool === 'Bash') {
    const v = bashViolation(ti.command);
    if (v) return deny(ctx, runId, 'G5', v);
    if (writesGuardConfig(ti.command, ctx.root)) return delivering() ? deny(ctx, runId, 'G8', G8_BASH_REASON) : deny(ctx, null, 'G8', G8_BASH_IDLE_REASON);
    if (feUninstallApply(ti.command)) return deny(ctx, runId, 'G8', 'removing fe-delivery is the user\'s call: ask them to run `fe uninstall` themselves with the `!` prefix (`--dry-run` is fine)');
    const graph = r ? graphFirst(ctx, r, input, agent) : null;
    if (denied(graph)) return graph;
    if (READ_ONLY_AGENTS.has(agent) && writesOutsideScratch(ti.command)) {
      return deny(ctx, runId, 'SA', `${agent} is read-only and this command writes (${describeWrites(ti.command)}); any command that only reads is fine, and scratch files under /tmp are allowed`);
    }
    // The structural backstop: PostToolUse compares the tree with this stamp.
    if (r && READ_ONLY_AGENTS.has(agent)) saveStamp(ctx.key, input, ctx.root);
    if (r) recordGraphQueries(ctx, r, input, agent);
    return graph;
  }

  if (tool === 'Grep' || tool === 'Glob') return r ? graphFirst(ctx, r, input, agent) : null;

  if (tool === 'Agent' || tool === 'Task') return r ? reviewerGraph(ctx, r, input) : null;

  if (EDIT_TOOLS.has(tool)) {
    if (NO_EDIT_AGENTS.has(agent)) return deny(ctx, runId, 'SA', `${agent} may not edit files`);
    if (inHookZone(editTarget(input))) return deny(ctx, runId, 'G5', 'the hook-only state directory is off limits');
    const rel = guardRel(ctx.root, editTarget(input));
    if (!rel) return null;
    if (GUARD_CONFIG.has(rel) && delivering()) return deny(ctx, runId, 'G8', G8_REASON);
    if (GUARD_CONFIG.has(rel)) {
      const why = guardConfigEdit(ctx, rel, input);
      if (why) return deny(ctx, null, 'G8', why);
    }
    if (!r) {
      const marker = readJson(sessionMarkerFile(input.session_id));
      if (marker) return deny(ctx, null, 'G0', 'start a delivery run first (fe-deliver skill → `fe run start`)');
      return commentViolation(ctx, null, rel, input);
    }
    const shadow = stopAfter(ctx, r);
    if (shadow.value === 'plan' && !isArtifactPath(rel)) {
      return deny(ctx, runId, 'G7', `this run stops after planning (${shadow.source}), so product source such as ${rel} may not change; write the plan and report instead`);
    }
    const v = editViolation(ctx, r, rel);
    return v ? deny(ctx, runId, v.rule, v.reason) : commentViolation(ctx, r, rel, input);
  }

  if (tool === 'Skill') {
    const skill = skillName(ti);
    if (!skill.startsWith('speckit-')) return null;
    if (!r) {
      const marker = readJson(sessionMarkerFile(input.session_id));
      if (marker) return deny(ctx, null, 'G0', 'start a delivery run first (fe-deliver skill → `fe run start`)');
      return null;
    }
    const shadow = stopAfter(ctx, r);
    if (shadow.value === 'plan' && IMPLEMENT_SKILLS.has(skill)) {
      return deny(ctx, runId, 'G7', `${skill}: this run stops after planning (${shadow.source}); report the plan instead of implementing`);
    }
    const v = skillViolation(ctx, r, skill);
    return v ? deny(ctx, runId, 'G1', `${skill}: ${v}`) : null;
  }

  if (tool === 'AskUserQuestion') {
    const v = askViolation(ti, runId);
    if (v) return deny(ctx, runId, 'G6', v);
    // When a person was asked, for the time spent waiting on gates.
    for (const q of gateQuestions(ti)) appendEvent(ctx.key, runId, { type: 'gate-asked', gate: q.question.match(GATE_MARKER_RE)?.[2] || null });
    return null;
  }

  if (typeof tool === 'string' && tool.startsWith('mcp__') && NO_EDIT_AGENTS.has(agent) && isMcpWrite(tool)) {
    return deny(ctx, runId, 'SA', `${agent} may not call write tools (${tool})`);
  }
  if (r && typeof tool === 'string' && tool.startsWith('mcp__')) recordGraphQueries(ctx, r, input, agent);
  return null;
}

function denied(out) {
  return out?.hookSpecificOutput?.permissionDecision === 'deny';
}

// Words of an MCP tool name that change something: `transitionJiraIssue`, `jira_add_comment`,
// `slack_send_message`, `trash_file`, `weave_upload_asset`.
const MCP_WRITE_WORDS = new Set([
  'create', 'edit', 'update', 'transition', 'add', 'delete', 'remove', 'assign', 'move', 'set', 'send', 'upload', 'generate', 'post',
  'put', 'patch', 'merge', 'publish', 'write', 'trash', 'share', 'archive', 'rename', 'copy', 'comment', 'reply', 'approve', 'reject',
  'close', 'reopen', 'submit', 'invite', 'run', 'execute', 'apply', 'import', 'sync', 'push', 'schedule', 'cancel', 'complete', 'certify',
  'uncertify', 'enable', 'disable', 'mark', 'use', 'unshare', 'link', 'unlink', 'restore', 'revoke', 'grant', 'install',
]);
// The first word of a tool name found in either list decides: `get_create_meta`, `pull_request_read`
// and `weave_get_tool_run_output` read; `jira_add_comment` writes.
const MCP_READ_WORDS = new Set(['get', 'list', 'search', 'read', 'fetch', 'lookup', 'query', 'find', 'describe', 'download', 'export', 'view', 'show', 'whoami', 'check', 'count', 'diagnose']);
// Verb-named tools that only read: Figma's create_session opens the session its read tools need.
const MCP_READ_TOOLS = new Set(['create_session']);
// A browser the plugin's checks drive on this machine (a fresh profile on the dev server):
// clicking, filling or uploading into a page changes nothing outside it. Browsers signed in as
// the user (Claude in Chrome, the built-in browser) are not in this list.
const LOCAL_BROWSER_SERVER = /chrome-devtools|playwright|puppeteer/i;
const SIGNED_IN_SERVER = /claude-in-chrome|Claude_Browser|computer-use|remote-devices/i;

// An MCP tool that changes something outside this machine (Jira, Figma, Slack, Drive, …).
export function isMcpWrite(toolName) {
  const parts = String(toolName).split('__');
  const name = parts[parts.length - 1] || '';
  const server = parts.slice(0, -1).join('__');
  if (MCP_READ_TOOLS.has(name) || LOCAL_BROWSER_SERVER.test(server)) return false;
  // A browser or desktop signed in as the user: anything beyond looking acts as the user.
  if (SIGNED_IN_SERVER.test(server)) return !/^(?:get|read|list|find|tabs_context|take_screenshot|screenshot)/i.test(name);
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[_\-\s]+/).filter(Boolean);
  const decisive = words.find((w) => MCP_READ_WORDS.has(w) || MCP_WRITE_WORDS.has(w));
  return Boolean(decisive) && MCP_WRITE_WORDS.has(decisive);
}
