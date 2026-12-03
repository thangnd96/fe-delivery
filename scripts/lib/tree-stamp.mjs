// A cheap stamp of the working tree (paths git reports as changed or untracked, with each file's
// size and mtime), taken before a read-only agent's Bash call and compared after it, so only a
// change made during that call is reported. Ignored files and the plugin's own artifact paths
// (specs/, .fe-delivery/, pilothify-out/, …) are left out.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isArtifactPath, zones } from './paths.mjs';
import { readJson, writeJson } from './state.mjs';

export function treeStamp(root) {
  const res = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'], { cwd: root, encoding: 'utf8', timeout: 10000, maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) return null;
  const stamp = {};
  for (const entry of res.stdout.split('\0').filter(Boolean)) {
    const path = entry.slice(3);
    if (isArtifactPath(path)) continue;
    try {
      const st = statSync(join(root, path));
      stamp[path] = `${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
      stamp[path] = 'missing';
    }
  }
  return stamp;
}

// Paths whose state differs between two stamps.
export function stampChanges(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]);
}

const stampFile = (key, input) => {
  const id = input.tool_use_id || createHash('sha256').update(String(input.tool_input?.command || '')).digest('hex').slice(0, 16);
  return join(zones.hook(key), 'read-only-stamps', `${String(id).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)}.json`);
};

export function saveStamp(key, input, root) {
  const stamp = treeStamp(root);
  if (!stamp) return;
  const file = stampFile(key, input);
  writeJson(file, { at: Date.now(), stamp });
  // A call that failed gets no PostToolUse: its stamp is dropped after a day.
  try {
    for (const name of readdirSync(dirname(file))) {
      const other = join(dirname(file), name);
      if (Date.now() - statSync(other).mtimeMs > 24 * 3600 * 1000) rmSync(other, { force: true });
    }
  } catch {
    // nothing to prune
  }
}

// The stamp saved for this call, removed once read (null when PreToolUse saved none).
export function takeStamp(key, input) {
  const file = stampFile(key, input);
  const saved = readJson(file, null);
  rmSync(file, { force: true });
  return saved?.stamp || null;
}
