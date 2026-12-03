// Delivery statistics from the run records: what the runs delivered, what the checks caught
// before anyone reviewed the change, and what the guard cost (denials, blocked stops). Read from
// this machine's fe-delivery home, or from the run summaries a team commits to the repository.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zones } from './paths.mjs';
import { compare, parse } from './semver.mjs';
import { agentFiles, hookFiles, outsideEventsFile, readJson } from './state.mjs';

function events(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

const minutesBetween = (from, to) => (from && to ? Math.max(0, (Date.parse(to) - Date.parse(from)) / 60000) : null);
const round = (n) => (n === null || n === undefined ? null : Math.round(n));

// Where a run's time went: intake, planning (up to the first source edit), building (after it),
// the checks, and the time a person took to answer gate questions (inside planning or building).
function phasesOf(ev, startedAt, intakeAt, firstEditAt, endedAt, evidence) {
  const asked = ev.filter((e) => e.type === 'gate-asked');
  // Asked → answered intervals, merged: one question that carries two gates is one wait.
  const spans = [];
  for (const answer of ev.filter((e) => e.type === 'gate')) {
    const q = asked.filter((x) => x.gate === answer.gate && x.at <= answer.at).pop();
    if (q) spans.push([Date.parse(q.at), Date.parse(answer.at)]);
  }
  spans.sort((x, y) => x[0] - y[0]);
  let wait = asked.length ? 0 : null;
  let end = -Infinity;
  for (const [from, to] of spans) {
    if (to <= end) continue;
    wait += (to - Math.max(from, end)) / 60000;
    end = to;
  }
  const checks = evidence.reduce((n, e) => n + (minutesBetween(e.started_at, e.finished_at) || 0), 0);
  const building = minutesBetween(firstEditAt, endedAt);
  return {
    intake: round(minutesBetween(startedAt, intakeAt)),
    planning: round(minutesBetween(intakeAt || startedAt, firstEditAt)),
    building: building === null ? null : round(Math.max(0, building - checks)),
    checks: round(checks),
    waiting_on_people: round(wait),
  };
}

const SOURCE_FILE = /\.(?:tsx?|jsx?|mjs|cjs|vue|svelte|astro|css|scss|less)$/;
const NOT_PRODUCT = /(?:^|\/)(?:test|tests|__tests__|__mocks__|e2e|stubs|mocks?|fixtures|scripts)\/|\.(?:test|spec|stories|config|d)\.[^/]+$|(?:^|\/)\.?[\w-]+rc\.[cm]?js$|(?:^|\/)(?:setupTests|test-setup|vitest\.setup|jest\.setup)\.[^/]+$/;

const count = (list, key) => list.reduce((m, x) => {
  const k = key(x);
  if (k !== undefined && k !== null) m[k] = (m[k] || 0) + 1;
  return m;
}, {});

// One run, as a summary that holds no source text: safe to commit for team statistics.
export function runRecord(key, runId) {
  const h = hookFiles(key, runId);
  const a = agentFiles(key, runId);
  const ev = events(h.events);
  const run = readJson(a.run, {});
  const state = readJson(h.state, {});
  const classification = readJson(a.classification, null);
  const evidence = readJson(h.evidence, []);
  const claims = readJson(a.claims, []);
  const approvals = readJson(h.approvals, []);
  const diff = readJson(h.diff, null);
  const startedAt = state.started_at || run.created_at || ev[0]?.at || null;
  const ended = ev.filter((e) => e.type === 'run-ended').pop();
  const lastAt = ended?.at || ev[ev.length - 1]?.at || null;
  const minutes = startedAt && lastAt ? Math.max(0, Math.round((Date.parse(lastAt) - Date.parse(startedAt)) / 60000)) : null;
  const intake = readJson(a.intake, null);
  const intakeAt = intake?.first_saved_at || null;
  const claimsBy = (level) => count(claims.filter((c) => c.level === level), (c) => c.status);
  return {
    run_id: runId,
    repo: key,
    started_at: startedAt,
    ended_at: ended?.at || null,
    plugin_version: state.plugin_version || null,
    minutes,
    intent: run.intent || null,
    tier: classification?.tier || null,
    jira_keys: run.jira_keys || [],
    stop_after_plan: state.stop_after === 'plan',
    files: diff?.total_files ?? 0,
    loc: diff?.total_loc ?? 0,
    paths: (diff?.files || []).map((f) => f.path).slice(0, 200),
    phases: ended ? phasesOf(ev, startedAt, intakeAt, diff?.first_edit_at || null, ended.at, evidence) : null,
    gates: count(approvals, (x) => x.decision),
    checks: count(evidence.filter((e) => e.kind !== 'ui_smoke'), (e) => e.status),
    checks_failed_by_kind: count(evidence.filter((e) => e.status === 'fail'), (e) => e.kind),
    l2: claimsBy('L2'),
    l2_automated: count(evidence.filter((e) => e.kind === 'ui_smoke'), (e) => e.status),
    l3: claimsBy('L3'),
    denials: count(ev.filter((e) => e.type === 'deny'), (e) => e.rule),
    stop_blocks: ev.filter((e) => e.type === 'stop-blocked').length,
    stop_reminders: ev.filter((e) => e.type === 'stop-reminded-end').length,
    end_refused: ev.filter((e) => e.type === 'run-end-refused').length,
    comment_advice: ev.filter((e) => e.type === 'comment-advice').reduce((n, e) => n + (e.count || 1), 0),
    comments: diff?.comments ? { added: diff.comments.added, context: diff.comments.context_count, repeats: diff.comments.repeats_count ?? 0 } : null,
  };
}

const repoKeys = (all, key) => {
  if (!all) return [key];
  try {
    return readdirSync(join(zones.hook(''))).filter((d) => !d.startsWith('_'));
  } catch {
    return [];
  }
};

// Events outside any run on this machine for `key` (or every repository with `all`): denials and
// comment advice.
export function outsideEvents(key, { all = false } = {}) {
  return repoKeys(all, key).flatMap((k) => events(outsideEventsFile(k)));
}

// Run records on this machine for `key` (or every repository with `all`).
export function localRecords(key, { all = false } = {}) {
  const out = [];
  for (const k of repoKeys(all, key)) {
    let ids = [];
    try {
      ids = readdirSync(join(zones.hook(k), 'runs'));
    } catch {
      continue;
    }
    for (const id of ids) out.push(runRecord(k, id));
  }
  return out;
}

export const SUMMARY_DIR = '.fe-delivery/summaries';

// Run summaries committed to the repository by every developer (profile team.share_summaries).
export function teamRecords(root) {
  const dir = join(root, SUMMARY_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(dir, f), null)).filter(Boolean);
}

const quantile = (values, q) => {
  const v = values.filter((x) => typeof x === 'number').sort((x, y) => x - y);
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * q))] : null;
};

const add = (into, from) => {
  for (const [k, n] of Object.entries(from || {})) into[k] = (into[k] || 0) + n;
  return into;
};

const perRun = (records, n) => (records.length ? +(records.reduce((x, r) => x + n(r), 0) / records.length).toFixed(1) : 0);
const denialCount = (r) => Object.values(r.denials || {}).reduce((x, y) => x + y, 0);

// Runs started before 0.6.0 carry no version; they are grouped as "unrecorded", listed last.
// Names that are not X.Y.Z (a hand-edited team summary) sit between releases and "unrecorded".
function byPluginVersion(records) {
  const groups = new Map();
  for (const r of records) {
    const v = r.plugin_version || 'unrecorded';
    if (!groups.has(v)) groups.set(v, []);
    groups.get(v).push(r);
  }
  const rank = (v) => (v === 'unrecorded' ? 2 : parse(v) ? 0 : 1);
  const order = [...groups.keys()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? compare(b, a) : a.localeCompare(b)));
  return Object.fromEntries(order.map((v) => {
    const list = groups.get(v);
    return [v, {
      runs: list.length,
      denials_per_run: perRun(list, denialCount),
      stop_blocks_per_run: perRun(list, (r) => r.stop_blocks || 0),
    }];
  }));
}

export function inPeriod(record, { since, until }) {
  const at = Date.parse(record.started_at || '');
  if (since && !(at >= Date.parse(since))) return false;
  if (until && !(at < Date.parse(until) + 24 * 3600 * 1000)) return false;
  return true;
}

export function summarize(records, outside = []) {
  const ended = records.filter((r) => r.ended_at);
  const delivering = ended.filter((r) => !r.stop_after_plan && r.files > 0);
  const denials = records.reduce((m, r) => add(m, r.denials), {});
  const denialTotal = Object.values(denials).reduce((x, y) => x + y, 0);
  const checks = records.reduce((m, r) => add(m, r.checks), {});
  const l2 = records.reduce((m, r) => add(m, r.l2), {});
  const l2Automated = records.reduce((m, r) => add(m, r.l2_automated), {});
  const l3 = records.reduce((m, r) => add(m, r.l3), {});
  const failed = ended.reduce((n, r) => n + (r.checks.fail || 0) + (r.l2_automated?.fail || 0) + (r.l2.fail || 0) + (r.l3.fail || 0), 0);
  // Distinct (run, check) pairs that failed at least once: closer to "problems found" than raw results.
  const phase = (name) => quantile(ended.map((r) => r.phases?.[name]).filter((x) => x !== null && x !== undefined), 0.5);
  // Rework signal: a bug run that changed source files a delivered run had changed in the 14 days
  // before it. Docs, changelogs, generated JSON and tests are left out: they overlap every run.
  const isBug = (r) => r.intent === 'bug' || r.tier === 'bug';
  const source = (p) => SOURCE_FILE.test(p) && !NOT_PRODUCT.test(p);
  // Ended bug runs that changed product source, compared within their own repository.
  const bugRuns = records.filter((b) => isBug(b) && b.ended_at && (b.paths || []).some(source));
  const reworked = bugRuns.filter((b) => records.some((d) => !isBug(d) && d.repo === b.repo && d.ended_at && d.files > 0
    && Date.parse(d.ended_at) < Date.parse(b.started_at) && Date.parse(b.started_at) - Date.parse(d.ended_at) <= 14 * 24 * 3600 * 1000
    && (d.paths || []).some((p) => source(p) && (b.paths || []).includes(p))));
  const failedPairs = ended.reduce((n, r) => n + Object.keys(r.checks_failed_by_kind || {}).length + (r.l2.fail ? 1 : 0) + (r.l3.fail ? 1 : 0), 0);
  return {
    runs: records.length,
    ended: ended.length,
    open: records.length - ended.length,
    delivered_changes: delivering.length,
    by_tier: count(records, (r) => r.tier || 'unclassified'),
    by_intent: count(records, (r) => r.intent || 'unknown'),
    by_author: count(records.filter((r) => r.author), (r) => r.author),
    jira_keys: [...new Set(records.flatMap((r) => r.jira_keys || []))].length,
    files_changed: delivering.reduce((n, r) => n + r.files, 0),
    loc_changed: delivering.reduce((n, r) => n + r.loc, 0),
    minutes_median: quantile(ended.map((r) => r.minutes), 0.5),
    minutes_p90: quantile(ended.map((r) => r.minutes), 0.9),
    minutes_by_phase: { intake: phase('intake'), planning: phase('planning'), building: phase('building'), checks: phase('checks'), waiting_on_people: phase('waiting_on_people') },
    bug_runs: bugRuns.length,
    bug_runs_on_recent_changes: reworked.length,
    gates: records.reduce((m, r) => add(m, r.gates), {}),
    checks,
    l2,
    l2_automated: l2Automated,
    l3,
    failed_results_before_end: failed,
    failed_checks_before_end: failedPairs,
    denials,
    denials_per_run: records.length ? +(denialTotal / records.length).toFixed(1) : 0,
    by_plugin_version: byPluginVersion(records),
    denials_outside_runs: count(outside.filter((e) => e.type === 'deny'), (e) => e.rule),
    comment_advice_outside_runs: outside.filter((e) => e.type === 'comment-advice').reduce((n, e) => n + (e.count || 1), 0),
    stop_blocks_per_run: records.length ? +(records.reduce((n, r) => n + r.stop_blocks, 0) / records.length).toFixed(1) : 0,
    stop_reminders_per_run: records.length ? +(records.reduce((n, r) => n + (r.stop_reminders || 0), 0) / records.length).toFixed(1) : 0,
    comment_advice: records.reduce((n, r) => n + (r.comment_advice || 0), 0),
    comments_added: records.reduce((n, r) => n + (r.comments?.added || 0), 0),
    context_comments_left: records.reduce((n, r) => n + (r.comments?.context || 0), 0),
  };
}

const kv = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || '-';

export function statsMarkdown(s, { title = 'fe-delivery stats', period = '' } = {}) {
  const lines = [
    `# ${title}${period ? ` (${period})` : ''}`,
    '',
    '## Delivered',
    `- Runs: ${s.runs} (${s.ended} ended, ${s.open} open); changes delivered with evidence: ${s.delivered_changes}.`,
    `- Tiers: ${kv(s.by_tier)}. Intents: ${kv(s.by_intent)}.`,
    ...(Object.keys(s.by_author).length ? [`- Authors: ${kv(s.by_author)}.`] : []),
    `- Jira keys: ${s.jira_keys}. Files changed: ${s.files_changed}.`,
    `- Time per run: median ${s.minutes_median ?? '-'} min, p90 ${s.minutes_p90 ?? '-'} min. By phase (median min): intake ${s.minutes_by_phase.intake ?? '-'}, planning ${s.minutes_by_phase.planning ?? '-'}, building ${s.minutes_by_phase.building ?? '-'}, checks ${s.minutes_by_phase.checks ?? '-'}, waiting on people ${s.minutes_by_phase.waiting_on_people ?? '-'} (part of planning and building).`,
    `- Human gates: ${kv(s.gates)}.`,
    '',
    '## Caught before review',
    `- Check results: ${kv(s.checks)}. UI checks (L2) by the fe-verifier: ${kv(s.l2)}; by checks.ui_smoke: ${kv(s.l2_automated || {})}. Visual compare (L3): ${kv(s.l3)}.`,
    `- Failed results recorded in runs that then ended (each had to pass before the end): ${s.failed_results_before_end}, in ${s.failed_checks_before_end} run × check pairs.`,
    `- Rework signal: ${s.bug_runs_on_recent_changes} of ${s.bug_runs} bug runs changed source files a delivered run had changed in the 14 days before (a signal to look into, not proof of a defect).`,
    '',
    '## Guard cost',
    `- Denials in runs: ${s.denials_per_run} per run (${kv(s.denials)}). Outside runs: ${kv(s.denials_outside_runs)}.`,
    `- Stops held for missing conditions: ${s.stop_blocks_per_run} per run; reminders to end a deliverable run: ${s.stop_reminders_per_run} per run.`,
    `- By plugin version: ${Object.entries(s.by_plugin_version || {}).map(([v, x]) => `${v === 'unrecorded' ? 'unrecorded (before 0.6.0)' : v}: ${x.runs} run(s), ${x.denials_per_run} denials and ${x.stop_blocks_per_run} stops held per run`).join('; ') || '-'}.`,
    `- Comment advice (G11): ${s.comment_advice} in runs, ${s.comment_advice_outside_runs} outside runs; comments the runs added: ${s.comments_added}, context comments still in the diffs at the end: ${s.context_comments_left}.`,
    '',
  ];
  return lines.join('\n');
}
