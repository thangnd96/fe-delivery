// Run-level helpers shared by hooks and the fe CLI.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import {
  adviceFor, commentBaseline, commentsLevel, describeComments, withCommittedComments,
} from './comments.mjs';
import { PROFILE_PATH } from './context.mjs';
import { budgetExceeded, computeDiff, observedRiskCategories } from './diff.mjs';
import { missingGates, requiredGates } from './gates.mjs';
import { head, statusPaths } from './git.mjs';
import { pluginVersion } from './paths.mjs';
import { agentFiles, hookFiles, readJson, writeJson } from './state.mjs';

export function profileDigest(root) {
  try {
    return createHash('sha256').update(readFileSync(join(root, PROFILE_PATH))).digest('hex');
  } catch {
    return null;
  }
}

// An active run is held to the profile frozen when it started. Editing, corrupting or
// deleting .fe-delivery/profile.json mid-run cannot loosen its checks, budgets, risk globs
// or rollout mode. Applied by the hook entry point and by the fe CLI.
export function applyRunProfile(ctx) {
  if (!ctx) return ctx;
  const state = ctx.activeRunId ? readJson(hookFiles(ctx.key, ctx.activeRunId).state) : null;
  if (state?.profile) {
    ctx.liveProfile = ctx.profile;
    ctx.profile = state.profile;
    ctx.profileChanged = profileDigest(ctx.root) !== state.profile_sha256;
  }
  ctx.profile = withCommittedComments(ctx.root, ctx.profile, ctx.key);
  return ctx;
}

// Shadow runs stop after planning: from the profile (rollout ring 1), from the user's
// [stop-after:plan] token, or from `fe run start --stop-after plan`. Only hooks record it.
export function stopAfter(ctx, r) {
  if (ctx?.profile?.rollout?.mode === 'shadow') return { value: 'plan', source: 'profile rollout.mode = shadow' };
  if (r?.state?.stop_after === 'plan') return { value: 'plan', source: r.state.stop_after_source || 'run' };
  return { value: null, source: null };
}

export function loadRun(ctx, runId = ctx.activeRunId) {
  if (!runId) return null;
  const a = agentFiles(ctx.key, runId);
  const h = hookFiles(ctx.key, runId);
  return {
    runId,
    a,
    h,
    run: readJson(a.run),
    intake: readJson(a.intake),
    classification: readJson(a.classification),
    claims: readJson(a.claims, []),
    graph: readJson(a.graph, { refreshes: [], warnings: [] }),
    state: readJson(h.state),
    diff: readJson(h.diff),
    evidence: readJson(h.evidence, []),
    approvals: readJson(h.approvals, []),
  };
}

export function initHookState(ctx, runId, sessionId, extra = {}) {
  const h = hookFiles(ctx.key, runId);
  const state = {
    run_id: runId,
    worktree: ctx.root,
    base_sha: head(ctx.root),
    initial_dirty: statusPaths(ctx.root),
    initial_comments: null,
    started_at: new Date().toISOString(),
    plugin_version: pluginVersion(),
    session_id: sessionId || null,
    stop_after: extra.stop_after || null,
    stop_after_source: extra.stop_after_source || null,
    profile: ctx.profile,
    profile_sha256: profileDigest(ctx.root),
  };
  if (commentsLevel(ctx.profile) !== 'off') state.initial_comments = commentBaseline(ctx.root, state.initial_dirty);
  writeJson(h.state, state);
  return state;
}

export function refreshDiff(ctx, runId) {
  const h = hookFiles(ctx.key, runId);
  const state = readJson(h.state);
  if (!state?.base_sha) return null;
  const diff = computeDiff(ctx.root, state.base_sha, ctx.profile, state.initial_dirty || [], { repoKey: ctx.key, commentBaseline: state.initial_comments });
  const prev = readJson(h.diff);
  const changed = !prev || prev.fingerprint !== diff.fingerprint;
  diff.last_edit_at = changed ? new Date().toISOString() : prev.last_edit_at;
  // When the run first changed product source, for the time-by-phase statistics.
  diff.first_edit_at = prev?.first_edit_at || (diff.total_files > 0 && changed ? diff.last_edit_at : null);
  writeJson(h.diff, diff);
  return diff;
}

export function featureDir(root) {
  const fj = readJson(join(root, '.specify', 'feature.json'));
  const dir = fj?.feature_directory;
  if (!dir) return null;
  return isAbsolute(dir) ? dir : join(root, dir);
}

export function artifactExists(root, name) {
  const dir = featureDir(root);
  return Boolean(dir && existsSync(join(dir, name)));
}

export function flagCategories(classification) {
  return (classification?.risk_flags || []).map((f) => f.category);
}

export function gatesFor(ctx, r) {
  const c = r.classification;
  if (!c) return { required: [], missing: [] };
  const observed = observedRiskCategories(r.diff);
  const required = requiredGates({
    tier: c.tier,
    flags: flagCategories(c),
    observedRisk: observed,
    belowFloor: Boolean(c.override?.below_floor),
  });
  return { required, missing: missingGates(required, r.h.approvals) };
}

export const after = (iso, ref) => Boolean(iso) && Date.parse(iso) >= Date.parse(ref);

const stoppedForTime = (e) => /\(fe: stopped after \d+ s;/.test(e?.output_excerpt || '');

function uiMissing(checks, auto, claim) {
  if (claim?.status === 'fail') return 'an L2 UI check that does not fail (the fe-verifier found a problem: fix the UI, then record the check again)';
  if (auto && stoppedForTime(auto)) return `a passing "ui_smoke" (the latest run was stopped for running too long: make the command exit on its own, no watch or interactive mode, then run \`fe run end\` again)`;
  if (auto) return `a passing "ui_smoke" (the latest run failed with exit ${auto.exit_code ?? '?'}; fix the UI, then run \`fe run end\` again; if the environment failed, not the UI, a fe-verifier pass also counts)`;
  if (checks.ui_smoke) return 'fresh evidence for "ui_smoke" (`fe run end` runs it), or an L2 result from the fe-verifier';
  return 'L2 UI check result (`fe evidence add --level L2 ...`, or not_verified with a reason)';
}

// Everything that must hold before a run with changes may end (Stop gate and `fe run end`).
// The report is not one of them: the hook writes it when the run asks to end.
export function endConditions(ctx, r) {
  const missing = [];
  const diff = r.diff;
  if (!diff || diff.total_files === 0) return missing;
  if (stopAfter(ctx, r).value === 'plan') {
    const paths = diff.files.map((f) => f.path);
    const shown = paths.slice(0, 10).join(', ') + (paths.length > 10 ? `, … (${paths.length} files)` : '');
    missing.push(`revert the product-source changes (${shown}): this run stops after planning and must not change product source`);
    return missing;
  }
  const lastEdit = diff.last_edit_at;
  if (!r.classification) missing.push('classification (run `fe classify`)');
  const { missing: gates } = gatesFor(ctx, r);
  for (const g of gates) missing.push(`human approval for gate "${g}"`);
  const checks = ctx.profile?.checks || {};
  const required = [];
  for (const kind of ['typecheck', 'lint', 'build', 'test']) if (checks[kind]) required.push(kind);
  for (const kind of required) {
    // The latest check after the last edit must pass; a recorded failure is evidence of a failure.
    const fresh = r.evidence.filter((e) => e.kind === kind && after(e.finished_at, lastEdit));
    const latest = fresh[fresh.length - 1];
    if (!latest) missing.push(`fresh evidence for "${kind}" (\`fe run end\` runs it)`);
    else if (latest.status !== 'pass') {
      missing.push(stoppedForTime(latest)
        ? `a passing "${kind}" (the latest run was stopped for running too long: make the check exit on its own, or raise checks_timeout_seconds by hand)`
        : `a passing "${kind}" (the latest run failed with exit ${latest.exit_code ?? '?'}; fix it, then run \`fe verify\` or \`fe run end\` again)`);
    }
  }
  if (diff.ui_changed) {
    const claim = r.claims.filter((c) => c.level === 'L2' && after(c.at, lastEdit)).pop();
    // With checks.ui_smoke the L2 result is measured: `fe run end` runs it. A fe-verifier fail always
    // blocks; a failed ui_smoke is overridden only by a fe-verifier pass (its environment may be at
    // fault), never by not_verified.
    const auto = checks.ui_smoke ? r.evidence.filter((e) => e.kind === 'ui_smoke' && after(e.finished_at, lastEdit)).pop() : null;
    // With ui_smoke configured, only a measured pass or a fe-verifier pass settles L2:
    // not_verified cannot stand in for a check the repository can run.
    const ok = claim?.status === 'fail' ? false
      : checks.ui_smoke ? auto?.status === 'pass' || claim?.status === 'pass'
        : Boolean(claim);
    if (!ok) missing.push(uiMissing(checks, auto, claim));
  }
  const budget = budgetExceeded(ctx.profile, r.classification?.tier, diff);
  if (budget) missing.push(`re-classification (diff budget exceeded: ${budget})`);
  const context = commentsLevel(ctx.profile) === 'block' ? diff.comments?.context || [] : [];
  if (context.length) {
    missing.push(`[G11] delete or rewrite the ${diff.comments.context_count} comment(s) this run added that record context: ${describeComments(context)}. ${adviceFor(context)}`);
  }
  return missing;
}

export function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
