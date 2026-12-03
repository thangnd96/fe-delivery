import assert from 'node:assert/strict';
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
