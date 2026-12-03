// G11 — smart comments: few, about the code as it is, never context. A new comment is flagged
// when it records context (cites a ticket, spec, Figma node or review, names who asked,
// narrates a change, gives the reason behind a decision or a workaround, leaves a TODO-style
// note, speaks as "we") or when it only repeats the code line it sits on or above.
// A comment counts as new when the file has more copies of it than before the edit and than at
// the base revision. While an edit is made, a comment some other file had at the base revision
// (texts of 12+ characters) is taken as moved with its code; over a run only a comment that
// left another file counts as moved. An edit of an older comment is judged on the
// sentences it wrote words into.
// Tool directives (eslint, @ts-*, prettier, webpack magic comments, …) and paths in profile
// comments.ignore are exempt.
// Levels (profile comments.enforce): warn (default) tells the agent how to fix each flagged
// comment and lists them in the report; block also denies edits that add context comments and
// keeps a run from ending while its diff has them; off does nothing. A comment that repeats the
// code is only ever advice.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { headFromFiles } from './git.mjs';
import { matchAny } from './glob.mjs';
import { zones } from './paths.mjs';
import { readJson, writeJson } from './state.mjs';
import { commentSyntax, extractComments, isDirective } from './comment-scan.mjs';
import { MIN_MOVED, REPEATS_CODE, commentHits, freshView, insertedRanges, isContextHit, withCode, withPrevious } from './comment-detect.mjs';

export const COMMENT_LEVELS = ['off', 'warn', 'block'];

export function commentsLevel(profile) {
  const v = profile?.comments?.enforce;
  return COMMENT_LEVELS.includes(v) ? v : 'warn';
}

export function commentsIgnored(profile, rel) {
  return matchAny(profile?.comments?.ignore || [], rel);
}

const STRICTNESS = { off: 0, warn: 1, block: 2 };

// .fe-delivery/profile.json as committed at HEAD (null when HEAD has none), cached per HEAD
// commit in the hook zone of `repoKey`.
export function committedProfile(root, repoKey) {
  const sha = repoKey ? headFromFiles(root) : null;
  const cache = sha ? join(zones.hook(repoKey), 'committed-profile.json') : null;
  if (cache) {
    const hit = readJson(cache);
    if (hit?.head === sha) return hit.profile;
  }
  const r = spawnSync('git', ['show', 'HEAD:.fe-delivery/profile.json'], { cwd: root, encoding: 'utf8', timeout: 5000 });
  let profile = null;
  if (r.status === 0) {
    try {
      profile = JSON.parse(r.stdout);
    } catch {
      profile = null;
    }
  } else if (!/does not exist|exists on disk, but not in/.test(r.stderr || '')) {
    return null;
  }
  if (cache) {
    try {
      writeJson(cache, { head: sha, profile });
    } catch {
      // The hook zone is not writable here (the Bash sandbox): read it uncached next time.
    }
  }
  return profile;
}

// The comment settings that apply: the stricter of `profile` and the profile committed at HEAD,
// so an uncommitted edit of .fe-delivery/profile.json cannot loosen G11. `enforce` takes the
// stricter level; `ignore` keeps only globs both have.
export function withCommittedComments(root, profile, repoKey = null) {
  if (!profile) return profile;
  const committed = committedProfile(root, repoKey);
  if (!committed || typeof committed !== 'object') return profile;
  const a = commentsLevel(profile);
  const b = commentsLevel(committed);
  const enforce = STRICTNESS[a] >= STRICTNESS[b] ? a : b;
  const theirs = new Set(Array.isArray(committed.comments?.ignore) ? committed.comments.ignore : []);
  const ignore = (Array.isArray(profile.comments?.ignore) ? profile.comments.ignore : []).filter((g) => theirs.has(g));
  return { ...profile, comments: { ...(profile.comments || {}), enforce, ignore } };
}

export * from './comment-scan.mjs';
export * from './comment-detect.mjs';

// ---------- which comments are new ----------
function countTexts(units) {
  const m = new Map();
  for (const u of units) m.set(u.text, (m.get(u.text) || 0) + 1);
  return m;
}

// Units of `after` that `before` does not have (multiset by normalised text), the texts
// `before` has that `after` lost, and those lost units (`removedUnits`).
export function diffComments(before, after) {
  const left = countTexts(before);
  const added = [];
  for (const u of after) {
    const n = left.get(u.text) || 0;
    if (n > 0) left.set(u.text, n - 1);
    else added.push(u);
  }
  const removed = [];
  const removedUnits = [];
  for (const [text, n] of left) for (let i = 0; i < n; i += 1) removed.push(text);
  const pending = new Map(left);
  for (let k = before.length - 1; k >= 0; k -= 1) {
    const n = pending.get(before[k].text) || 0;
    if (n > 0) {
      removedUnits.unshift(before[k]);
      pending.set(before[k].text, n - 1);
    }
  }
  return { added, removed, removedUnits };
}

// Comment texts of the paths that are dirty now, for a run's baseline.
export function commentBaseline(root, paths, limit = 500) {
  const out = {};
  for (const path of paths.filter((p) => commentSyntax(p)).slice(0, limit)) {
    const text = readText(join(root, path));
    if (text) out[path] = extractComments(text, commentSyntax(path)).map((u) => u.text);
  }
  return out;
}

// New comments of `newText`, each with the code it annotates when it has one.
export function addedComments(oldText, newText, syntax) {
  const d = diffComments(extractComments(oldText || '', syntax), withCode(extractComments(newText || '', syntax), newText));
  return withPrevious(d.added, d.removedUnits);
}

function readText(file) {
  try {
    if (statSync(file).size > 2 * 1024 * 1024) return null;
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

const str = (v) => (typeof v === 'string' ? v : '');

function replaceIn(text, from, to, all) {
  if (from === '') return text === '' ? to : null;
  if (!text.includes(from)) return null;
  return all ? text.split(from).join(to) : text.replace(from, () => to);
}

function editsOf(tool, ti) {
  if (tool === 'Edit') return [{ old_string: ti.old_string, new_string: ti.new_string, replace_all: ti.replace_all }];
  if (tool === 'MultiEdit') return Array.isArray(ti.edits) ? ti.edits.filter((e) => e && typeof e === 'object') : [];
  return [];
}

// The file content an Edit, MultiEdit or Write would produce, or null when an old_string is
// not found as written (Claude Code also matches after normalising quotes and whitespace).
export function simulateEdit(current, tool, toolInput) {
  const ti = toolInput || {};
  if (tool === 'Write') return str(ti.content);
  let text = current;
  for (const e of editsOf(tool, ti)) {
    text = replaceIn(text, str(e.old_string), str(e.new_string), e.replace_all === true);
    if (text === null) return null;
  }
  return text;
}

const straightQuotes = (t) => t.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"');

function quoteless(tool, ti) {
  if (tool === 'Write') return ti;
  const fix = (e) => ({ ...e, old_string: straightQuotes(str(e.old_string)), new_string: straightQuotes(str(e.new_string)) });
  return tool === 'Edit' ? fix(ti) : { ...ti, edits: editsOf(tool, ti).map(fix) };
}

const lf = (t) => t.replace(/\r\n/g, '\n');

// simulateEdit, retried as Claude Code matches: with straight quotes, then with LF line
// endings; null when none applies.
export function simulateEditLoose(current, tool, toolInput) {
  const ti = toolInput || {};
  const next = simulateEdit(current, tool, ti) ?? simulateEdit(straightQuotes(current), tool, quoteless(tool, ti));
  if (next !== null) return next;
  const unix = (e) => ({ ...e, old_string: lf(str(e.old_string)), new_string: lf(str(e.new_string)) });
  const tiLf = tool === 'Write' ? ti : tool === 'Edit' ? unix(ti) : { ...ti, edits: editsOf(tool, ti).map(unix) };
  return simulateEdit(lf(current), tool, tiLf) ?? simulateEdit(straightQuotes(lf(current)), tool, quoteless(tool, tiLf));
}

export function commentsAddedByEdit(root, rel, tool, toolInput) {
  const syntax = commentSyntax(rel);
  if (!syntax) return [];
  const current = readText(join(root, rel));
  if (current === null) return [];
  const ti = toolInput || {};
  const next = simulateEdit(current, tool, ti);
  if (next !== null) return addedComments(current, next, syntax);
  const flat = straightQuotes(current);
  const nextFlat = simulateEdit(flat, tool, quoteless(tool, ti));
  if (nextFlat !== null) return addedComments(flat, nextFlat, syntax);
  return editsOf(tool, ti).flatMap((e) => addedComments(str(e.old_string), str(e.new_string), syntax));
}

// Blob contents at `rev` for each path (null when absent), in one `git cat-file --batch`.
export function filesAtRevision(root, rev, paths) {
  const out = new Map(paths.map((p) => [p, null]));
  if (!rev || !paths.length) return out;
  const res = spawnSync('git', ['cat-file', '--batch'], {
    cwd: root, input: paths.map((p) => `${rev}:${p}\n`).join(''), maxBuffer: 256 * 1024 * 1024, timeout: 15000,
  });
  if (res.status !== 0 || !res.stdout) return out;
  const buf = res.stdout;
  let pos = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, pos);
    if (nl < 0) break;
    const header = buf.subarray(pos, nl).toString('utf8');
    pos = nl + 1;
    const m = header.match(/^[0-9a-f]+ (\w+) (\d+)$/);
    if (!m) continue;
    const size = Number(m[2]);
    const body = buf.subarray(pos, pos + size);
    pos += size + 1;
    if (m[1] === 'blob' && size <= 2 * 1024 * 1024) out.set(p, body.toString('utf8'));
  }
  return out;
}


// Texts of `units` (12+ characters) that some file at `rev` other than `exclude` has as a whole comment.
export function textsAtRevision(root, rev, units, exclude = new Set()) {
  const wanted = units.filter((u) => u.text.length >= MIN_MOVED && u.probe);
  const found = new Set();
  if (!rev || !wanted.length) return found;
  let files = [];
  try {
    const probes = [...new Set(wanted.map((u) => u.probe))];
    const out = execFileSync('git', ['grep', '-I', '-F', '-l', '-z', '--no-color', ...probes.flatMap((p) => ['-e', p]), rev, '--'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000, maxBuffer: 16 * 1024 * 1024,
    });
    files = out.split('\0').filter(Boolean).map((l) => l.slice(rev.length + 1)).filter((p) => commentSyntax(p) && !exclude.has(p)).slice(0, 50);
  } catch {
    return found;
  }
  const texts = new Set(wanted.map((u) => u.text));
  for (const [path, body] of filesAtRevision(root, rev, files)) {
    if (body === null) continue;
    for (const u of extractComments(body, commentSyntax(path))) if (texts.has(u.text)) found.add(u.text);
  }
  return found;
}

// ---------- which new comments record context ----------
// Units an edit adds to `path` that are not back from `rev`: the file had more copies of the
// text at `rev` than it has now, or (12+ characters) another file had it there.
function exemptByBase(root, rev, path, units) {
  const syntax = commentSyntax(path);
  const body = filesAtRevision(root, rev, [path]).get(path);
  const left = body === null ? new Map() : countTexts(extractComments(body, syntax));
  for (const [text, n] of countTexts(extractComments(readText(join(root, path)) || '', syntax))) left.set(text, (left.get(text) || 0) - n);
  const kept = units.filter((u) => {
    const n = left.get(u.text) || 0;
    if (n > 0) left.set(u.text, n - 1);
    return n <= 0;
  });
  const moved = textsAtRevision(root, rev, kept, new Set([path]));
  return kept.filter((u) => !moved.has(u.text));
}

const withHits = (u, keys) => ({ ...u, hits: commentHits(u, keys) });

// A flagged comment for messages and the run state: where it is, its text, what to quote.
const flaggedItem = (u, path) => {
  const view = freshView(u);
  return { path, line: view.line, text: u.text.slice(0, 300), ...(view.shown ? { shown: view.shown.slice(0, 300) } : {}), hits: u.hits };
};

// New comments of one edit to fix (context, or repeating the code): [{ path, line, text, hits }].
export function flaggedInEdit(ctx, rel, units, rev) {
  const keys = ctx.profile?.jira?.project_keys;
  const candidates = units.map((u) => withHits(u, keys)).filter((u) => u.hits.length);
  if (!candidates.length) return [];
  return exemptByBase(ctx.root, rev, rel, candidates).map((u) => flaggedItem(u, rel));
}

// An added unit that wrote words: not only an older comment joined with another or cut apart.
const writesWords = (u) => u.previous === undefined || insertedRanges(u.previous, u.text).length > 0;

// The comments a run added since `base` in `paths` (changed and untracked files), copies of
// comments that other files still have included. `baseline` maps the paths that were dirty when
// the run started to their comment texts then.
export function commentsInRun(root, base, paths, { profile, baseline = {} }) {
  const files = [...new Set([...paths, ...Object.keys(baseline)])].filter((p) => commentSyntax(p) && !commentsIgnored(profile, p));
  const atBase = filesAtRevision(root, base, files.filter((p) => !baseline[p]));
  const added = [];
  const removed = new Map();
  for (const path of files) {
    const now = readText(join(root, path));
    if (now === null) continue;
    const syntax = commentSyntax(path);
    const body = atBase.get(path);
    const before = baseline[path] ? baseline[path].map((text) => ({ text })) : body ? extractComments(body, syntax) : [];
    const d = diffComments(before, withCode(extractComments(now, syntax), now));
    for (const u of withPrevious(d.added, d.removedUnits)) if (!isDirective(u.text)) added.push({ ...u, path });
    for (const t of d.removed) removed.set(t, (removed.get(t) || 0) + 1);
  }
  const notMoved = [];
  for (const u of added) {
    const n = removed.get(u.text) || 0;
    if (n > 0) removed.set(u.text, n - 1);
    else notMoved.push(u);
  }
  const keys = profile?.jira?.project_keys;
  const items = notMoved.filter(writesWords).map((u) => flaggedItem(withHits(u, keys), u.path));
  const context = items.filter((i) => i.hits.some(isContextHit));
  const repeats = items.filter((i) => i.hits.length && !i.hits.some(isContextHit));
  return {
    added: items.length,
    context_count: context.length,
    context: context.slice(0, MAX_ITEMS),
    repeats_count: repeats.length,
    repeats: repeats.slice(0, 200),
    items: items.slice(0, 200),
  };
}

const MAX_ITEMS = 5000;

// ---------- messages ----------
export function quoteComment(text, max = 120) {
  const t = String(text || '');
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
}

export function describeHits(hits) {
  return hits.map((h) => `${h.label} ("${h.match}")`).join(', ');
}

// The first `max` comments in full; the rest by location, so none goes unseen.
export function describeComments(list, max = 20) {
  const at = (u) => (u.path ? `${u.path}${u.line ? `:${u.line}` : ''}` : '');
  const shown = list.slice(0, max).map((u) => {
    const where = at(u) ? `${at(u)} ` : '';
    return `${where}${quoteComment(u.shown ?? u.text)}${u.hits?.length ? ` (${describeHits(u.hits)})` : ''}`;
  });
  const rest = list.slice(max);
  if (rest.length) {
    const places = rest.slice(0, 200).map(at).filter(Boolean);
    shown.push(`and ${rest.length} more${places.length ? ` at ${places.join(', ')}${rest.length > 200 ? ', …' : ''}` : ''}`);
  }
  return shown.join('; ');
}

export const G11_RULE = 'Write few comments, each worth reading. Comment only where a reader of the code alone would misread it '
  + 'or lose time: a non-obvious invariant, edge case, unit, ordering or formula, or a lasting fact the code depends on '
  + '(an API contract, a browser behaviour). Say it about the code as it is now, so it stays true until that code changes. '
  + 'Never repeat what the code already says or narrate your steps, and never record context: tickets, spec items, '
  + 'Figma nodes, reviews, who asked, what changed or was fixed, reasons behind a decision, workarounds, TODO/FIXME/NOTE, "we".';

const ADVICE = {
  'ticket or spec reference': 'drop the reference; if a reader needs the rule, state the rule itself',
  'who asked for it': 'say what the code does, not who asked for it; the spec and the ticket hold that',
  'change history': 'describe the code as it is now; what changed or was fixed belongs in the commit message',
  'reason for a decision': 'drop decision reasons, workarounds and "do not touch" warnings; if the code depends on a lasting fact (an API contract, a browser behaviour), state that fact',
  'note or TODO': 'finish the work, or tell the user, instead of leaving a TODO/FIXME; drop NOTE/IMPORTANT labels',
  'written as "we"': 'say what the code does, not what we did or decided',
  [REPEATS_CODE]: 'delete it; the code already says this',
};

// How to fix the flagged comments, one line per kind of problem they have.
export function adviceFor(list) {
  const labels = [...new Set(list.flatMap((u) => (u.hits || []).map((h) => h.label)))].filter((l) => ADVICE[l]);
  return labels.length ? `How to fix: ${labels.map((l) => `${l} → ${ADVICE[l]}`).join('; ')}.` : '';
}
