import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { validateNamed } from '../../scripts/lib/schema.mjs';
import { FE, classify, editPost, fe, feViaBash, hook, sandbox, setProfile, startRun, write } from '../helpers.mjs';

const deliver = (sb) => {
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/utils/format.ts'] });
  write(sb, 'src/utils/format.ts', 'export const f = 1;\n');
  editPost(sb, 'src/utils/format.ts');
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.post?.hookSpecificOutput?.additionalContext || '', /run \S+ ended\. The report is at /, end.post?.reason);
};

test('fe stats: what the runs delivered, what the checks caught, and what the guard cost', () => {
  const sb = sandbox();
  deliver(sb);
  const s = JSON.parse(fe(sb, ['stats', '--json']).out);
  assert.equal(s.runs, 1);
  assert.equal(s.ended, 1);
  assert.equal(s.delivered_changes, 1);
  assert.equal(s.by_tier.trivial, 1);
  assert.equal(s.checks.pass, 4);
  assert.equal(s.denials_per_run, 0);
  const md = fe(sb, ['stats']).out;
  assert.match(md, /## Delivered[\s\S]*## Caught before review[\s\S]*## Guard cost/);
  assert.equal(JSON.parse(fe(sb, ['stats', '--json', '--since', '2099-01-01']).out).runs, 0);
  assert.match(fe(sb, ['stats', '--since', 'soon']).err, /needs a date/);
});

test('team summaries: an ended run writes one without source text, and fe stats --team reads them', () => {
  const sb = sandbox();
  setProfile(sb, (p) => { p.team = { share_summaries: true }; });
  deliver(sb);
  const dir = join(sb.repo, '.fe-delivery', 'summaries');
  assert.ok(existsSync(dir));
  const [name] = readdirSync(dir);
  const summary = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  assert.equal(summary.author, 'test');
  assert.equal(summary.tier, 'trivial');
  assert.match(summary.plugin_version, /^\d+\.\d+\.\d+/);
  assert.doesNotMatch(JSON.stringify(summary), /export const f/);
  const s = JSON.parse(fe(sb, ['stats', '--team', '--json']).out);
  assert.equal(s.runs, 1);
  assert.equal(s.by_author.test, 1);
});

test('fe profile suggest drafts a valid profile from the repository', () => {
  const sb = sandbox();
  const res = fe(sb, ['profile', 'suggest']);
  const profile = JSON.parse(res.out);
  assert.deepEqual(validateNamed('profile', profile), []);
  assert.equal(profile.checks.typecheck, 'npm run typecheck');
  assert.equal(profile.checks.test, 'npm run test');
  assert.equal(profile.comments.enforce, 'warn');
  assert.match(res.err, /note: /);
});

test('after fe run end the report is still there; a deliverable open run gets one reminder; doomed checks do not run', () => {
  const sb = sandbox();
  deliver(sb);
  const rep = fe(sb, ['report']);
  assert.equal(rep.code, 0, rep.err);
  assert.match(rep.out, /# Delivery report — \S+\n\n\*\*Status:\*\* READY FOR REVIEW/);

  const sb2 = sandbox();
  startRun(sb2);
  write(sb2, 'src/utils/format.ts', 'export const f = 2;\n');
  editPost(sb2, 'src/utils/format.ts');
  const doomed = feViaBash(sb2, ['run', 'end']);
  assert.match(doomed.out, /Not running the checks: the run cannot end until these are done:\n- classification/);
  assert.equal(doomed.post?.decision, 'block');

  classify(sb2, { model_tier: 'trivial', predicted_files: ['src/utils/format.ts'] });
  feViaBash(sb2, ['verify']);
  const stop = hook(sb2, 'stop', { stop_hook_active: false });
  assert.match(stop?.reason || '', /meets its end conditions but is still open\. Run `fe run end`/);
  assert.equal(hook(sb2, 'stop', { stop_hook_active: false }), null, 'once per edit');
});

test('fe stats counts denials outside runs; the suggest draft is never written into .fe-delivery', () => {
  const sb = sandbox();
  const out = hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'echo {} > .fe-delivery/profile.json' } });
  assert.match(out?.hookSpecificOutput?.permissionDecisionReason || '', /\[G8\]/);
  assert.deepEqual(JSON.parse(fe(sb, ['stats', '--json']).out).denials_outside_runs, { G8: 1 });
  const refused = fe(sb, ['profile', 'suggest', '--write', '.fe-delivery/profile.json']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /outside \.fe-delivery/);
  const viaBash = hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: `node "${FE}" profile suggest --write .fe-delivery/profile.json` } });
  assert.match(viaBash?.hookSpecificOutput?.permissionDecisionReason || '', /\[G8\]/);
});

test('fe run end re-runs a check whose latest result since the last edit failed, even after an earlier pass', () => {
  const sb = sandbox();
  const flag = join(sb.base, 'test-fails');
  setProfile(sb, (p) => {
    p.checks.test = `node -e "process.exit(require('fs').existsSync('${flag}') ? 1 : 0)"`;
  });
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/utils/format.ts'] });
  write(sb, 'src/utils/format.ts', 'export const f = 3;\n');
  editPost(sb, 'src/utils/format.ts');
  feViaBash(sb, ['verify']);
  writeFileSync(flag, '');
  feViaBash(sb, ['verify', '--levels', 'L1']);
  rmSync(flag);
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.out, /Running the checks without a passing result since the last edit: test\./);
  assert.match(end.post?.hookSpecificOutput?.additionalContext || '', /ended/);
});

test('checks.ui_smoke: when the UI changed, fe run end runs it as the L2 result, with no fe-verifier step', () => {
  const sb = sandbox();
  setProfile(sb, (p) => { p.checks.ui_smoke = 'node -e "process.exit(0)"'; });
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/components/Button.tsx'] });
  write(sb, 'src/components/Button.tsx', 'export const Button = () => null;\n');
  editPost(sb, 'src/components/Button.tsx');
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.out, /\[L2\] ui_smoke: pass/);
  assert.match(end.post?.hookSpecificOutput?.additionalContext || '', /ended/, end.post?.reason);
});

test('time by phase, comment advice outside runs, and the rework signal', async () => {
  const sb = sandbox();
  const advice = hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, 'src/lib/x.ts'), content: '// TODO: later\nexport const x = 1;\n' } });
  assert.match(advice?.hookSpecificOutput?.additionalContext || '', /\[G11\]/);
  deliver(sb);
  const s = JSON.parse(fe(sb, ['stats', '--json']).out);
  assert.equal(s.comment_advice_outside_runs, 1);
  assert.equal(typeof s.minutes_by_phase.checks, 'number');
  assert.equal(typeof s.minutes_by_phase.building, 'number', 'first_edit_at is recorded');

  const { summarize } = await import('../../scripts/lib/stats.mjs');
  const base = { checks: {}, l2: {}, l3: {}, gates: {}, denials: {}, stop_blocks: 0, files: 1 };
  const feature = { ...base, repo: 'web', run_id: 'a', intent: 'feature', started_at: '2026-12-01T00:00:00Z', ended_at: '2026-12-01T02:00:00Z', paths: ['src/a.tsx', 'CHANGELOG.md', 'vite.config.ts'] };
  const fix = { ...base, repo: 'web', run_id: 'b', intent: 'bug', started_at: '2026-12-03T00:00:00Z', ended_at: '2026-12-03T01:00:00Z', paths: ['src/a.tsx'] };
  const docsOnly = { ...base, repo: 'web', run_id: 'c', intent: 'bug', started_at: '2026-12-03T00:00:00Z', ended_at: '2026-12-03T01:00:00Z', paths: ['CHANGELOG.md'] };
  const configOnly = { ...base, repo: 'web', run_id: 'd', intent: 'bug', started_at: '2026-12-03T00:00:00Z', ended_at: '2026-12-03T01:00:00Z', paths: ['vite.config.ts', 'src/b.tsx'] };
  const otherRepo = { ...base, repo: 'admin', run_id: 'e', intent: 'bug', started_at: '2026-12-03T00:00:00Z', ended_at: '2026-12-03T01:00:00Z', paths: ['src/a.tsx'] };
  const open = { ...base, repo: 'web', run_id: 'f', intent: 'bug', started_at: '2026-12-03T00:00:00Z', ended_at: null, paths: ['src/a.tsx'] };
  const r = summarize([feature, fix, docsOnly, configOnly, otherRepo, open]);
  assert.equal(r.bug_runs, 3, 'ended bug runs that changed product source');
  assert.equal(r.bug_runs_on_recent_changes, 1, 'docs, config files and other repositories do not count');
});

test('each run records the plugin version; fe stats splits the guard cost by version, newest first', async () => {
  const sb = sandbox();
  deliver(sb);
  const version = JSON.parse(readFileSync(join(FE, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const s = JSON.parse(fe(sb, ['stats', '--json']).out);
  assert.deepEqual(Object.keys(s.by_plugin_version), [version]);
  assert.equal(s.by_plugin_version[version].runs, 1);
  const md = fe(sb, ['stats']).out;
  assert.match(md, new RegExp(`By plugin version: ${version.replace(/\./g, '\\.')}: 1 run\\(s\\), 0 denials`));
  assert.doesNotMatch(md, /lines:/, 'changed lines are not a headline number');
  assert.equal(typeof s.loc_changed, 'number', '--json keeps the changed lines');
  assert.match(fe(sb, ['report']).out, new RegExp(`fe-delivery ${version.replace(/\./g, '\\.')}`));

  const { summarize, statsMarkdown } = await import('../../scripts/lib/stats.mjs');
  const base = { checks: {}, l2: {}, l3: {}, gates: {}, stop_blocks: 0, files: 1, started_at: '2026-12-01T00:00:00Z', ended_at: '2026-12-01T01:00:00Z' };
  const old = { ...base, run_id: 'a', denials: { SA: 12 }, stop_blocks: 2 };
  const v060 = { ...base, run_id: 'b', plugin_version: '0.6.0', denials: { SA: 1 }, stop_blocks: 1 };
  const v0100 = { ...base, run_id: 'c', plugin_version: '0.10.0', denials: {} };
  const out = summarize([old, v060, v0100]);
  assert.deepEqual(Object.keys(out.by_plugin_version), ['0.10.0', '0.6.0', 'unrecorded']);
  assert.deepEqual(out.by_plugin_version.unrecorded, { runs: 1, denials_per_run: 12, stop_blocks_per_run: 2 });
  assert.match(statsMarkdown(out), /unrecorded \(before 0\.6\.0\): 1 run\(s\), 12 denials and 2 stops held per run\./);
  const odd = summarize(['unknown', '0.6.0', 'constructor', '__proto__', '0.10.0'].map((v, i) => ({ ...base, run_id: `o${i}`, denials: {}, plugin_version: v })).concat(old));
  assert.deepEqual(Object.keys(odd.by_plugin_version), ['0.10.0', '0.6.0', '__proto__', 'constructor', 'unknown', 'unrecorded']);
  assert.equal(odd.by_plugin_version.constructor.runs, 1);
});

test('fe profile suggest picks a UI test script for checks.ui_smoke', () => {
  const sb = sandbox();
  const pkg = JSON.parse(readFileSync(join(sb.repo, 'package.json'), 'utf8'));
  pkg.scripts['test:e2e'] = 'playwright test';
  write(sb, 'package.json', JSON.stringify(pkg, null, 2));
  const res = fe(sb, ['profile', 'suggest']);
  assert.equal(JSON.parse(res.out).checks.ui_smoke, 'npm run test:e2e');
  assert.match(res.err, /checks\.ui_smoke runs npm run test:e2e/);
});

test('ui_smoke: a check that never exits times out; a fe-verifier pass settles L2 and stops it re-running; which failures block', () => {
  const sb = sandbox();
  setProfile(sb, (p) => { p.checks.ui_smoke = 'node -e "setInterval(() => {}, 1000)"'; p.checks_timeout_seconds = 2; });
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/components/Button.tsx'] });
  write(sb, 'src/components/Button.tsx', 'export const Button = () => 1;\n');
  editPost(sb, 'src/components/Button.tsx');
  const hung = feViaBash(sb, ['run', 'end']);
  assert.match(hung.out, /\[L2\] ui_smoke: FAIL[\s\S]*stopped after 2 s/);
  assert.match(hung.post?.reason || '', /a passing "ui_smoke" \(the latest run was stopped for running too long: make the command exit on its own/);
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'not_verified', '--reason', 'dev server down']);
  assert.match(feViaBash(sb, ['run', 'end']).post?.reason || '', /a passing "ui_smoke"/, 'not_verified does not override a measured failure');
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'pass', '--viewport', 'desktop']);
  const end = feViaBash(sb, ['run', 'end']);
  assert.doesNotMatch(end.out, /ui_smoke/, 'L2 is settled: ui_smoke does not run again');
  assert.match(end.post?.hookSpecificOutput?.additionalContext || '', /ended/, end.post?.reason);
  assert.match(fe(sb, ['report']).out, /The UI check failed; the L2 result is the fe-verifier pass below/);

  const sb2 = sandbox();
  setProfile(sb2, (p) => { p.checks.ui_smoke = 'node -e "process.exit(0)"'; });
  startRun(sb2);
  classify(sb2, { model_tier: 'trivial', predicted_files: ['src/components/Button.tsx'] });
  write(sb2, 'src/components/Button.tsx', 'export const Button = () => 2;\n');
  editPost(sb2, 'src/components/Button.tsx');
  fe(sb2, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'fail', '--viewport', 'mobile']);
  assert.match(feViaBash(sb2, ['run', 'end']).post?.reason || '', /the fe-verifier found a problem/, 'a fe-verifier fail blocks even when ui_smoke would pass');
});

test('fe profile suggest picks a UI test by what the script runs, never an interactive one', () => {
  const sb = sandbox();
  const pkg = JSON.parse(readFileSync(join(sb.repo, 'package.json'), 'utf8'));
  Object.assign(pkg.scripts, { 'test:ui': 'vitest --ui', smoke: 'node scripts/smoke.mjs', e2e: 'cypress open', 'e2e:ci': 'playwright test --project=chromium' });
  write(sb, 'package.json', JSON.stringify(pkg, null, 2));
  assert.equal(JSON.parse(fe(sb, ['profile', 'suggest']).out).checks.ui_smoke, 'npm run e2e:ci');
});

test('a timed-out check is stopped with everything it started, and not_verified cannot stand in for ui_smoke', () => {
  const sb = sandbox();
  const marker = join(sb.base, 'child-alive');
  const child = `node -e "setInterval(() => require('fs').writeFileSync('${marker}', String(Date.now())), 200)"`;
  setProfile(sb, (p) => { p.checks.ui_smoke = `${child} & sleep 60`; p.checks_timeout_seconds = 2; });
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/components/Button.tsx'] });
  write(sb, 'src/components/Button.tsx', 'export const Button = () => 3;\n');
  editPost(sb, 'src/components/Button.tsx');
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'not_verified', '--reason', 'no mocks']);
  const t0 = Date.now();
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.out, /\[L2\] ui_smoke: FAIL .*timed out/, 'a not_verified claim does not skip ui_smoke');
  assert.ok(Date.now() - t0 < 30000);
  const last = readFileSync(marker, 'utf8');
  execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 800)']);
  assert.equal(readFileSync(marker, 'utf8'), last, 'the background child was killed with the check');
});

test('one fe call runs checks within its time budget; a check that does not fit is left for the next call', () => {
  const sb = sandbox({ FE_CHECKS_CALL_BUDGET_S: '7' });
  setProfile(sb, (p) => {
    p.checks.build = 'node -e "setTimeout(() => {}, 4000)"';
    p.checks.test = 'node -e "setTimeout(() => {}, 4000)"';
  });
  startRun(sb);
  classify(sb, { model_tier: 'trivial', predicted_files: ['src/utils/format.ts'] });
  write(sb, 'src/utils/format.ts', 'export const f = 4;\n');
  editPost(sb, 'src/utils/format.ts');
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.out, /\[L1\] test: not run \(this call used its 7 s; run `fe verify --levels L1` or `fe run end` again\)/);
  assert.match(end.post?.reason || '', /fresh evidence for "test"/);
});
