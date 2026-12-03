// Comment scanner for G11: which text in a source file is a comment, as units with line numbers,
// and which comments are bare tool directives. Not a parser: strings, template literals, regex
// literals, URLs, JSX, HTML and CSS-in-JS are tracked well enough to find comments.
import { extname } from 'node:path';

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
