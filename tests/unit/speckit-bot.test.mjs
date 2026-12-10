import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BOT_EMAIL, bump, nextRange, stalePrs } from '../../.github/scripts/speckit-bot.mjs';
import { PLUGIN_ROOT, tempDir } from '../helpers.mjs';

test('speckit-update range: the floor stays, and the ceiling follows the tested minor', () => {
  assert.equal(nextRange('>=1.4.3 <1.5.0', '1.4.10'), '>=1.4.3 <1.5.0');
  assert.equal(nextRange('>=1.4.3 <1.5.0', '1.5.0'), '>=1.4.3 <1.6.0');
  assert.equal(nextRange('>=1.4.3 <1.6.0', '2.0.0'), '>=1.4.3 <2.1.0');
  assert.equal(nextRange('>=1.4.3 <1.5.0', '1.4.2'), '>=1.4.2 <1.5.0');
  assert.equal(nextRange(undefined, '1.4.9'), '>=1.4.9 <1.5.0');
});

test('speckit-update bump: compat and the profile template pin the same version', () => {
  const root = tempDir('speckit-bot-');
  for (const dir of ['compat', 'templates']) mkdirSync(join(root, dir));
  cpSync(join(PLUGIN_ROOT, 'compat', 'speckit.json'), join(root, 'compat', 'speckit.json'));
  cpSync(join(PLUGIN_ROOT, 'templates', 'profile.example.json'), join(root, 'templates', 'profile.example.json'));
  bump(root, '9.9.0');
  bump(root, '9.9.0');
  const compat = JSON.parse(readFileSync(join(root, 'compat', 'speckit.json'), 'utf8')).speckit;
  const profile = JSON.parse(readFileSync(join(root, 'templates', 'profile.example.json'), 'utf8'));
  assert.equal(compat.tested, '9.9.0');
  const floor = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'compat', 'speckit.json'), 'utf8')).speckit.range.split(' ')[0];
  assert.equal(compat.range, `${floor} <9.10.0`);
  assert.equal(compat.install, 'uv tool install specify-cli==9.9.0');
  assert.equal(profile.versions.speckit, '9.9.0');
  assert.throws(() => bump(root, '9.9.0.post1'), /X\.Y\.Z/);
});

test('speckit-update stale PRs: covered or replaced bot PRs close; passing, forked and edited PRs stay', () => {
  const bot = [{ authors: [{ email: BOT_EMAIL }] }];
  const pr = (number, version, extra = {}) => ({
    number, headRefName: `chore/speckit-v${version}`, title: `chore(speckit): support v${version}`,
    isCrossRepository: false, commits: bot, ...extra,
  });
  const breaking = (number, version) => pr(number, version, { title: `BREAKING chore(speckit): support v${version}` });
  const closed = (prs, tested = '1.4.9') => stalePrs(prs, tested).map((s) => `${s.number} ${s.reason}`);

  assert.deepEqual(closed([pr(1, '1.4.9'), pr(2, '1.4.8')]), ['1 main already tests Spec Kit 1.4.9.', '2 main already tests Spec Kit 1.4.9.']);
  assert.deepEqual(closed([pr(3, '1.5.0'), pr(4, '1.5.1')]), ['3 Superseded by #4 (Spec Kit 1.5.1).']);
  assert.deepEqual(closed([pr(3, '1.5.0'), breaking(4, '1.5.1')]), [], 'a passing PR stays when the newer one is BREAKING');
  assert.deepEqual(closed([breaking(3, '1.5.0'), breaking(4, '1.5.1')]), ['3 Superseded by #4 (Spec Kit 1.5.1).']);
  assert.deepEqual(closed([breaking(3, '1.5.0'), breaking(4, '1.5.1'), pr(5, '1.5.2')]), ['3 Superseded by #5 (Spec Kit 1.5.2).', '4 Superseded by #5 (Spec Kit 1.5.2).']);
  assert.deepEqual(closed([pr(3, '1.5.0', { commits: [...bot, { authors: [{ email: 'dev@example.com' }] }] }), pr(4, '1.5.1')]), [], 'a PR someone pushed to stays');
  assert.deepEqual(closed([pr(3, '1.5.0', { isCrossRepository: true }), pr(4, '1.5.1')]), [], 'a fork PR is not the bot\'s');
  assert.deepEqual(closed([pr(6, '1.5.0'), { ...pr(7, 'x'), headRefName: 'chore/other' }]), []);
});
