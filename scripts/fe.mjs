#!/usr/bin/env node
// fe — the CLI the fe-deliver conductor runs (inside the Bash sandbox). It writes only the
// agent zone (~/.fe-delivery/agent) and prints FE_* trailers that hooks turn into hook-zone state.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { repoContext } from './lib/context.mjs';
import { budgetExceeded, computeDiff } from './lib/diff.mjs';
import { gateMarker, GATE_IDS, maxTier, requiredGates, tierRank } from './lib/gates.mjs';
import { commonDir, head, toplevel } from './lib/git.mjs';
import { riskCategories } from './lib/glob.mjs';
import { blastRadius, loadGraph } from './lib/graph.mjs';
import { graphFreshness, graphFile, lockHolder, readStamp, short } from './lib/freshness.mjs';
import {
  activeRunsFor, applyUninstall, ignoredBy, install, legacyWorktreeLine, legacyWorktreeNotice, MANIFEST, planUninstall, readManifest,
} from './lib/install.mjs';
import { atlassianReminder, atlassianV1InProject } from './lib/mcp.mjs';
import { feCliPath, pluginRoot, repoKey, zones } from './lib/paths.mjs';
import {
  describeGitHooks, describeRefresh, enforceLevel, ensureGraph, gitHooksState, installGitHooks, recordGraphWarnings, uninstallGitHooks,
} from './lib/pilothify.mjs';
import { graphSummary, writeReport } from './lib/report.mjs';
import { SUMMARY_DIR, inPeriod, localRecords, outsideEvents, statsMarkdown, summarize, teamRecords } from './lib/stats.mjs';
import { suggestProfile } from './lib/suggest.mjs';
import { after, applyRunProfile, endConditions, gatesFor, loadRun, stopAfter } from './lib/run.mjs';
import { validateNamed } from './lib/schema.mjs';
import { agentFiles, readEvents, readJson, writeJson } from './lib/state.mjs';
import { trailer } from './lib/trailers.mjs';

const HELP = `fe — fe-delivery CLI
  run start --jira KEY[,KEY] [--figma URL]... [--intent feature|bug|refactor|chore|documentation] [--stop-after plan]
  run status [--json]
  run end
  intake save <file.json|->
  classify <file.json|-> [--checkpoint C1|C2|C3]
  gate question <spec|plan|override|assessment> [--summary "text"]
  verify [--levels L0,L1]
  evidence add --level L2|L3 --kind ui_smoke|visual_compare --status pass|fail|not_verified|not_run [--reason "..."] [--viewport name] [--artifact path]...
  report [--run <id>]
  graph ensure [--full]
  graph status [--json]
  git-hooks install|uninstall|status
  profile check
  profile suggest [--write <file>]
  stats [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--all | --team] [--json]
  doctor
  install --profile <file.json|-> [--speckit-installed-by-setup]
  uninstall [--dry-run] [--json] [--allow-dirty] [--force-runs] [--speckit] [--machine-state]`;

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      const value = next === undefined || next.startsWith('--') ? true : (i += 1, next);
      if (out[key] === undefined) out[key] = value;
      else out[key] = [].concat(out[key], value);
    } else {
      out._.push(a);
    }
  }
  return out;
}

function fail(msg, code = 1) {
  process.stderr.write(`fe: ${msg}\n`);
  process.exit(code);
}

function ctxOrFail() {
  const ctx = applyRunProfile(repoContext(process.cwd()));
  if (!ctx) fail('not inside a git repository with .fe-delivery/profile.json (run /fe-delivery:fe-setup)');
  if (!ctx.profile) fail(`invalid profile: ${ctx.profileErrors.join('; ')}`);
  return ctx;
}

function runOrFail(ctx) {
  if (!ctx.activeRunId) fail('no active run in this checkout (fe run start ...). If you just started one, the fe-delivery hooks may not be loaded.');
  return loadRun(ctx);
}

function readInput(src) {
  const text = !src || src === '-' ? readFileSync(0, 'utf8') : readFileSync(src, 'utf8');
  try {
    return JSON.parse(text);
  } catch (e) {
    return fail(`input is not valid JSON: ${e.message}`);
  }
}

function list(v) {
  if (v === undefined || v === true) return [];
  return [].concat(v).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
}

function git(cwd, a) {
  try {
    return execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

// ---------------- run ----------------
function runStart(o) {
  const ctx = ctxOrFail();
  const keys = list(o.jira);
  const figma = list(o.figma);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const runId = `${(keys[0] || 'run').replace(/[^A-Za-z0-9-]/g, '')}-${stamp}`;
  const a = agentFiles(ctx.key, runId);
  const run = {
    run_id: runId,
    worktree: ctx.root,
    branch: git(ctx.root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    jira_keys: keys,
    figma_urls: figma,
    intent: typeof o.intent === 'string' ? o.intent : 'feature',
    stop_after: o['stop-after'] === 'plan' ? 'plan' : null,
    created_at: new Date().toISOString(),
  };
  if (o['stop-after'] !== undefined && run.stop_after !== 'plan') fail('--stop-after accepts only "plan"');
  writeJson(a.run, run);
  console.log(`Run ${runId} created for ${keys.join(', ') || 'direct request'} in ${ctx.root}`);
  const shadow = run.stop_after === 'plan' || ctx.profile.rollout?.mode === 'shadow';
  if (shadow) console.log('Shadow run: it stops after planning (no product-source edits, no implementation skills).');
  // A full rebuild at the start of every run clears whatever incremental updates left behind,
  // and puts the checked-out branch (whatever happened since the last run) in the graph.
  const enforce = enforceLevel(ctx.profile);
  if (enforce !== 'off') {
    const rec = ensureGraph(ctx, { mode: 'full', checkpoint: 'run start', runId });
    console.log(describeRefresh(rec));
    if (!rec.ok) {
      console.log(enforce === 'block'
        ? 'graph: graph.enforce is "block", so `fe intake save` refuses until `fe graph ensure` succeeds.'
        : 'warning: the run continues without a fresh graph; fix pilothify (`fe doctor`) and run `fe graph ensure`.');
    }
  }
  console.log('Next: run the fe-intake subagent, then `fe intake save`, then `fe classify`.');
  console.log(trailer('RUN_STARTED', { run_id: runId, worktree: ctx.root, ...(run.stop_after ? { stop_after: run.stop_after } : {}) }));
}

function status(ctx, r) {
  const { required, missing } = gatesFor(ctx, r);
  const c = r.classification;
  const diff = r.diff || { total_files: 0, total_loc: 0 };
  const remaining = endConditions(ctx, r);
  const shadow = stopAfter(ctx, r);
  return {
    run_id: r.runId,
    hooks_registered: Boolean(r.state),
    stop_after: shadow.value,
    stop_after_source: shadow.source,
    profile_frozen: Boolean(r.state?.profile),
    profile_changed_on_disk: Boolean(ctx.profileChanged),
    jira_keys: r.run?.jira_keys || [],
    tier: c?.tier || null,
    tier_floor: c?.tier_floor || null,
    risk_flags: (c?.risk_flags || []).map((f) => f.category),
    blocking_questions: c?.blocking_questions || [],
    gates_required: required,
    gates_missing: missing,
    diff: { files: diff.total_files, loc: diff.total_loc, ui_changed: Boolean(diff.ui_changed), last_edit_at: diff.last_edit_at || null },
    budget_exceeded: c ? budgetExceeded(ctx.profile, c.tier, r.diff) : null,
    comments: diff.comments ? commentStatus(diff.comments) : null,
    evidence: r.evidence.map((e) => `${e.kind}:${e.status}@${e.finished_at}`),
    claims: r.claims.map((x) => `${x.level}/${x.kind}:${x.status}@${x.at}`),
    end_conditions_missing: remaining,
    graph: graphSummary(ctx, r),
  };
}

function commentStatus(comments) {
  const at = (f) => `${f.path}:${f.line ?? '?'}`;
  return {
    added: comments.added,
    context_count: comments.context_count,
    context: comments.context.slice(0, 100).map(at),
    repeats_count: comments.repeats_count ?? 0,
    repeats: (comments.repeats || []).slice(0, 100).map(at),
  };
}

function runStatus(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  const s = status(ctx, r);
  if (o.json) console.log(JSON.stringify(s, null, 2));
  else {
    for (const [k, v] of Object.entries(s)) console.log(`${k}: ${Array.isArray(v) ? v.join(', ') || '-' : typeof v === 'object' && v ? JSON.stringify(v) : v}`);
  }
}

// Checkpoints refresh the graph only when HEAD or the working tree moved since the last refresh
// (a matching stamp costs no pilothify call). They print a line when they did something.
function checkpointRefresh(ctx, checkpoint, runId = ctx.activeRunId) {
  if (enforceLevel(ctx.profile) === 'off') return null;
  const rec = ensureGraph(ctx, { mode: 'auto', checkpoint, runId });
  if (!rec.ok || rec.mode !== 'unchanged' || rec.waited_ms) console.log(describeRefresh(rec));
  return rec;
}

// The working-tree fingerprint the hooks use for "the last edit" (comment scan left out).
function treeState(ctx, r) {
  const state = r.state || {};
  if (!state.base_sha) return null;
  const d = computeDiff(ctx.root, state.base_sha, { ...ctx.profile, comments: { enforce: 'off' } }, state.initial_dirty || []);
  return { fingerprint: d.fingerprint, files: new Map(d.files.map((f) => [f.path, `${f.added}/${f.removed}`])) };
}

const CHECK_CONDITION = /^(?:fresh evidence for|a passing) "/;

// Runs the checks that have no passing result since the last edit, then asks to end: the hooks
// record that evidence, write the report, and end the run or list what is missing. When something
// other than a check is missing (a gate, the classification, the L2 result), no check runs: the
// run could not end anyway.
async function runEnd() {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  // The next task starts from a graph that matches this working tree.
  checkpointRefresh(ctx, 'run end', r.runId);
  const lastEdit = r.diff?.last_edit_at;
  const blocking = endConditions(ctx, r).filter((m) => !CHECK_CONDITION.test(m));
  if (blocking.length) {
    console.log(`Not running the checks: the run cannot end until these are done:\n- ${blocking.join('\n- ')}`);
  } else if (r.diff?.total_files && stopAfter(ctx, r).value !== 'plan') {
    // A check whose latest result since the last edit is not a pass runs again (as endConditions judges it).
    // ui_smoke runs only while L2 is still missing (a fe-verifier pass already settles it).
    const l2Missing = r.diff.ui_changed && endConditions(ctx, r).some((m) => /"ui_smoke"/.test(m));
    const stale = checkPlan(ctx.profile, l2Missing ? ['L0', 'L1', 'L2'] : ['L0', 'L1'])
      .filter(([, kind]) => r.evidence.filter((e) => e.kind === kind && after(e.finished_at, lastEdit)).pop()?.status !== 'pass');
    if (stale.length) {
      console.log(`Running the checks without a passing result since the last edit: ${stale.map(([, kind]) => kind).join(', ')}.`);
      const before = treeState(ctx, r);
      await runChecks(ctx, r, stale);
      const now = treeState(ctx, r);
      if (before && now && before.fingerprint !== now.fingerprint) {
        const touched = [...new Set([...before.files.keys(), ...now.files.keys()])].filter((p) => before.files.get(p) !== now.files.get(p));
        console.log(`Warning: the checks changed the working tree${touched.length ? ` (${touched.slice(0, 10).join(', ')})` : ''}. The hooks count that as an edit, so these results are older than it; ignore the output in .gitignore or make the check not write.`);
      }
    }
  }
  console.log(`Requesting end of run ${r.runId}. The hooks record the evidence above, write the report (${r.a.report}), and end the run or list what is missing.`);
  console.log(trailer('RUN_END_REQUEST', { run_id: r.runId }));
}

// ---------------- intake / classify ----------------
// The graph step of an intake: a refreshed graph, queries recorded with their exit codes, a grep
// fallback for every query that exited 4, and queries the hooks actually saw run.
function intakeGraphProblems(ctx, r, data, rec) {
  const problems = [];
  if (rec && !rec.ok) problems.push(`the graph could not be refreshed: ${rec.error}`);
  if (!(r.graph?.refreshes || []).some((x) => x.ok)) {
    problems.push('this run has no successful graph refresh (`fe run start` does one; otherwise run `fe graph ensure`)');
  }
  const queries = Array.isArray(data.codebase?.queries) ? data.codebase.queries : [];
  if (!queries.length) {
    problems.push('codebase.queries is empty: query the graph before reading code (`pilothify query "<CodeIdentifiers>" --budget 2000`, `pilothify explain "<Name>"`) and record each query with its exit code');
  }
  for (const q of queries) {
    if (q.exit_code === 4 && !q.fallback) {
      problems.push(`query "${q.question}" exited 4 but no grep fallback is recorded; add "fallback": {"tool": "grep", "pattern": "..."} to that query`);
    }
  }
  if (queries.length && r.state) {
    const seen = readEvents(ctx.key, r.runId).filter((e) => e.type === 'graph-query').length;
    if (!seen) {
      problems.push(`the intake lists ${queries.length} graph ${queries.length === 1 ? 'query' : 'queries'}, but no pilothify query was run in this run (the hooks saw none)`);
    }
  }
  return problems;
}

function intakeSave(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  const data = readInput(o._[2]);
  data.run_id = r.runId;
  const errors = validateNamed('intake', data);
  if (errors.length) fail(`intake does not match intake.schema.json:\n- ${errors.join('\n- ')}`);
  const enforce = enforceLevel(ctx.profile);
  if (enforce !== 'off') {
    const rec = checkpointRefresh(ctx, 'intake', r.runId);
    const problems = intakeGraphProblems(ctx, loadRun(ctx, r.runId), data, rec);
    if (problems.length && enforce === 'block') {
      fail(`intake not saved (graph.enforce = block); query the graph first, then grep only after a query exits 4:\n- ${problems.join('\n- ')}`);
    }
    for (const p of problems) console.log(`warning: ${p}`);
    recordGraphWarnings(ctx.key, r.runId, 'intake', problems);
  }
  // When the intake was first saved, for the time-by-phase statistics.
  writeJson(r.a.intake, { ...data, first_saved_at: readJson(r.a.intake, {})?.first_saved_at || new Date().toISOString() });
  const blocking = (data.open_questions || []).filter((q) => q.blocking).length;
  console.log(`Intake saved (${data.requirements.length} requirements, ${blocking} blocking questions, ${data.instructions_found_not_followed.length} instructions ignored).`);
}

function floorFromFiles(profile, count) {
  const t = profile.tiers || {};
  if (count <= (t.trivial?.max_files ?? 3)) return 'trivial';
  if (count <= (t.small?.max_files ?? 8)) return 'small';
  if (count <= (t.medium?.max_files ?? 25)) return 'medium';
  return 'large';
}

function classify(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  const input = readInput(o._[1]);
  const predicted = input.predicted_files || [];
  const flags = new Map();
  for (const f of input.risk_flags || []) flags.set(f.category, { ...f, source: f.source || 'jira_link' });
  for (const file of predicted) {
    for (const category of riskCategories(ctx.profile.risk?.globs, file)) {
      const f = flags.get(category) || { category, source: 'glob', matched_paths: [] };
      f.matched_paths = [...new Set([...(f.matched_paths || []), file])];
      if (!f.source) f.source = 'glob';
      flags.set(category, f);
    }
  }
  const previous = r.classification;
  const checkpoint = typeof o.checkpoint === 'string' ? o.checkpoint : previous ? 'C2' : 'C1';
  const enforce = enforceLevel(ctx.profile);
  if (enforce === 'block' && !r.intake) {
    fail('save the intake first (`fe intake save`): with graph.enforce = block a run is classified only after an intake that queried the graph');
  }
  // The blast radius reads the graph: wait for a running rebuild, and bring the graph up to the
  // working tree (at C3 that includes the code written so far).
  const rec = checkpointRefresh(ctx, checkpoint, r.runId);
  if (rec && !rec.ok) recordGraphWarnings(ctx.key, r.runId, checkpoint, [`blast radius read a graph that could not be refreshed: ${rec.error}`]);
  let blast = null;
  const br = ctx.profile.risk?.blast_radius;
  const graph = br ? loadGraph(ctx.root) : null;
  if (graph && predicted.length) {
    blast = blastRadius(ctx.root, graph, predicted, br.depth || 2);
    blast.threshold = br.affected_threshold;
    blast.exceeded = blast.dependent_files >= br.affected_threshold || (br.cross_package && blast.cross_package);
    if (blast.exceeded) {
      flags.set('blast_radius', {
        category: 'blast_radius',
        source: 'graph',
        detail: `${blast.dependent_files} dependent files; packages ${blast.packages.join(', ')}`,
      });
    }
    delete blast.dependents;
    delete blast.cross_package;
  }
  const isBug = input.task_type === 'bug';
  const floor = isBug ? 'bug' : floorFromFiles(ctx.profile, predicted.length);
  const modelTier = isBug ? 'bug' : input.model_tier || floor;
  let tier = isBug ? 'bug' : maxTier(modelTier, floor);
  const override = input.override ? { ...input.override } : undefined;
  if (override?.requested_tier && !isBug) {
    tier = override.requested_tier;
    override.below_floor = tierRank(tier) < tierRank(floor);
  }
  const record = {
    run_id: r.runId,
    task_type: input.task_type || 'feature',
    sources: { jira_keys: r.run?.jira_keys || [], figma_urls: r.run?.figma_urls || [] },
    checkpoint,
    size: input.size,
    model_tier: modelTier,
    tier_floor: floor,
    tier,
    floor_reasons: [`${predicted.length} predicted files`],
    risk_flags: [...flags.values()],
    blocking_questions: input.blocking_questions || [],
    predicted_files: predicted,
    history: [...(previous?.history || []), { checkpoint, tier, reason: input.reason || '', at: new Date().toISOString() }],
  };
  if (blast) {
    blast.graph_built_at_commit = blast.graph_built_at_commit || null;
    record.blast_radius = blast;
  }
  record.graph = rec
    ? { refresh: rec.mode, fresh: Boolean(rec.ok), head: rec.head || null }
    : { refresh: 'off', fresh: null, head: null };
  if (override) record.override = override;
  const errors = validateNamed('classification', record);
  if (errors.length) fail(`classification does not match classification.schema.json:\n- ${errors.join('\n- ')}`);
  writeJson(r.a.classification, record);
  const gates = requiredGates({ tier, flags: record.risk_flags.map((f) => f.category), belowFloor: Boolean(override?.below_floor) });
  console.log(`Tier ${tier} (model ${modelTier}, floor ${floor}). Flags: ${record.risk_flags.map((f) => f.category).join(', ') || 'none'}.`);
  console.log(`Gates required: ${gates.join(', ') || 'none'}. Blocking questions: ${record.blocking_questions.length}.`);
  if (!graph && br) console.log(`No pilothify graph at ${graphFile(ctx.root)}; blast radius not computed (run \`fe graph ensure\`).`);
}

// ---------------- gates ----------------
function gateQuestion(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  const gate = o._[2];
  if (!GATE_IDS.includes(gate)) fail(`unknown gate "${gate}" (${GATE_IDS.join(', ')})`);
  const summary = typeof o.summary === 'string' ? o.summary : `Approve the ${gate} for ${(r.run?.jira_keys || []).join(', ') || r.runId}?`;
  const payload = {
    questions: [{
      question: `${gateMarker(r.runId, gate)} ${summary}`,
      header: `${gate} gate`.slice(0, 12),
      multiSelect: false,
      options: [
        { label: 'Approve', description: `Continue past the ${gate} gate.` },
        { label: 'Reject', description: 'Stop here; I will give feedback.' },
      ],
    }],
  };
  console.log(JSON.stringify(payload, null, 2));
}

// ---------------- verify / evidence ----------------
// The profile checks of `levels`, as [level, kind, command].
function checkPlan(profile, levels) {
  const checks = profile.checks || {};
  const plan = [];
  if (levels.includes('L0')) for (const k of ['typecheck', 'lint', 'build']) if (checks[k]) plan.push(['L0', k, checks[k]]);
  if (levels.includes('L1') && checks.test) plan.push(['L1', 'test', checks.test]);
  if (levels.includes('L2') && checks.ui_smoke) plan.push(['L2', 'ui_smoke', checks.ui_smoke]);
  return plan;
}

// Runs each check and prints its evidence trailer, which the hooks record.
// A check that never exits (a watch mode, an interactive runner) fails after this long
// (profile checks_timeout_seconds), and one fe call runs checks for at most CALL_BUDGET_S, so it
// fits in a 10-minute Bash call: a check the budget cannot fit is left for the next call.
const CHECK_TIMEOUT_S = 540;
const CALL_BUDGET_S = Number(process.env.FE_CHECKS_CALL_BUDGET_S) > 0 ? Number(process.env.FE_CHECKS_CALL_BUDGET_S) : 560;

// Runs one check in its own process group; on timeout the whole group (dev server, browsers) is
// killed, and whatever the check left running in the background is stopped when it exits.
function runCheck(command, cwd, limitMs) {
  return new Promise((done) => {
    let out = '';
    const keep = (d) => {
      out += d;
      if (out.length > 4_000_000) out = out.slice(-2_000_000);
    };
    const child = spawn(command, { cwd, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    const group = (signal) => {
      try {
        process.kill(process.platform === 'win32' ? child.pid : -child.pid, signal);
      } catch {
        // already gone
      }
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      group('SIGKILL');
    }, limitMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      done({ code: 1, output: `${out}${e.message}`, timedOut: false });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      group('SIGTERM');
      child.stdout.destroy();
      child.stderr.destroy();
      done({ code: typeof code === 'number' && !timedOut ? code : 1, output: out, timedOut });
    });
  });
}

// Runs each check and prints its evidence trailer, which the hooks record.
async function runChecks(ctx, r, plan) {
  const limit = Number(ctx.profile.checks_timeout_seconds) > 0 ? Number(ctx.profile.checks_timeout_seconds) : CHECK_TIMEOUT_S;
  const deadline = Date.now() + CALL_BUDGET_S * 1000;
  for (const [level, kind, command] of plan) {
    const left = deadline - Date.now();
    if (left < 5000) {
      console.log(`[${level}] ${kind}: not run (this call used its ${CALL_BUDGET_S} s; run \`fe verify --levels ${level}\` or \`fe run end\` again)`);
      continue;
    }
    const allowed = Math.min(limit * 1000, left);
    const started = new Date().toISOString();
    const res = await runCheck(command, ctx.root, allowed);
    const finished = new Date().toISOString();
    const output = `${res.output}${res.timedOut ? `\n(fe: stopped after ${Math.round(allowed / 1000)} s; a check must exit on its own, not watch or wait for input)` : ''}`;
    console.log(`[${level}] ${kind}: ${res.code === 0 ? 'pass' : 'FAIL'} (${command}, exit ${res.code}${res.timedOut ? ', timed out' : ''})`);
    if (res.code !== 0) console.log(output.split('\n').slice(-30).join('\n'));
    console.log(trailer('EVIDENCE', {
      run_id: r.runId,
      level,
      kind,
      command,
      exit_code: res.code,
      status: res.code === 0 ? 'pass' : 'fail',
      git_sha: head(ctx.root) || 'unknown',
      started_at: started,
      finished_at: finished,
      output_excerpt: output.slice(-1500),
    }));
  }
}

async function verify(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  // The graph takes in the code written so far, for the fe-reviewer's `pilothify affected`.
  checkpointRefresh(ctx, 'verify', r.runId);
  const levels = list(o.levels).length ? list(o.levels) : ['L0', 'L1'];
  const plan = checkPlan(ctx.profile, levels);
  if (plan.length === 0) console.log('No checks configured for the requested levels.');
  await runChecks(ctx, r, plan);
}

function evidenceAdd(o) {
  const ctx = ctxOrFail();
  const r = runOrFail(ctx);
  const claim = {
    level: o.level,
    kind: o.kind,
    status: o.status,
    reason: typeof o.reason === 'string' ? o.reason : undefined,
    viewport: typeof o.viewport === 'string' ? o.viewport : undefined,
    artifacts: list(o.artifact),
    at: new Date().toISOString(),
  };
  Object.keys(claim).forEach((k) => claim[k] === undefined && delete claim[k]);
  const errors = validateNamed('claim', claim);
  if (errors.length) fail(`claim does not match claim.schema.json:\n- ${errors.join('\n- ')}`);
  const claims = readJson(r.a.claims, []);
  claims.push(claim);
  writeJson(r.a.claims, claims);
  console.log(`Recorded ${claim.level}/${claim.kind}: ${claim.status}.`);
}

// ---------------- report / graph / profile / doctor ----------------
// The report of the active run (written fresh), or with no active run the one the latest run of
// this checkout left (`--run <id>` picks another).
function report(o = {}) {
  const ctx = ctxOrFail();
  if (ctx.activeRunId && typeof o.run !== 'string') {
    console.log(writeReport(ctx, loadRun(ctx)));
    return;
  }
  const runsDir = join(zones.agent(ctx.key), 'runs');
  let ids = [];
  try {
    ids = readdirSync(runsDir);
  } catch {
    ids = [];
  }
  const mine = ids
    .map((id) => ({ id, run: readJson(join(runsDir, id, 'run.json'), {}) }))
    .filter((x) => (typeof o.run === 'string' ? x.id === o.run : x.run.worktree === ctx.root))
    .sort((a, b) => String(b.run.created_at || b.id).localeCompare(String(a.run.created_at || a.id)));
  if (!mine.length) fail(typeof o.run === 'string' ? `no run ${o.run} in this repository` : 'no run in this checkout yet (fe run start ...)');
  const r = loadRun(ctx, mine[0].id);
  try {
    console.log(readFileSync(r.a.report, 'utf8'));
  } catch {
    console.log(writeReport(ctx, r));
  }
}

// `fe graph ensure` always runs pilothify (about 1 s when nothing changed): `update`, or with
// --full the update pipeline over the whole corpus. It waits for a running rebuild first, and a
// refused or failed write exits non-zero.
function graphEnsure(o) {
  const ctx = ctxOrFail();
  const rec = ensureGraph(ctx, { mode: o.full ? 'full' : 'incremental', checkpoint: o.full ? 'graph ensure --full' : 'graph ensure' });
  if (!rec.ok) fail(describeRefresh(rec).replace(/^graph: /, ''));
  console.log(describeRefresh(rec));
}

function graphStatusData(ctx) {
  const f = graphFreshness(ctx.key, ctx.root);
  const holder = lockHolder(ctx.root);
  const hooks = gitHooksState(ctx);
  return {
    root: ctx.root,
    graph_exists: f.graph,
    graph_file: graphFile(ctx.root),
    fresh: f.fresh,
    reason: f.reason,
    head: f.current.head,
    fingerprint: f.current.fingerprint,
    dirty_paths: f.current.dirty_paths,
    unreadable_paths: f.current.unreadable || [],
    stamp: readStamp(ctx.key, ctx.root),
    lock: holder ? { held: true, pid: holder.pid } : { held: false, pid: null },
    linked_worktree: hooks.linked_worktree,
    git_hooks: { installed: hooks.installed, partial: hooks.partial, managed_by_fe: hooks.managed, dir: hooks.dir, wanted: hooks.wanted },
    enforce: enforceLevel(ctx.profile),
  };
}

function graphStatus(o) {
  const ctx = ctxOrFail();
  const s = graphStatusData(ctx);
  if (o.json) {
    console.log(JSON.stringify(s, null, 2));
    return;
  }
  console.log(`graph: ${!s.graph_exists ? 'missing' : s.fresh ? 'fresh' : `stale (${s.reason})`}`);
  console.log(`working tree: HEAD ${short(s.head)}${s.dirty_paths ? ` + ${s.dirty_paths} uncommitted path(s)` : ''}`);
  if (s.unreadable_paths.length) {
    console.log(`not readable here, counted as unchanged: ${s.unreadable_paths.slice(0, 5).join(', ')}${s.unreadable_paths.length > 5 ? ', …' : ''}`);
  }
  if (s.stamp) console.log(`last refresh by fe: ${s.stamp.mode} at ${s.stamp.at} (HEAD ${short(s.stamp.head)}, ${s.stamp.nodes ?? '?'} nodes, ${s.stamp.edges ?? '?'} edges)`);
  console.log(`graph lock: ${s.lock.held ? `held by pid ${s.lock.pid ?? '?'} (a rebuild is running)` : 'free'}`);
  console.log(`pilothify git hooks: ${describeGitHooks(gitHooksState(ctx))}`);
  console.log(`graph.enforce: ${s.enforce}`);
}

// pilothify's git hooks live in this clone's hooks directory, not in the repository, so every
// clone installs them. fe-delivery records the install and only ever removes its own.
function gitHooks(o) {
  const ctx = ctxOrFail();
  const sub = o._[1];
  if (sub === 'install') {
    const res = installGitHooks(ctx);
    if (!res.ok) fail(res.message);
    if (res.output) console.log(res.output);
    console.log(res.message);
  } else if (sub === 'uninstall') {
    const res = uninstallGitHooks(ctx);
    if (!res.ok) fail(res.message);
    console.log(res.message);
  } else if (sub === 'status') {
    console.log(`pilothify git hooks: ${describeGitHooks(gitHooksState(ctx))}`);
  } else {
    fail('usage: git-hooks install|uninstall|status');
  }
}

function profileCheck() {
  const ctx = repoContext(process.cwd());
  if (!ctx) fail('no .fe-delivery/profile.json in this repository');
  if (ctx.profileErrors.length) fail(`profile invalid:\n- ${ctx.profileErrors.join('\n- ')}`);
  console.log('profile ok');
}

// A draft profile from the repository itself (fe-setup step 3); --write saves it to a file.
function profileSuggest(o) {
  const root = gitRootOrFail();
  const template = JSON.parse(readFileSync(join(pluginRoot(), 'templates', 'profile.example.json'), 'utf8'));
  const compat = JSON.parse(readFileSync(join(pluginRoot(), 'compat', 'speckit.json'), 'utf8'));
  const { profile, notes } = suggestProfile(root, template, compat);
  const text = `${JSON.stringify(profile, null, 2)}\n`;
  if (typeof o.write === 'string') {
    // A draft is never written over the guard configuration: fe-setup installs it with `fe install`.
    if (/(?:^|\/)\.fe-delivery(?:\/|$)/.test(resolve(o.write))) fail('write the draft outside .fe-delivery/ (for example /tmp/profile.json); `fe install --profile` installs it');
    writeFileSync(o.write, text);
    console.log(`Wrote ${o.write}.`);
  } else console.log(text);
  for (const n of notes) console.error(`note: ${n}`);
}

// What the runs delivered, what the checks caught, and what the guard cost: this repository's
// runs on this machine, every repository's (--all), or the summaries the team committed (--team).
function stats(o) {
  const ctx = repoContext(process.cwd());
  if (!o.all && !ctx) fail('not inside a repository with fe-delivery; run it there, or pass --all');
  const period = { since: typeof o.since === 'string' ? o.since : null, until: typeof o.until === 'string' ? o.until : null };
  for (const [k, v] of Object.entries(period)) if (v && Number.isNaN(Date.parse(v))) fail(`--${k} needs a date (YYYY-MM-DD)`);
  let records;
  if (o.team) {
    records = teamRecords(ctx.root);
    if (!records.length) fail(`no run summaries in ${SUMMARY_DIR}; set team.share_summaries in the profile and commit the summaries runs write`);
  } else records = localRecords(ctx?.key, { all: Boolean(o.all) });
  records = records.filter((r) => inPeriod(r, period));
  const outside = o.team ? [] : outsideEvents(ctx?.key, { all: Boolean(o.all) }).filter((e) => inPeriod({ started_at: e.at }, period));
  const s = summarize(records, outside);
  if (o.json) {
    console.log(JSON.stringify({ period, ...s }, null, 2));
    return;
  }
  const scope = o.team ? 'team' : o.all ? 'all repositories on this machine' : 'this repository on this machine';
  const range = [period.since && `from ${period.since}`, period.until && `to ${period.until}`].filter(Boolean).join(' ');
  console.log(statsMarkdown(s, { period: [scope, range].filter(Boolean).join(', ') }));
}

function doctor() {
  const ctx = repoContext(process.cwd());
  const v = (cmd, a) => {
    const res = spawnSync(cmd, a, { encoding: 'utf8' });
    return res.error ? 'not found' : (`${res.stdout}${res.stderr}`.match(/\d+\.\d+\.\d+/) || ['?'])[0];
  };
  console.log(`node ${process.versions.node}`);
  console.log(`git ${v('git', ['--version'])}`);
  console.log(`specify ${v('specify', ['version'])}`);
  console.log(`pilothify ${v('pilothify', ['--version'])}`);
  console.log(`fe CLI: node "${feCliPath()}"`);
  if (!ctx) {
    console.log('repository: no .fe-delivery/profile.json');
    return;
  }
  console.log(`repository: ${ctx.root}`);
  console.log(`profile: ${ctx.profile ? 'ok' : `INVALID (${ctx.profileErrors.join('; ')})`}`);
  const settings = readJson(join(ctx.root, '.claude', 'settings.json'), null);
  console.log(`.claude/settings.json: ${settings ? 'present' : 'missing'}`);
  if (settings) {
    const deny = settings.permissions?.deny || [];
    for (const rule of ['Bash(claude *)', 'Bash(specify workflow run *)', 'Read(.env)']) {
      console.log(`  deny ${rule}: ${deny.includes(rule) ? 'yes' : 'MISSING'}`);
    }
    console.log(`  sandbox.enabled: ${settings.sandbox?.enabled === true ? 'yes' : 'no (hook-zone protection is weaker)'}`);
  }
  const ignored = ignoredBy(ctx.root, ['.fe-delivery/profile.json', '.claude/settings.json', '.claude/skills/speckit-specify/SKILL.md']);
  for (const [path, rule] of Object.entries(ignored)) console.log(`note: ${path} is gitignored (${rule}); it does not reach teammates through the repository`);
  if (atlassianV1InProject(ctx.root)) console.log(`note: ${atlassianReminder().replace(/^Reminder: /, '')}`);
  if (legacyWorktreeLine(ctx.root)) console.log(`note: ${legacyWorktreeNotice()}`);
  console.log(`rollout: ${ctx.profile?.rollout?.mode || 'full'}`);
  const s = graphStatusData(ctx);
  console.log(`graph: ${!s.graph_exists ? 'missing (fe graph ensure)' : s.fresh ? `fresh (HEAD ${short(s.head)})` : `stale (${s.reason}; fe graph ensure)`}`);
  console.log(`graph lock: ${s.lock.held ? `held by pid ${s.lock.pid ?? '?'}` : 'free'}`);
  console.log(`graph.enforce: ${s.enforce}`);
  console.log(`pilothify git hooks: ${describeGitHooks(gitHooksState(ctx))}`);
  if (!s.git_hooks.installed && !s.git_hooks.partial && s.git_hooks.wanted) {
    console.log(`  install them in this clone (outside the sandbox): ! node "${feCliPath()}" git-hooks install`);
  }
  if (settings && !settings.env?.PILOTHIFY_REBUILD_LOG) {
    console.log('note: .claude/settings.json sets no env.PILOTHIFY_REBUILD_LOG; hook rebuilds started from Claude Code log to ~/.cache (pilothify 0.1.6 falls back to pilothify-out/rebuild.log when that is not writable)');
  }
  console.log(`active run: ${ctx.activeRunId || 'none'}`);
}

// ---------------- install / uninstall ----------------
function gitRootOrFail() {
  const root = toplevel(process.cwd());
  if (!root) fail('not inside a git repository');
  return root;
}

function installCmd(o) {
  const root = gitRootOrFail();
  if (!o.profile) fail('install needs --profile <file.json|-> (fe-setup prepares it)');
  const profileText = o.profile === true || o.profile === '-' ? readFileSync(0, 'utf8') : readFileSync(o.profile, 'utf8');
  let profile;
  try {
    profile = JSON.parse(profileText);
  } catch (e) {
    fail(`profile is not valid JSON: ${e.message}`);
  }
  const errors = validateNamed('profile', profile);
  if (errors.length) fail(`profile does not match profile.schema.json:\n- ${errors.join('\n- ')}`);
  let manifest;
  try {
    manifest = install(root, {
      profileText: `${JSON.stringify(profile, null, 2)}\n`,
      speckitInstalledBySetup: o['speckit-installed-by-setup'] === true,
    });
  } catch (e) {
    fail(e.message);
  }
  for (const op of manifest.operations) {
    const extra = op.op === 'json-merge' ? ` (${op.records.length} entries added)` : op.reason ? ` (${op.reason})` : '';
    console.log(`${op.op.padEnd(12)} ${op.path}${extra}`);
    for (const c of op.conflicts || []) {
      console.log(`  kept your value at ${c.path.join('.')}: ${JSON.stringify(c.kept)} (fe-delivery suggests ${JSON.stringify(c.wanted)})`);
    }
  }
  if (manifest.speckit_files.length) console.log(`Spec Kit footprint recorded: ${manifest.speckit_files.length} files (removed by \`fe uninstall --speckit\` while unchanged).`);
  for (const w of manifest.warnings || []) console.log(`Note: ${w}`);
  console.log(`\nRecorded in ${MANIFEST}. Commit these files together; \`fe uninstall\` reverts exactly this footprint.`);
}

function uninstallCmd(o) {
  const root = gitRootOrFail();
  const manifest = readManifest(root);
  if (!manifest) {
    fail(`no ${MANIFEST} in ${root}. fe-delivery was not installed with \`fe install\`; see the uninstall guide for manual removal.`);
  }
  const common = commonDir(root) || join(root, '.git');
  const key = repoKey(common);
  const runs = activeRunsFor(join(zones.hook(key), 'active.json'));
  const paths = manifest.operations.filter((op) => op.op !== 'skip').map((op) => op.path);
  const dirty = paths.length ? git(root, ['diff', '--name-only', 'HEAD', '--', ...paths]).split('\n').filter(Boolean) : [];
  const plan = planUninstall(root, manifest);
  const machine = [zones.agent(key), zones.hook(key)];
  // pilothify's git hooks are per clone: only those fe-delivery installed in this clone go.
  const hookCtx = { root, key, profile: null };
  const hooks = gitHooksState(hookCtx);
  const gitHooksStep = hooks.managed
    ? { action: 'remove-hooks', dir: hooks.dir, why: 'pilothify git hooks installed by fe-delivery in this clone (pilothify hook uninstall --no-merge-driver)' }
    : null;

  if (o['dry-run']) {
    if (o.json) {
      console.log(JSON.stringify({
        root, installed_version: manifest.fe_delivery_version, active_runs: runs, uncommitted_manifest_paths: dirty, ...plan, git_hooks: gitHooksStep, machine_state: machine,
      }, null, 2));
      return;
    }
    console.log(`fe-delivery ${manifest.fe_delivery_version} installed ${manifest.installed_at} in ${root}\n`);
    console.log('Plan (only these paths change):');
    for (const s of plan.steps) console.log(`  ${s.action.padEnd(15)} ${s.path} — ${s.why}`);
    if (gitHooksStep) console.log(`  ${gitHooksStep.action.padEnd(15)} ${gitHooksStep.dir} — ${gitHooksStep.why}`);
    else if (hooks.any) console.log(`  ${'keep'.padEnd(15)} ${hooks.dir} — pilothify git hooks not installed by fe-delivery`);
    console.log('\nNever touched:');
    for (const u of plan.untouched) console.log(`  - ${u}`);
    for (const opt of plan.optional) console.log(`\nOptional ${opt.flag}: ${opt.why} → ${opt.commands.join(' ; ')}`);
    console.log(`\nMachine state for this repository (removed with --machine-state):\n  ${machine.join('\n  ')}`);
    console.log('Other clones: each one that ran `fe git-hooks install` runs `fe git-hooks uninstall` (or `pilothify hook uninstall --no-merge-driver`) itself.');
    if (runs.length) console.log(`\nBLOCKER: active runs in ${runs.map(([w]) => w).join(', ')} (finish them with \`fe run end\`, or pass --force-runs; worktrees are never deleted).`);
    if (dirty.length) console.log(`\nBLOCKER: uncommitted changes in ${dirty.join(', ')} (commit or stash them, or pass --allow-dirty).`);
    return;
  }
  if (runs.length && !o['force-runs']) fail(`active runs in ${runs.map(([w]) => w).join(', ')}; finish them (\`fe run end\`) or pass --force-runs`);
  if (dirty.length && !o['allow-dirty']) fail(`uncommitted changes in ${dirty.join(', ')}; commit them first so the uninstall diff is reviewable, or pass --allow-dirty`);

  const { report, violations } = applyUninstall(root, manifest, { speckit: o.speckit === true });
  for (const line of report) console.log(line);
  if (gitHooksStep) {
    const res = uninstallGitHooks(hookCtx);
    console.log(`git hooks: ${res.message}`);
  }
  if (o['machine-state']) {
    for (const dir of machine) {
      try {
        rmSync(dir, { recursive: true, force: true });
        console.log(`${dir}: deleted`);
      } catch (e) {
        console.log(`${dir}: NOT deleted (${e.code || e.message}); run this command outside the Claude Code sandbox`);
      }
    }
  }
  if (violations.length) {
    console.log(`\nSAFETY CHECK FAILED: paths outside the install manifest changed: ${violations.join(', ')}`);
    process.exit(2);
  }
  console.log('\nSafety check passed: only paths from the install manifest changed.');
  console.log('Next: review `git status` / `git diff`, commit, then remove the plugin:');
  console.log('  claude plugin uninstall fe-delivery@piloth-marketplace --scope project');
}

// ---------------- main ----------------
const o = args(process.argv.slice(2));
const [a0, a1] = o._;
const cmd = [a0, a1].filter(Boolean).join(' ');
switch (true) {
  case cmd === 'run start': runStart(o); break;
  case cmd === 'run status': runStatus(o); break;
  case cmd === 'run end': await runEnd(o); break;
  case cmd === 'intake save': intakeSave(o); break;
  case a0 === 'classify': classify(o); break;
  case cmd === 'gate question': gateQuestion(o); break;
  case a0 === 'verify': await verify(o); break;
  case cmd === 'evidence add': evidenceAdd(o); break;
  case a0 === 'report': report(o); break;
  case cmd === 'graph ensure': graphEnsure(o); break;
  case cmd === 'graph status': graphStatus(o); break;
  case a0 === 'git-hooks': gitHooks(o); break;
  case cmd === 'profile check': profileCheck(o); break;
  case cmd === 'profile suggest': profileSuggest(o); break;
  case a0 === 'stats': stats(o); break;
  case a0 === 'doctor': doctor(o); break;
  case a0 === 'install': installCmd(o); break;
  case a0 === 'uninstall': uninstallCmd(o); break;
  default: console.log(HELP);
}
