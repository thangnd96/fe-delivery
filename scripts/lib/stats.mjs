// Delivery statistics from the run records: what the runs delivered, what the checks caught
// before anyone reviewed the change, and what the guard cost (denials, blocked stops). Read from
// this machine's fe-delivery home, or from the run summaries a team commits to the repository.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zones } from './paths.mjs';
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
  const claimsBy = (level) => count(claims.filter((c) => c.level === level), (c) => c.status);
  return {
    run_id: runId,
    repo: key,
    started_at: startedAt,
    ended_at: ended?.at || null,
    minutes,
    intent: run.intent || null,
    tier: classification?.tier || null,
    jira_keys: run.jira_keys || [],
    stop_after_plan: state.stop_after === 'plan',
    files: diff?.total_files ?? 0,
    loc: diff?.total_loc ?? 0,
    gates: count(approvals, (x) => x.decision),
    checks: count(evidence, (e) => e.status),
    checks_failed_by_kind: count(evidence.filter((e) => e.status === 'fail'), (e) => e.kind),
    l2: claimsBy('L2'),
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

// Denials outside any run on this machine for `key` (or every repository with `all`): [{ at, rule }].
export function outsideDenials(key, { all = false } = {}) {
  return repoKeys(all, key).flatMap((k) => events(outsideEventsFile(k)).filter((e) => e.type === 'deny'));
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
  const l3 = records.reduce((m, r) => add(m, r.l3), {});
  const failed = ended.reduce((n, r) => n + (r.checks.fail || 0) + (r.l2.fail || 0) + (r.l3.fail || 0), 0);
  // Distinct (run, check) pairs that failed at least once: closer to "problems found" than raw results.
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
    gates: records.reduce((m, r) => add(m, r.gates), {}),
    checks,
    l2,
    l3,
    failed_results_before_end: failed,
    failed_checks_before_end: failedPairs,
    denials,
    denials_per_run: records.length ? +(denialTotal / records.length).toFixed(1) : 0,
    denials_outside_runs: count(outside, (e) => e.rule),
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
    `- Jira keys: ${s.jira_keys}. Files changed: ${s.files_changed}, lines: ${s.loc_changed}.`,
    `- Time per run: median ${s.minutes_median ?? '-'} min, p90 ${s.minutes_p90 ?? '-'} min.`,
    `- Human gates: ${kv(s.gates)}.`,
    '',
    '## Caught before review',
    `- Check results: ${kv(s.checks)}. UI checks (L2): ${kv(s.l2)}. Visual compare (L3): ${kv(s.l3)}.`,
    `- Failed results recorded in runs that then ended (each had to pass before the end): ${s.failed_results_before_end}, in ${s.failed_checks_before_end} run × check pairs.`,
    '',
    '## Guard cost',
    `- Denials in runs: ${s.denials_per_run} per run (${kv(s.denials)}). Outside runs: ${kv(s.denials_outside_runs)}.`,
    `- Stops held for missing conditions: ${s.stop_blocks_per_run} per run; reminders to end a deliverable run: ${s.stop_reminders_per_run} per run.`,
    `- Comment advice given: ${s.comment_advice}; comments added: ${s.comments_added}, context comments left in diffs: ${s.context_comments_left}.`,
    '',
  ];
  return lines.join('\n');
}
