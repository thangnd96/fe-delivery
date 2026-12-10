// The decisions of .github/workflows/speckit-update.yml, here so tests/unit can check them.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compare, parse } from '../../scripts/lib/semver.mjs';

export const BOT_EMAIL = 'ci@example.invalid';
export const BRANCH_PREFIX = 'chore/speckit-v';
const PLAIN = /^\d+\.\d+\.\d+$/;

// The floor never goes up by itself: repos on an older Spec Kit already get the pin notice, and a higher floor
// only adds an "outside the range" one. Raise it by hand once fe-delivery needs something newer.
export function nextRange(range, version) {
  const [maj, min] = parse(version);
  const floor = /^>=(\d+\.\d+\.\d+)\s/.exec(range || '')?.[1];
  const keep = floor && compare(floor, version) <= 0;
  return `>=${keep ? floor : version} <${maj}.${min + 1}.0`;
}

export function bump(root, version) {
  if (!PLAIN.test(version)) throw new Error(`not an X.Y.Z version: ${version}`);
  const p = join(root, 'compat', 'speckit.json');
  const d = JSON.parse(readFileSync(p, 'utf8'));
  d.speckit.tested = version;
  d.speckit.range = nextRange(d.speckit.range, version);
  d.speckit.install = `uv tool install specify-cli==${version}`;
  writeFileSync(p, JSON.stringify(d, null, 2) + '\n');
  // fe-setup drafts the profile of a new repo from this template, so it pins what compat tests.
  const t = join(root, 'templates', 'profile.example.json');
  const s = readFileSync(t, 'utf8');
  const pin = /("versions":\s*\{[^}]*"speckit":\s*")[^"]*"/;
  if (!pin.test(s)) throw new Error(`versions.speckit not found in ${t}`);
  writeFileSync(t, s.replace(pin, `$1${version}"`));
}

// Open bot PRs to close: main already tests that Spec Kit or a newer one, or a newer PR replaces it.
// A passing PR is never replaced by a newer BREAKING one; PRs from forks or carrying anyone else's commits are left to people.
export function stalePrs(prs, tested) {
  const bot = prs
    .filter((p) => !p.isCrossRepository && p.headRefName.startsWith(BRANCH_PREFIX))
    .map((p) => ({ ...p, version: p.headRefName.slice(BRANCH_PREFIX.length), breaking: p.title.startsWith('BREAKING') }))
    .filter((p) => PLAIN.test(p.version));
  const out = [];
  for (const p of bot) {
    const ownOnly = (p.commits || []).every((c) => (c.authors || []).every((a) => a.email === BOT_EMAIL));
    if (!ownOnly) continue;
    if (compare(p.version, tested) <= 0) {
      out.push({ number: p.number, branch: p.headRefName, reason: `main already tests Spec Kit ${tested}.` });
      continue;
    }
    const newer = bot
      .filter((q) => compare(q.version, p.version) > 0 && (!q.breaking || p.breaking))
      .sort((a, b) => compare(b.version, a.version))[0];
    if (newer) out.push({ number: p.number, branch: p.headRefName, reason: `Superseded by #${newer.number} (Spec Kit ${newer.version}).` });
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'bump') bump(process.cwd(), arg);
  else if (cmd === 'stale') {
    for (const s of stalePrs(JSON.parse(readFileSync(0, 'utf8')), arg)) console.log(`${s.number}\t${s.branch}\t${s.reason}`);
  } else {
    console.error('usage: speckit-bot.mjs bump <X.Y.Z> | stale <tested> < prs.json');
    process.exit(2);
  }
}
