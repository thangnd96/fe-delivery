// A draft profile read from the repository itself, for fe-setup: package manager, the real
// check scripts, the dev server, Jira keys seen in history, and the template's risk globs that
// match files the repository has. The user reviews it before `fe install`.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { matchAny } from './glob.mjs';

const readJsonFile = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

function git(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024, timeout: 15000 });
  } catch {
    return '';
  }
}

const LOCKFILES = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['package-lock.json', 'npm']];
const SCRIPT_NAMES = {
  typecheck: ['typecheck', 'type-check', 'tsc', 'check-types', 'types'],
  lint: ['lint', 'eslint'],
  test: ['test:run', 'test:ci', 'test:unit', 'test'],
  build: ['build'],
};
// A UI test that runs to the end on its own, recognised by what the script runs, not its name:
// `vitest --ui`, `cypress open` or `playwright test --ui` start an interactive tool and never exit.
const UI_TEST = /\b(?:playwright\s+test|test-storybook|cypress\s+run|wdio\s+run|testcafe)\b/;
const INTERACTIVE = /(?:\s--ui\b|\s--watch\b|\bwatch\b|\bcypress\s+open\b|\s--headed\b|\s--debug\b|\s--live\b)/;
const DEV_URLS = [['@rspack/cli', 'http://localhost:8080'], ['next', 'http://localhost:3000'], ['astro', 'http://localhost:4321'], ['@sveltejs/kit', 'http://localhost:5173'], ['vite', 'http://localhost:5173'], ['react-scripts', 'http://localhost:3000'], ['@rsbuild/core', 'http://localhost:3000'], ['webpack-dev-server', 'http://localhost:8080']];

// Spec Kit item ids and standards that look like ticket keys.
const NOT_TICKETS = new Set(['FR', 'NFR', 'SC', 'US', 'AC', 'EC', 'CHK', 'T', 'UTF', 'ISO', 'RFC', 'ES', 'SHA', 'HTTP', 'WCAG', 'CVE', 'ERR', 'TS', 'V']);

const run = (pm, script) => (pm === 'npm' ? `npm run ${script}` : `${pm} ${script}`);

// Ticket keys in recent commit subjects and branch names, most frequent first.
function jiraKeys(root) {
  const text = `${git(root, ['log', '-500', '--format=%s'])}\n${git(root, ['branch', '-a', '--format=%(refname:short)'])}`;
  const seen = new Map();
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Z][A-Z0-9]{1,9})-\d+(?![0-9])/g)) {
    if (!NOT_TICKETS.has(m[1])) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  }
  return [...seen].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
}

export function suggestProfile(root, template, compat = {}) {
  const pkg = readJsonFile(join(root, 'package.json')) || {};
  const pm = LOCKFILES.find(([f]) => existsSync(join(root, f)))?.[1] || 'npm';
  const scripts = pkg.scripts || {};
  const checks = {};
  for (const [kind, names] of Object.entries(SCRIPT_NAMES)) {
    const name = names.find((n) => scripts[n]);
    checks[kind] = name ? run(pm, name) : null;
  }
  if (checks.test && /\bvitest\b(?!.*\brun\b)/.test(scripts[SCRIPT_NAMES.test.find((n) => scripts[n])] || '')) checks.test = `${checks.test}${pm === 'npm' ? ' --' : ''} --run`;
  const uiScript = Object.keys(scripts).find((n) => UI_TEST.test(scripts[n]) && !INTERACTIVE.test(` ${scripts[n]}`));
  checks.ui_smoke = uiScript ? run(pm, uiScript) : null;
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const devScript = scripts.dev || scripts.start || '';
  const port = devScript.match(/(?:\bPORT=|--port[= ])(\d{2,5})/)?.[1];
  const framework = DEV_URLS.find(([d]) => deps[d]);
  const url = port ? `http://localhost:${port}` : framework?.[1] || null;
  const tracked = git(root, ['ls-files']).split('\n').filter(Boolean);
  const keep = (globs) => globs.filter((g) => tracked.some((f) => matchAny([g], f)));
  const riskGlobs = {};
  for (const [category, globs] of Object.entries(template.risk?.globs || {})) {
    const found = keep(globs);
    if (found.length) riskGlobs[category] = found;
  }
  const monorepo = existsSync(join(root, 'pnpm-workspace.yaml')) || existsSync(join(root, 'turbo.json')) || existsSync(join(root, 'nx.json')) || Boolean(pkg.workspaces);
  const ignore = (template.comments?.ignore || []).filter((g) => tracked.some((f) => matchAny([g], f)));
  const profile = structuredClone(template);
  profile.project = { name: pkg.name || basename(root), package_manager: pm, monorepo };
  profile.jira = { ...(profile.jira || {}), project_keys: jiraKeys(root) };
  profile.checks = checks;
  profile.dev = { ...(profile.dev || {}), start: scripts.dev ? run(pm, 'dev') : scripts.start ? run(pm, 'start') : null, url };
  profile.risk = { ...(profile.risk || {}), globs: riskGlobs };
  profile.comments = { enforce: 'warn', ignore };
  if (compat.speckit?.tested || compat.pilothify?.tested) profile.versions = { speckit: compat.speckit?.tested, pilothify: compat.pilothify?.tested };
  const notes = [
    ...Object.entries(checks).filter(([k, v]) => !v && k !== 'ui_smoke').map(([k]) => `no "${k}" script found: checks.${k} is null`),
    checks.ui_smoke
      ? `checks.ui_smoke runs ${checks.ui_smoke} as the L2 UI check when the UI changed; it needs the dev server or a build the script starts itself (check it)`
      : 'no UI test script found (e2e, playwright, storybook test): L2 stays with the fe-verifier; set checks.ui_smoke when the repository has one',
    ...(profile.jira.project_keys.length ? [] : ['no ticket keys found in history: jira.project_keys is empty (ask the user)']),
    ...(url ? [] : ['dev server URL not recognised: set dev.url']),
    ...(url && !port ? [`dev.url ${url} is ${framework[0]}'s default port; check it (a host app or proxy may serve the page elsewhere)`] : []),
    ...(port ? [`dev.url uses the port in the dev script (${port}); a micro-frontend served through a host app needs the host's URL instead`] : []),
    ...(profile.jira.project_keys.length ? [`ticket keys from git history: ${profile.jira.project_keys.join(', ')} (check them)`] : []),
    `risk globs kept: ${Object.keys(riskGlobs).join(', ') || 'none'} (template globs with no matching file were dropped; add the repository's own hot spots)`,
  ];
  return { profile, notes };
}
