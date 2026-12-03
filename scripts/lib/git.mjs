import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

function git(cwd, args, opts = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
      ...opts,
    });
  } catch {
    return null;
  }
}

export function toplevel(cwd) {
  const out = git(cwd, ['rev-parse', '--show-toplevel']);
  if (!out) return null;
  try {
    return realpathSync(out.trim());
  } catch {
    return resolve(out.trim());
  }
}

export function commonDir(cwd) {
  const out = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return out ? out.trim() : null;
}

export function head(cwd) {
  const out = git(cwd, ['rev-parse', 'HEAD']);
  return out ? out.trim() : null;
}

const SHA = /^[0-9a-f]{40,64}$/;

// HEAD's commit read from the git directory of the repository at `root`, without spawning git
// (worktrees and packed refs included); null when it cannot be read that way.
export function headFromFiles(root) {
  try {
    let dir = join(root, '.git');
    if (statSync(dir).isFile()) {
      const m = readFileSync(dir, 'utf8').match(/^gitdir:\s*(.+?)\s*$/m);
      if (!m) return null;
      dir = resolve(root, m[1]);
    }
    const text = readFileSync(join(dir, 'HEAD'), 'utf8').trim();
    if (SHA.test(text)) return text;
    const ref = text.match(/^ref:\s*(\S+)$/)?.[1];
    if (!ref) return null;
    let common = dir;
    try {
      common = resolve(dir, readFileSync(join(dir, 'commondir'), 'utf8').trim());
    } catch {
      common = dir;
    }
    for (const d of new Set([dir, common])) {
      try {
        const sha = readFileSync(join(d, ref), 'utf8').trim();
        if (SHA.test(sha)) return sha;
      } catch {
        // not a loose ref here
      }
    }
    for (const line of readFileSync(join(common, 'packed-refs'), 'utf8').split('\n')) {
      const [sha, name] = line.trim().split(' ');
      if (name === ref && SHA.test(sha)) return sha;
    }
  } catch {
    return null;
  }
  return null;
}

export function statusPaths(cwd) {
  const out = git(cwd, ['status', '--porcelain', '-z', '--untracked-files=all']);
  if (!out) return [];
  const paths = [];
  const parts = out.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    const code = entry.slice(0, 2);
    paths.push(entry.slice(3));
    if (code.includes('R') || code.includes('C')) i += 1; // skip rename source
  }
  return paths;
}

// Tracked changes (committed + staged + unstaged) since base.
export function numstat(cwd, base) {
  const out = git(cwd, ['diff', '--numstat', '-z', base]);
  if (out === null) return [];
  const rows = [];
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    const m = part.match(/^(\d+|-)\t(\d+|-)\t(.*)$/s);
    if (!m) continue;
    let path = m[3];
    if (path === '') {
      // rename: next two entries are old and new path
      path = parts[i + 2] || parts[i + 1] || '';
      i += 2;
    }
    rows.push({ path, added: m[1] === '-' ? 0 : Number(m[1]), removed: m[2] === '-' ? 0 : Number(m[2]) });
  }
  return rows;
}

// Paths that differ from base, with renames split into a deletion and an addition.
export function changedPaths(cwd, base) {
  const out = git(cwd, ['diff', '--name-only', '-z', '--no-renames', base]);
  return out ? out.split('\0').filter(Boolean) : [];
}

export function untracked(cwd) {
  const out = git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  return out ? out.split('\0').filter(Boolean) : [];
}

// Added lines since base, grouped by hunk: [{ path, start, lines }] where `start` is the
// first line number of the hunk in the working tree.
export function addedHunks(cwd, base) {
  const out = git(cwd, ['diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', base]);
  if (!out) return [];
  const hunks = [];
  let file = null;
  let hunk = null;
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of out.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (line.startsWith('+')) {
        newLeft -= 1;
        if (hunk) hunk.lines.push(line.slice(1));
      } else if (line.startsWith('-')) oldLeft -= 1;
      continue;
    }
    if (line.startsWith('+++ ')) {
      file = line.startsWith('+++ b/') ? line.slice(6) : null;
    } else if (line.startsWith('@@')) {
      const m = line.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!m) continue;
      oldLeft = m[1] === undefined ? 1 : Number(m[1]);
      newLeft = m[3] === undefined ? 1 : Number(m[3]);
      hunk = file ? { path: file, start: Number(m[2]), lines: [] } : null;
      if (hunk) hunks.push(hunk);
    }
  }
  return hunks.filter((h) => h.lines.length);
}

export function addedLines(cwd, base) {
  return addedHunks(cwd, base).flatMap((h) => h.lines.map((text) => ({ path: h.path, text })));
}
