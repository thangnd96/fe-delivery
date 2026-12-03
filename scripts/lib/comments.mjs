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
import { extname, join } from 'node:path';
import { headFromFiles } from './git.mjs';
import { matchAny } from './glob.mjs';
import { zones } from './paths.mjs';
import { readJson, writeJson } from './state.mjs';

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

const JS = { line: true, block: true, html: false, regex: true };
const STYLE = { line: true, block: true, html: false, style: true };
const CSS = { line: false, block: true, html: false, style: true };
const MARKUP = { line: true, block: true, html: true, regex: true, urlParen: true };
const HASH = { hash: true };
const SYNTAX = {
  '.ts': JS, '.tsx': JS, '.mts': JS, '.cts': JS, '.js': JS, '.jsx': JS, '.mjs': JS, '.cjs': JS, '.jsonc': JS, '.json5': JS,
  '.scss': STYLE, '.sass': STYLE, '.less': STYLE, '.styl': STYLE,
  '.css': CSS, '.pcss': CSS, '.postcss': CSS,
  '.vue': MARKUP, '.svelte': MARKUP, '.astro': MARKUP, '.html': MARKUP, '.htm': MARKUP,
  '.mdx': { line: false, block: true, html: true, mdx: true },
  '.yml': HASH, '.yaml': HASH, '.sh': HASH, '.bash': HASH, '.zsh': HASH, '.graphql': HASH, '.gql': HASH, '.toml': HASH,
};
const JSON_WITH_COMMENTS = /(?:^|\/)(?:[tj]sconfig[^/]*|\.vscode\/[^/]+|\.eslintrc|\.babelrc|\.swcrc)\.json$/;

export function commentSyntax(rel) {
  const p = String(rel || '');
  if (JSON_WITH_COMMENTS.test(p)) return JS;
  return SYNTAX[extname(p).toLowerCase()] || null;
}

export const normalizeComment = (s) => String(s ?? '').replace(/^[\s*!/]+/, '').replace(/\s+/g, ' ').trim();

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const URL_SCHEME_BEFORE = /[A-Za-z][A-Za-z0-9+.-]*:$/;
const CSS_TEMPLATE_TAG = /(?:\bstyled(?:\.[A-Za-z]\w*|\([^)]*\))(?:\.attrs\([^)]*\))?|\bcss|\bkeyframes|\bcreateGlobalStyle|\binjectGlobal)\s*$/;
const REGEX_PREV_CHAR = '(,=:[!&|?{;*%~^';
const REGEX_PREV_WORD = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
const LOOKBACK = 120;

// End index of a regex literal starting at raw[i] === '/', or -1 when the slash is not one.
function regexEnd(raw, i) {
  if (raw[i + 1] === '>') return -1;
  let j = i - 1;
  while (j >= 0 && (raw[j] === ' ' || raw[j] === '\t')) j -= 1;
  const prev = j >= 0 ? raw[j] : '';
  const arrow = prev === '>' && raw[j - 1] === '=';
  const unary = (prev === '+' || prev === '-') && raw[j - 1] !== prev;
  const prevOk = j < 0 || arrow || unary || REGEX_PREV_CHAR.includes(prev) || REGEX_PREV_WORD.test(raw.slice(Math.max(0, j - 11), j + 1));
  if (!prevOk) return -1;
  let inClass = false;
  for (let k = i + 1; k < raw.length && k < i + 500; k += 1) {
    const c = raw[k];
    if (c === '\\') k += 1;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      if (raw[k + 1] === '/' || raw[k + 1] === '*') return -1;
      let e = k + 1;
      while (e < raw.length && /[a-z]/i.test(raw[e])) e += 1;
      return e;
    }
  }
  return -1;
}

// A quote opens a string only when the same line closes it; `'90s` or `it's` in markup text does not.
function closesOnLine(raw, from, q) {
  if (raw.length > 4000) return true;
  for (let k = from; k < raw.length; k += 1) {
    if (raw[k] === '\\') k += 1;
    else if (raw[k] === q) return true;
  }
  return false;
}

// Comment units of a whole file: one per line comment, one per block or HTML comment, with
// 1-based line numbers. The scanner tracks strings, template literals with their `${…}`
// expressions, and regex literals. `//` that belongs to a URL (scheme, `=//`, `(//` in styles)
// or follows a backslash is not a comment. CSS comments inside styled-components / emotion
// templates count. Full-line line comments on consecutive lines form one unit (a paragraph),
// unless one of them is a bare directive; `endLine` is the unit's last line.
export function extractComments(text, syntax) {
  const units = [];
  const stack = [{ type: 'code', depth: 0 }];
  let mode = null;
  let cur = null;
  let prevLine = null;
  let skipUntil = null;
  const lines = String(text ?? '').split('\n');
  const lineComment = (raw, i, skip, ln) => {
    let body = raw.slice(i + skip);
    if (syntax.html) {
      const end = body.indexOf('</script');
      if (end >= 0) body = body.slice(0, end);
    }
    const fullLine = raw.slice(0, i).trim() === '';
    const last = units[units.length - 1];
    const own = normalizeComment(body);
    if (fullLine && own && prevLine?.line === ln - 1 && prevLine.unit === last && !isDirective(last.text) && !isDirective(own)) {
      last.text = `${last.text} ${own}`;
      last.lines.push(own);
      const part = body.replace(/^[\s*!/]+/, '').trim();
      if (part.length > last.probe.length) last.probe = part;
      last.endLine = ln;
      prevLine = { line: ln, unit: last };
      return;
    }
    const pushed = pushUnit(units, { line: ln, kind: 'line', parts: [body] });
    prevLine = fullLine && pushed ? { line: ln, unit: pushed } : null;
  };
  for (let idx = 0; idx < lines.length; idx += 1) {
    const raw = lines[idx];
    const ln = idx + 1;
    if (idx === 0 && raw.startsWith('#!')) continue;
    if (skipUntil) {
      if (skipUntil.test(raw)) skipUntil = null;
      continue;
    }
    if (syntax.mdx && !mode && /^\s*(```|~~~)/.test(raw)) {
      skipUntil = new RegExp(`^\\s*${raw.trim().slice(0, 3)}\\s*$`);
      continue;
    }
    if (syntax.hash && !mode) {
      const doc = raw.match(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1/);
      if (doc) skipUntil = new RegExp(`^\\s*${doc[2]}\\s*$`);
    }
    let i = 0;
    while (i < raw.length) {
      if (mode) {
        const endTok = mode === 'html' ? '-->' : '*/';
        const end = raw.indexOf(endTok, i);
        if (end < 0) {
          cur.parts.push(raw.slice(i));
          i = raw.length;
        } else {
          cur.parts.push(raw.slice(i, end));
          cur.endLine = ln;
          pushUnit(units, cur);
          cur = null;
          mode = null;
          i = end + endTok.length;
        }
        continue;
      }
      const top = stack[stack.length - 1];
      const ch = raw[i];
      if (top.type === 'str') {
        if (ch === '\\') i += 2;
        else if (raw.startsWith(top.q, i)) {
          stack.pop();
          i += top.q.length;
        } else i += 1;
        continue;
      }
      if (top.type === 'tpl') {
        if (ch === '\\') i += 2;
        else if (ch === '`') {
          stack.pop();
          i += 1;
        } else if (ch === '$' && raw[i + 1] === '{') {
          stack.push({ type: 'code', depth: 0 });
          i += 2;
        } else if (top.css && raw.startsWith('/*', i)) {
          mode = 'block';
          cur = { line: ln, kind: 'block', parts: [] };
          i += 2;
        } else i += 1;
        continue;
      }
      if (syntax.hash) {
        if (raw.startsWith('"""', i)) {
          stack.push({ type: 'str', q: '"""' });
          i += 3;
          continue;
        }
        if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
          let skip = 1;
          while (raw[i + skip] === '#') skip += 1;
          lineComment(raw, i, skip, ln);
          break;
        }
        if ((ch === '"' || ch === "'") && closesOnLine(raw, i + 1, ch)) {
          stack.push({ type: 'str', q: ch });
          i += 1;
          continue;
        }
        i += 1;
        continue;
      }
      if (syntax.line && raw.startsWith('//', i) && raw[i - 1] !== '\\'
        && !URL_SCHEME_BEFORE.test(raw.slice(Math.max(0, i - 32), i))
        && !(syntax.html && raw[i - 1] === '=') && !((syntax.style || syntax.urlParen) && /url\(\s*$|\($/i.test(raw.slice(Math.max(0, i - 8), i)))) {
        lineComment(raw, i, 2, ln);
        break;
      }
      if (syntax.block && raw.startsWith('/*', i) && !(syntax.mdx && raw[i - 1] !== '{')) {
        mode = 'block';
        cur = { line: ln, kind: 'block', parts: [] };
        i += 2;
        continue;
      }
      if (syntax.html && raw.startsWith('<!--', i)) {
        mode = 'html';
        cur = { line: ln, kind: 'html', parts: [] };
        i += 4;
        continue;
      }
      if (ch === '`' && !syntax.style && !syntax.mdx) {
        stack.push({ type: 'tpl', css: CSS_TEMPLATE_TAG.test(raw.slice(Math.max(0, i - LOOKBACK), i)) });
        i += 1;
        continue;
      }
      if ((ch === '"' || ch === "'") && !(i > 0 && WORD_CHAR.test(raw[i - 1])) && closesOnLine(raw, i + 1, ch)) {
        stack.push({ type: 'str', q: ch });
        i += 1;
        continue;
      }
      if (ch === '{') top.depth += 1;
      else if (ch === '}') {
        if (top.depth === 0 && stack.length > 1) stack.pop();
        else top.depth = Math.max(0, top.depth - 1);
      } else if (ch === '/' && syntax.regex) {
        const end = regexEnd(raw, i);
        if (end > 0) {
          i = end;
          continue;
        }
      }
      i += 1;
    }
    while (stack.length > 1 && stack[stack.length - 1].type === 'str' && stack[stack.length - 1].q.length === 1) stack.pop();
  }
  if (cur) pushUnit(units, cur);
  return units;
}

function pushUnit(units, unit) {
  const lines = unit.parts.map(normalizeComment).filter(Boolean);
  const text = lines.join(' ');
  if (!text) return null;
  const probe = unit.parts
    .map((p) => p.replace(/^[\s*!/]+/, '').trim())
    .reduce((a, b) => (b.length > a.length ? b : a), '');
  const out = { line: unit.line, endLine: unit.endLine ?? unit.line, kind: unit.kind, text, probe, lines };
  units.push(out);
  return out;
}

// Pure tool directives, matched whole: a directive followed by free text (an eslint `-- reason`,
// a `@ts-expect-error <why>`, a named #region) is a comment like any other.
const ESLINT_SINGLE_WORD_RULES = 'camelcase|complexity|curly|eqeqeq|indent|quotes|radix|semi|strict|yoda';
const RULE_NAME = `(?:[\\w@.]+(?:[-/][\\w@.]+)+|${ESLINT_SINGLE_WORD_RULES})`;
const RULE_LIST = `${RULE_NAME}(?:\\s*,\\s*${RULE_NAME})*`;
const CONFIG_VALUE = '(?:\\[[^\\]]*\\]|"[^"\\s]*"|\'[^\'\\s]*\'|\\d+|off|warn|error|true|false)';
const NO_PROSE = '(?![^}]*\\b[A-Za-z]+ [A-Za-z]+ [A-Za-z]+\\b)';
const DIRECTIVE = new RegExp(`^(?:${[
  `(?:eslint|oxlint|stylelint)-(?:disable|enable)(?:-next-line|-line)?(?:\\s+${RULE_LIST})?`,
  'eslint-env\\s+[\\w-]+(?:\\s*,\\s*[\\w-]+)*',
  `eslint\\s+${RULE_NAME}\\s*:\\s*${CONFIG_VALUE}(?:\\s*,\\s*${RULE_NAME}\\s*:\\s*${CONFIG_VALUE})*`,
  'globals?\\s+[\\w$]+(?::\\s*(?:readonly|writable|off|true|false))?(?:\\s*,\\s*[\\w$]+(?::\\s*(?:readonly|writable|off|true|false))?)*',
  '@ts-(?:ignore|expect-error|nocheck|check)',
  'prettier-ignore(?:-start|-end)?',
  '(?:istanbul|c8|v8)\\s+ignore(?:\\s+(?:next|if|else|file|start|stop)(?:\\s+\\d+)?)?',
  `biome-ignore(?:-all|-start|-end)?\\s+${RULE_LIST}`,
  '@vite-ignore',
  '(?:webpack[A-Z]\\w*\\s*:\\s*(?:"[^"\\s]*"|\'[^\'\\s]*\'|[\\w./-]+|\\/[^/\\s]*\\/[a-z]*|\\[[^\\]\\s]*\\])\\s*,?\\s*)+',
  '@jsx(?:ImportSource|Frag|Runtime)?\\s+[\\w@/.-]+',
  '@refresh\\s+reset',
  '#\\s*source(?:Mapping)?URL=\\S+',
  '[@#]__(?:PURE|NO_SIDE_EFFECTS)__',
  '<reference\\s+(?:path|types|lib)="[^"\\s]*"\\s*/>',
  'jshint\\s+\\w+\\s*:\\s*\\w+',
  'tslint:(?:disable|enable)(?:-next-line|-line)?(?::[a-z]+(?:-[a-z]+)+)?(?:\\s+[a-z]+(?:-[a-z]+)+)*',
  'svelte-ignore(?:\\s+[a-z0-9]+(?:[-_][a-z0-9]+)+)+',
  '@vue-ignore',
  'noinspection\\s+\\w+',
  '@(?:flow|format|noflow)(?:\\s+strict(?:-local)?)?',
  '@(?:jest|vitest)-environment\\s+[\\w-]+',
  '#(?:end)?region',
  'deno-(?:lint|fmt)-ignore(?:-file)?(?:\\s+[a-z]+(?:-[a-z]+)+)*',
  'cspell:(?:disable|enable)(?:-next-line|-line)?',
  'NOSONAR',
  `@(?:type|satisfies)\\s+${NO_PROSE}\\{.+\\}`,
  `@typedef\\s+${NO_PROSE}\\{.+\\}\\s+[\\w$.]+`,
  '@deprecated',
  'yaml-language-server:\\s+\\$schema=\\S+',
  'shellcheck\\s+(?:disable|source|shell)=\\S+',
].join('|')})\\s*$`, 'i');

export function isDirective(text) {
  return DIRECTIVE.test(String(text || '').trim());
}

// ---------- context detector ----------
const B = '(?<![\\p{L}\\p{N}_])';
const E = '(?![\\p{L}\\p{N}_])';
const w = (alts, flags = 'iu') => new RegExp(`${B}(?:${alts})${E}`, flags);
const start = (alts, tail = E, flags = 'iu') => new RegExp(`^(?:${alts})${tail}`, flags);
const SENTENCE_START = Symbol('sentence start');
const ANY_LINE_START = Symbol('any line start');
// "The spec" of a web standard or platform API is not a product spec.
const WEB_STANDARD = /(?<![\p{L}\p{N}_])(?:fetch|Intl|DOM|HTML|CSS|ECMAScript|ECMA-?262|ES\d{1,4}|WHATWG|W3C|RFC|HTTP|HTTPS|browsers?|Promise|URL|URI|JSON|Unicode|ARIA|WCAG|TC39|IETF|OAuth|JWT|OpenID|SVG|WebSocket|MDN|TypeScript|React|Node(?:\.js)?|IEEE|ISO|semver|cron)(?![\p{L}\p{N}_])/u;
const SPEC_WORD = /(?<![\p{L}\p{N}_])(?:spec|specs|specification|specified|requirements?)(?![\p{L}\p{N}_])/iu;
const atSentence = (re) => Object.assign(re, { [SENTENCE_START]: true });
const atLine = (re) => Object.assign(re, { [ANY_LINE_START]: true });

const ISSUE_KEY_EXEMPT = new Set([
  'UTF', 'UCS', 'ISO', 'IEC', 'SHA', 'MD', 'AES', 'RSA', 'DES', 'ES', 'ECMA', 'RFC', 'HTTP', 'HTTPS', 'TLS', 'SSL', 'UTC', 'GMT',
  'IE', 'CSS', 'HTML', 'WCAG', 'ARIA', 'EPSG', 'IEEE', 'CRC', 'BASE', 'IPV', 'PEP', 'POSIX', 'ANSI', 'ASCII', 'NIST', 'FIPS',
  'PKCS', 'ECDSA', 'EC', 'HS', 'RS', 'PS', 'ED', 'CP', 'WIN', 'KOI', 'GB', 'BIG', 'EUC', 'JIS', 'MP', 'MPEG', 'PNG', 'JPEG',
  'SVG', 'DOM', 'BT', 'REC', 'ITU', 'RGB', 'RGBA', 'HSL', 'HSLA', 'BCP', 'ERR', 'ERROR', 'CVE', 'CWE', 'GHSA', 'RUNTIME',
  'TYPE', 'CODE', 'STATUS',
]);
const ISSUE_KEY = /(?<![\p{L}\p{N}_-])([A-Z][A-Z0-9]{1,9})-\d+(?![\p{L}\p{N}_])/gu;

const SOURCES = 'design|designs|spec|specs|specification|jira|figma|mockups?|code review|pr review|mr review|requirements?|ac|acs|pm|ba|qa|ux|discussion|feedback|user story';
const SOURCES_WITH_THE = 'ticket|request|review|product|team|user|client|customer|story';
const ROLES = 'pm|ba|qa|designer|designers|reviewer|reviewers|product owner|po|stakeholders?|team lead|lead|boss';

const NOT_DS = '(?! system| tokens?| language| hệ thống)';

const RULES = [
  ['ticket or spec reference', w('jira|figma|acceptance criteria|user stor(?:y|ies)|code review|spec kit|spec\\.md|plan\\.md|tasks\\.md')],
  ['ticket or spec reference', new RegExp(`${B}(?:PR|MR)\\s*[#!]\\d+${E}`, 'u')],
  ['ticket or spec reference', w('(?:issue|bug|ticket|task|review|feedback|thread|discussion)\\s*#\\d+|(?:issue|ticket)\\s+\\d{2,}|(?:decision|adr)[\\s-]?#?\\d{1,4}(?! of)|(?:see|xem|ref|refs|closes|fixes|related to|relates to)\\s+(?:#\\d+|[a-z][a-z0-9]{1,9}-\\d+)')],
  ['ticket or spec reference', new RegExp(`${B}(?:T\\d{3}|US\\d{1,2}|AC\\s?#?\\d{1,2}|CHK\\d{3}|EC-\\d{1,2})${E}`, 'u')],
  ['ticket or spec reference', w('(?:decision|see|per|xem|theo)\\s+D\\d{1,3}|stor(?:y|ies)\\s+#?\\d+|(?:prd|brd|uic|uiq|ui|ux|spec|docs?|md)\\s+L\\d{2,5}|(?:prd|brd)\\s+(?:§|section)')],
  ['ticket or spec reference', new RegExp(`${B}(?:(?:the|per|see|in|theo|xem|trong) (?:PRD|BRD)|(?:PRD|BRD)\\s+\\d+(?:\\.\\d+)*)${E}`, 'u')],
  ['ticket or spec reference', new RegExp(`${B}\\d{4,6}:\\d{5,7}${E}`, 'u')],
  ['ticket or spec reference', w('spec\\s+\\d{3}|spec\\s*§|(?:research|contracts?|clarifications?)\\s+(?:R\\d+|§\\s?\\d|Q\\d+)|(?:research|data-model|quickstart|contracts/[\\w.-]+)\\.md')],
  ['ticket or spec reference', /(?<![\p{L}\p{N}_])(?:§\s?\d+(?:\.\d+)*|(?:FR|NFR|SC|US)-\d{2,4}[a-z]?|\(D\d{1,3}\))(?![\p{L}\p{N}_])/u],
  ['who asked for it', w(`(?:per|according to|as per) (?:the )?(?:${SOURCES})${NOT_DS}|(?:per|according to|as per) the (?:${SOURCES_WITH_THE})`)],
  ['who asked for it', w('as (?:requested|discussed|agreed|suggested|mentioned|instructed|specified|designed)')],
  ['who asked for it', w(`(?:asked|suggested) by|(?:requested|confirmed|approved) by (?:the )?(?:${ROLES}|be|backend|design|design team|product|team|client|customer|user|users)|(?:confirmed|agreed|aligned|checked) with (?:the )?(?:${ROLES}|be|backend|design|design team|product|team|client|customer)`)],
  ['who asked for it', w('per (?:the )?review(?= comments?| feedback| notes?)')],
  ['who asked for it', w('(?:chốt|confirm|thống nhất|xác nhận) (?:lại )?với (?:pm|ba|qa|be|backend|design|designer|team|sếp|lead)|theo (?:confirm|xác nhận|chốt) (?:của|từ|với)|(?:pm|ba|qa|designer|sếp|lead) (?:đã )?(?:xác nhận|confirm|chốt|đồng ý)')],
  ['who asked for it', w(`(?:the )?(?:${ROLES}) (?:wants?|wanted|asked|requested|said|prefers?|preferred|decided|insists?|insisted|confirmed|agreed|approved)`)],
  ['who asked for it', w('(?:design|product|qa|backend|be|frontend|fe|business) team (?:wants?|wanted|asked|requested|said|prefers?|preferred|decided)')],
  ['who asked for it', w('(?:the )?(?:user|users|customer|customers|client|clients) (?:asked for|wanted|said)')],
  ['who asked for it', w('(?:spec|design|figma|ticket|jira|ac|pm|ba|qa) (?:says|said|requires|wants|asks)')],
  ['who asked for it', w(`(?:match|matches|matching) (?:the )?(?:(?:design|designs)${NOT_DS}|mockups?|mocks?|spec|figma|ui kit)`)],
  ['who asked for it', w('follow(?:s|ing|ed)? (?:the )?(?:spec|specs|design|designs|figma|mockups?|ticket|requirements?|ac|acs)')],
  ['who asked for it', w(`(?:because|since|due to)(?: of)? (?:the )?(?:(?:design|designs)${NOT_DS}|figma|spec|specs|specification|ticket|jira|qa|pm|ba|ac|acs|mockups?|reviewer|review|product owner)`)],
  ['who asked for it', w(`theo (?:yêu cầu|ticket|jira|design${NOT_DS}|thiết kế${NOT_DS}|figma|spec|review|góp ý|feedback|pm|ba|qa|khách hàng|khách|sếp|lead|team|mockup|ac)`)],
  ['who asked for it', w(`yêu cầu (?:của|từ)|qa báo|pm bảo|khách báo|vì (?:design${NOT_DS}|thiết kế${NOT_DS}|figma|spec|ticket|jira|qa|pm|ba|khách|sếp|lead)|cho (?:đúng|giống|khớp)(?: với)? (?:design${NOT_DS}|thiết kế${NOT_DS}|figma|mockup|spec)`)],
  ['who asked for it', w('(?:khách hàng|người dùng|user|pm|ba|qa|designer|sếp|lead|reviewer) (?:muốn|yêu cầu|bảo|nói|đề nghị)')],
  ['who asked for it', atLine(start('design|designs|figma|spec|jira|ac|qa|pm|ba|ux|review|requirements?', '\\s*:'))],
  ['change history', atSentence(start('added|changed|updated|removed|replaced|refactored|renamed|moved|migrated|reverted|modified|adjusted|tweaked|reworked|rewrote|rewritten|switched|introduced|implemented|bumped|upgraded|downgraded|simplified|cleaned up|optimi[sz]ed|improved|reorgani[sz]ed', '\\s+(?:the|a|an|this|that|these|those|it|its|for|support|new|missing|extra|more|some|back|logic|check|checks|handling|guard|guards|fallback|validation|code|styles?|tests?)(?![\\p{L}\\p{N}_-])'))],
  ['change history', atSentence(start('bugfix|hotfix|bug fix|hot fix', '(?![\\p{L}\\p{N}_-])'))],
  ['change history', atSentence(start('fix(?:es)?', '\\s+(?:for|of|the bug|a bug|bug|bugs|issue|issues|crash|crashes|error|errors|regression|typo|#)(?![\\p{L}\\p{N}_-])'))],
  ['change history', atSentence(start('fixed', '(?=\\s*(?:\\(|(?:the|a|an|bug|bugs|issue|issues|by|for|in|crash|crashes|error|errors|wrong|broken|incorrect|missing|typo|regression|it|this|that)(?![\\p{L}\\p{N}_])))'))],
  ['change history', atLine(start('fixed|fix|bug|changed|added|removed|updated|sửa|đã sửa|lỗi', '\\s*:'))],
  ['change history', /(?<![\p{L}\p{N}_])\(new\)/iu],
  ['change history', w('(?:previously|originally|formerly)(?=\\s*[,:]|\\s+(?:we|it|this|that|the code|there|was|were|did|had|returned|threw|crashed|broke|showed))')],
  ['change history', w('no longer (?:needed|necessary|required)')],
  ['change history', w('(?:we|it|this|that|they|code|i) used to|i (?:changed|added|removed|moved|fixed|updated|replaced)')],
  ['change history', w('(?:old|previous|original|former|legacy) (?:approach|implementation|impl|logic|code|behaviou?r|solution)')],
  ['change history', atSentence(start('now,?\\s+(?:uses?|returns?|handles?|supports?|works|calls?|reads?|renders?|shows?|accepts?|checks?|sends?|fetches?|always)'))],
  ['change history', w('(?:it|this|that|which|the code|the component|the hook|the function) now (?:uses?|returns?|handles?|supports?|works|calls?|reads?|renders?|shows?|accepts?|checks?|sends?|fetches?|always)|now (?:correctly|properly)')],
  ['change history', w('(?:has|have) been (?:fixed|refactored|renamed|reworked|migrated|introduced|rewritten)|was (?:fixed|refactored|renamed|reworked|migrated|introduced|rewritten)')],
  ['change history', w('this (?:fix|patch|refactor|pr|mr|commit)|the (?:fix|hotfix|bugfix|refactor)')],
  ['change history', atSentence(start('đã (?:thêm|đổi|sửa|fix|bỏ|xoá|xóa|cập nhật|chuyển|thay|chỉnh|tách|gộp|refactor|đổi tên|viết lại)'))],
  ['change history', w('(?:sửa|fix) (?:lỗi|bug)|sửa lại|đổi lại|chỉnh lại|trước đây|trước kia|lúc trước|không còn (?:dùng|cần|gọi)|code cũ|logic cũ|cách cũ|cách làm cũ')],
  ['reason for a decision', w(`intentional|intentionally|deliberate|deliberately|on purpose|by design${NOT_DS}|just in case`)],
  ['reason for a decision', w('the reason (?:is|was|why|we|this|it)')],
  ['reason for a decision', atSentence(start('why (?:we|not)'))],
  ['reason for a decision', w('to (?:comply|satisfy|work around)')],
  ['reason for a decision', w('for (?:safety|consistency|readability|simplicity|now|the time being|historical reasons|legacy reasons|backwards? compat\\p{L}*)')],
  ['reason for a decision', w('workaround|work around|work-around|hack|hacky|hackish|stopgap|stop-gap|quick fix|temp (?:fix|hack|workaround)|band-?aid|temporary (?:fix|workaround|solution|hack|change|code|measure|patch)|temporary until|until the (?:api|backend|be) (?:supports|is fixed|ships)')],
  ['reason for a decision', w("do not (?:remove|delete|touch|change)|don't (?:remove|delete|touch|change)|keep (?:this|it) (?:for (?:legacy|backwards?|compat\\p{L}*|old|historical|now)|because|until)|đừng (?:sửa|xoá|xóa|đụng|bỏ)|không được (?:sửa|xoá|xóa|đụng|bỏ) (?:đoạn|dòng|code|hàm|file|cái|chỗ|phần|logic|block) (?:này|code|này đi)")],
  ['reason for a decision', w('(?:để|cho|vì) tương thích ngược')],
  ['reason for a decision', w('lý do(?=\\s*(?:là|:|vì|tại sao|mà|chọn|dùng|chuyển|đổi|sửa|thêm|bỏ|tách|giữ|tồn tại)(?![\\p{L}\\p{N}_]))|(?:vì|với|do) lý do|cố ý|cố tình|cho chắc|phòng trường hợp|phòng khi|workaround')],
  ['reason for a decision', w('để (?:fix|sửa|cho chắc)')],
  ['reason for a decision', w('(?:tạm thời|tạm) (?:bỏ|ẩn|tắt|comment|dùng|fix|sửa|để)|(?:fix|sửa|giải pháp|cách) tạm(?: thời)?')],
  ['reason for a decision', atSentence(start('kept (?:because|so that|until)|kept for (?:legacy|backwards?|compat\\p{L}*|old|historical|now)|works? around'))],
  ['note or TODO', w('not (?:handled|supported|implemented|done|finished|wired up|hooked up|ready) yet|(?:handle|fix|do|add|implement|clean ?up|revisit|remove|refactor|update|support) (?:this |it |that )?later|(?:xử lý|làm|sửa|bổ sung|thêm) sau')],
  ['note or TODO', w('will be (?:replaced|refactored|rewritten|migrated)|revert (?:this|it)|(?:remove|delete|drop) (?:this|it) (?:after|once|when) (?:the )?(?:release|launch|migration|api|backend|be|rollout|feature flag|v\\d)|sau này (?:sẽ|cần|phải)|chờ (?:be|backend|api|bên|team)|(?:xoá|xóa|bỏ|gỡ) (?:đi )?(?:sau khi|khi) (?:be|backend|api|release|bên)')],
  ['note or TODO', /(?<![\p{L}\p{N}_-])(?:TODO|FIXME|HACK|XXX|NB|TBD|WIP|NOTE)(?![\p{L}\p{N}_-])/u],
  ['note or TODO', atLine(start('note|nb|important|todo|fixme|lưu ý|chú ý|ghi chú', '\\s*[:!]'))],
  ['written as "we"', w("(?:we|i) (?:decided|chose|choose|changed|added|removed|fixed|moved|replaced|switched|refactored|renamed|need|needed|want|wanted|have to|had to|should|must|agreed|discussed|will|can't|cannot|don't want|don't need)|we'll|we're going to|we've|let's")],
  ['written as "we"', w('chúng ta|chúng tôi|chúng mình|bọn mình|tụi mình|(?:mình|tôi|bọn tôi|tụi tôi) (?:đã |sẽ )?(?:thêm|sửa|đổi|bỏ|quyết định|chọn)|(?:mình|tôi) (?:đã|sẽ) (?:làm|để|cần)')],
];

function keyRule(projectKeys) {
  const alt = (projectKeys || []).map((k) => String(k).replace(/[^A-Z0-9_]/gi, '')).filter(Boolean).join('|');
  return alt ? new RegExp(`${B}(?:${alt})-\\d+${E}`, 'iu') : null;
}

const CONNECTOR = /(?:^|\s)(?:a|an|the|to|of|for|and|or|in|on|at|by|with|from|into|per|as|than|via|but|so|if|is|are|của|và|với|cho|theo|là|để)$/iu;

// Character ranges of `text` (its `lines` joined by spaces) that each hold one statement: split
// at sentence ends, and at a line break when the line ends a sentence or the next line starts
// a new one (`@`, a list marker, or a capitalised word that is not an acronym after a line that
// does not end on a connecting word). With `fresh` (ranges an edit wrote), a line whose words are
// all new and that does not start with a lowercase word is a statement of its own.
export function statements(text, lines = [], fresh = null) {
  const t = String(text || '');
  const cuts = new Set();
  for (const m of t.matchAll(/[.!?;]\s+/g)) cuts.add(m.index + m[0].length);
  const spans = [];
  let pos = 0;
  for (const line of lines) {
    const at = t.indexOf(line, pos);
    if (at < 0) break;
    spans.push([at, at + line.length]);
    pos = at + line.length;
  }
  for (let i = 0; i < spans.length - 1; i += 1) {
    const next = lines[i + 1];
    if (/[.!?;]$/.test(lines[i]) || /^(?:[@*•#>+-]|\d+[.)]\s)/u.test(next) || (/^\p{Lu}\p{Ll}/u.test(next) && !CONNECTOR.test(lines[i]))) cuts.add(spans[i][1] + 1);
  }
  if (fresh?.length && spans.length > 1) {
    const written = (from, to) => fresh.some(([a, b]) => a <= from && to <= b);
    spans.forEach(([from, to], i) => {
      const words = [...t.slice(from, to).matchAll(/[\p{L}\p{N}_]+/gu)];
      const lowerStart = /^\p{Ll}+(?!\p{Lu})/u.test(lines[i]);
      if (words.length && !lowerStart && words.every((m) => written(from + m.index, from + m.index + m[0].length))) {
        cuts.add(from);
        cuts.add(to + 1);
      }
    });
  }
  const marks = [0, ...[...cuts].filter((c) => c > 0 && c < t.length).sort((a, b) => a - b), t.length];
  return marks.slice(0, -1).map((from, i) => [from, marks[i + 1]]);
}

// Signs that a comment records context rather than logic: [{ label, match }], one per label.
// `lines` are the comment's own lines: a sentence also starts at a line that starts with a
// capital letter, and a line-start label (`Note:`) may sit on any line. `fresh` (character
// ranges of `text`) limits the matches to statements an edit wrote words into.
export function contextHits(text, projectKeys = [], { lines = [], fresh = null } = {}) {
  const t = String(text || '').trim();
  if (!t || isDirective(t)) return [];
  const hits = [];
  const parts = fresh ? statements(t, lines, fresh) : null;
  const written = (at, length) => {
    const around = parts.filter(([from, to]) => at < to && at + length > from);
    const from = Math.min(at, ...around.map((s) => s[0]));
    const to = Math.max(at + length, ...around.map((s) => s[1]));
    return fresh.some(([a, b]) => a < to && b > from);
  };
  const add = (label, match, at) => {
    if (fresh && !written(at, match.length)) return;
    if (!hits.some((h) => h.label === label)) hits.push({ label, match });
  };
  const own = keyRule(projectKeys);
  if (own) for (const m of t.matchAll(new RegExp(own.source, 'giu'))) add('ticket or spec reference', m[0], m.index);
  for (const m of t.matchAll(ISSUE_KEY)) if (!ISSUE_KEY_EXEMPT.has(m[1])) add('ticket or spec reference', m[0], m.index);
  const located = (parts) => {
    let pos = 0;
    return parts.map((c) => {
      const at = t.indexOf(c, pos);
      if (at >= 0) pos = at + c.length;
      return { c, at: Math.max(at, 0) };
    });
  };
  const sentences = located(t.split(/(?<=[.!?;])\s+/));
  const lineParts = lines.length > 1 ? located(lines) : [];
  const atStart = [...sentences, ...lineParts.filter(({ c }) => /^\p{Lu}/u.test(c))];
  const anyLine = [...sentences, ...lineParts];
  const sentenceAt = (pos) => sentences.filter((x) => x.at <= pos).pop()?.c || t;
  for (const [label, re] of RULES) {
    const candidates = re[SENTENCE_START] ? atStart : re[ANY_LINE_START] ? anyLine : [{ c: t, at: 0 }];
    const global = new RegExp(re.source, `${re.flags.replace('g', '')}g`);
    for (const { c, at } of candidates) {
      for (const m of c.matchAll(global)) {
        if (label === 'who asked for it' && SPEC_WORD.test(m[0]) && WEB_STANDARD.test(sentenceAt(at + m.index))) continue;
        add(label, m[0], at + m.index);
      }
    }
  }
  return hits;
}

export function contextReasons(text, projectKeys = [], opts = {}) {
  return [...new Set(contextHits(text, projectKeys, opts).map((h) => h.label))];
}

// ---------- comments that repeat the code ----------
export const REPEATS_CODE = 'repeats the code';
const FILLER = new Set('a an the to of for and or in on at by with from into this that it its is are be as if then new current given some all each every'.split(' '));
const DIVIDER = /[─━═░▒▓█]|[-=*#~_]{3,}/;
const STARTS_COMMENT = /^\s*(?:\/\/|#|\/\*|\*|\{\s*\/\*|<!--)/;
const MARKER_AT_END = /(?:\/\/+|\/\*+|#+|<!--|\{\s*\/\*+)\s*$/;

const stem = (word) => {
  let s = word.toLowerCase();
  if (s.length > 4) s = s.replace(/(?:ing|ed|es|s)$/, '');
  return s.replace(/e$/, '');
};

function codeWords(code) {
  const out = new Set();
  for (const id of code.match(/[A-Za-z_$][\w$]*/g) || []) {
    for (const part of id.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) || []) out.add(stem(part));
  }
  return out;
}

// The code a standalone one-line comment annotates: the code before it on its line, or the
// next line when the comment has a line of its own. Null inside a comment paragraph.
export function annotatedCode(lines, unit) {
  if ((unit.endLine ?? unit.line) !== unit.line) return null;
  const raw = lines[unit.line - 1] || '';
  if (!STARTS_COMMENT.test(raw)) {
    const at = unit.probe ? raw.lastIndexOf(unit.probe) : -1;
    const code = at > 0 ? raw.slice(0, at).replace(MARKER_AT_END, '') : '';
    return /[A-Za-z]/.test(code) ? code : null;
  }
  if (unit.line >= 2 && STARTS_COMMENT.test(lines[unit.line - 2])) return null;
  const next = lines[unit.line];
  return next && next.trim() && !STARTS_COMMENT.test(next) ? next : null;
}

const NARRATION_START = new RegExp(`^(?:${[
  'handle|close|open|show|hide|render|display|check|call|fetch|get|set|update|init|initiali[sz]e|create|reset|toggle|submit',
  'load|save|store|send|return|add|remove|delete|clear|navigate|redirect|go|scroll|focus|map|loop|iterate|define|declare',
  'import|export|parse|format|convert|calculate|compute|filter|sort|wrap|log|print|run|start|stop|trigger|dispatch|emit',
  'listen|subscribe|unsubscribe|register|apply|build|prepare',
  'xử lý|đóng|mở|hiện|hiển thị|ẩn|kiểm tra|gọi|lấy|đặt|gán|cập nhật|khởi tạo|tạo|lưu|trả về|thêm|xoá|xóa|điều hướng|chuyển hướng',
  'chuyển trang|khai báo|định nghĩa|duyệt|lặp|tính|lọc|sắp xếp|định dạng|chuyển đổi|gửi|nhận|bắt đầu|dừng|đăng ký|render|set|get|fetch',
].join('|')})(?![\\p{L}\\p{N}_])`, 'iu');
// A property, type or exported binding: a short command above one documents it.
const DECLARATION = /^\s*(?:(?:readonly\s+)?['"]?[\w$-]+['"]?\??\s*:|export\s+(?:default\s+)?(?:const|let|type|interface|function|class|enum)\b)/;
const QUALIFIER = /(?<![\p{L}\p{N}_])(?:only|once|unless|except|never|always|still|even|instead|until|without|but|when|whenever|before|after|so|not|first|then|chỉ|không|trừ|luôn|chưa|vẫn|khi|trước|sau|để|nếu|theo)(?![\p{L}\p{N}_])/iu;

const contentWords = (text) => (text.match(/\p{L}+/gu) || []).map((x) => x.toLowerCase()).filter((x) => x.length > 1 && !FILLER.has(x));

// A short comment that only says what the code it annotates does: every word already names
// something in that code (`// Fetch user data` above `fetchUserData()`), or a command whose
// other words all do (`// Show error toast` above `toast.error(e)`).
export function repeatsCode(text, code) {
  if (!code || DIVIDER.test(text) || /[0-9"'`=<>()[\]{}]/.test(text)) return false;
  const words = contentWords(text);
  if (!words.length) return false;
  const known = codeWords(code);
  if (words.length <= 5 && words.every((x) => known.has(stem(x)))) return true;
  const t = text.trim();
  const verb = t.match(NARRATION_START);
  if (!verb || DECLARATION.test(code) || t.includes(':') || QUALIFIER.test(t) || (t.match(/\p{L}+/gu) || []).length > 6) return false;
  const rest = contentWords(t.slice(verb[0].length));
  return rest.length > 0 && rest.every((x) => known.has(stem(x)));
}

// Character ranges of `text` that `previous` does not have, from a word to a word (punctuation
// alone is not text an edit wrote), by a word-level diff: common
// prefix and suffix, then a longest common subsequence of what is left (past 500×500 words,
// a word counts as kept while `previous` has an unused copy of it).
export function insertedRanges(previous, text) {
  const tokens = (str) => [...String(str).matchAll(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]+/gu)]
    .map((m) => ({ w: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));
  const a = tokens(previous).map((x) => x.w);
  const b = tokens(text);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head].w) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail].w) tail += 1;
  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const kept = new Array(bm.length).fill(false);
  if (am.length && bm.length && am.length * bm.length <= 250000) {
    const n = am.length;
    const m = bm.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) dp[i][j] = am[i] === bm[j].w ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j].w) {
        kept[j] = true;
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) i += 1;
      else j += 1;
    }
  } else if (am.length && bm.length) {
    const left = new Map();
    for (const x of am) left.set(x, (left.get(x) || 0) + 1);
    bm.forEach((x, k) => {
      const n = left.get(x.w) || 0;
      if (n > 0) {
        kept[k] = true;
        left.set(x.w, n - 1);
      }
    });
  }
  const ranges = [];
  let open = null;
  bm.forEach((x, k) => {
    const word = /[\p{L}\p{N}_]/u.test(x.w);
    if (kept[k]) open = null;
    else if (open && word) open[1] = x.to;
    else if (!open && word) {
      open = [x.from, x.to];
      ranges.push(open);
    }
  });
  return ranges;
}

const freshOf = (unit) => (unit.previous === undefined ? null : insertedRanges(unit.previous, unit.text));

// Everything a new comment should be fixed for: context hits, then "repeats the code". A
// comment that is an edit of older ones (`previous`) is judged only on the words the edit wrote.
export function commentHits(unit, projectKeys = []) {
  const fresh = freshOf(unit);
  if (fresh && !fresh.length) return [];
  const hits = contextHits(unit.text, projectKeys, { lines: unit.lines, fresh });
  if (unit.code && !fresh && !hits.length && repeatsCode(unit.text, unit.code)) {
    hits.push({ label: REPEATS_CODE, match: unit.code.trim().slice(0, 60) });
  }
  return hits;
}

// What to quote for a flagged comment and where: for an edit of older comments, the statements
// the edit wrote words into and, in a line-comment paragraph, the line where those words start.
export function freshView(unit) {
  const fresh = freshOf(unit);
  if (!fresh?.length) return { line: unit.line };
  const parts = statements(unit.text, unit.lines, fresh).filter(([a, b]) => fresh.some(([f, e]) => f < b && e > a));
  const shown = parts.map(([from, to]) => unit.text.slice(from, to).trim()).join(' … ');
  let line = unit.line;
  if (unit.kind === 'line' && unit.lines?.length > 1) {
    let pos = 0;
    unit.lines.forEach((l, i) => {
      if (pos <= fresh[0][0]) line = unit.line + i;
      pos += l.length + 1;
    });
  }
  const before = parts[0][0] > 0 ? '… ' : '';
  const after = parts[parts.length - 1][1] < unit.text.length ? ' …' : '';
  return { line, shown: `${before}${shown}${after}` };
}

const wordSet = (t) => new Set((String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((x) => !FILLER.has(x)));

// The lines of `u` are the first or the last lines of the old paragraph `r`.
const linesAtEdge = (u, r) => {
  const a = u.lines || [];
  const b = r.lines || [];
  if (!a.length || a.length >= b.length) return false;
  const same = (off) => a.every((l, i) => l === b[off + i]);
  return same(0) || same(b.length - a.length);
};

// Pairs each added unit with the removed comments (texts or units) it is an edit of, as
// `previous`: the old comment it was cut out of (12+ characters, or whole lines at the start or
// end of an old paragraph), the old comments it joins (a code line between them was deleted), or
// else the unused one with at least half of the words in common, filler words aside.
export function withPrevious(added, removed) {
  if (!removed.length) return added;
  const pool = removed.map((r) => (typeof r === 'string' ? { text: r, lines: null } : r)).map((r) => ({ text: r.text, lines: r.lines, words: wordSet(r.text), used: false }));
  return added.map((u) => {
    const around = pool.find((r) => r.text.includes(u.text) && (u.text.length >= MIN_MOVED || linesAtEdge(u, r)));
    if (around) return { ...u, previous: around.text };
    const inside = pool.filter((r) => !r.used && u.text.includes(r.text)).sort((x, y) => u.text.indexOf(x.text) - u.text.indexOf(y.text));
    if (inside.length) {
      for (const r of inside) r.used = true;
      return { ...u, previous: inside.map((r) => r.text).join(' ') };
    }
    const words = wordSet(u.text);
    let best = null;
    let score = 0;
    for (const r of pool) {
      if (r.used) continue;
      let common = 0;
      for (const x of words) if (r.words.has(x)) common += 1;
      const sc = common / Math.max(words.size, r.words.size, 1);
      if (sc > score) {
        score = sc;
        best = r;
      }
    }
    if (!best || score < 0.5) return u;
    best.used = true;
    return { ...u, previous: best.text };
  });
}

export const isContextHit = (h) => h.label !== REPEATS_CODE;

export function withCode(units, text) {
  const lines = String(text ?? '').split('\n');
  return units.map((u) => {
    const code = annotatedCode(lines, u);
    return code ? { ...u, code } : u;
  });
}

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

const MIN_MOVED = 12;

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
