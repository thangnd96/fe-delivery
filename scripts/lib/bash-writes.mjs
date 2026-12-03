// What a Bash command writes, as far as its text shows. Used for detection only, never to run
// anything. Seen: redirects, file-writing programs (rm, mv, cp, tee, touch, …), in-place edits
// (sed -i, perl -i, --write, --fix), git commands that change the tree, the index or history,
// package installs, output options (--output, sort -o, curl -o, wget), archives being unpacked,
// and `sh -c` / `eval` bodies. Not seen: what inline scripts (node -e, python -c) or script files
// do, and paths built from shell variables.
import { simpleCommands } from './shell.mjs';

// Heredoc bodies are data (for example intake JSON piped to `fe intake save -`), not commands;
// the rest of the line that opens one (`cat <<EOF > file`) is kept.
export function stripHeredocs(command) {
  return String(command || '').replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\s*\2[ \t]*(?=\n|$)/g, '<<heredoc$3');
}

const RUNS_ITS_INPUT = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'node', 'python', 'python3', 'perl', 'ruby', 'deno', 'bun', 'php', 'eval', 'xargs', 'source', '.']);

// stripHeredocs, except a heredoc that a shell or an interpreter runs (`bash <<EOF`): its body is
// commands. For rules that read a command's words (G5): a PR or commit body in a heredoc is text.
export function stripDataHeredocs(command) {
  const text = String(command || '');
  return text.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\s*\2[ \t]*(?=\n|$)/g, (match, _q, _tag, rest, at) => {
    const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at);
    const words = tokenize(simpleCommands(line).pop() || '').filter((t) => !t.op).map((t) => t.text);
    const { program, args } = commandOf(words);
    // `node fe.mjs intake save -` reads data; `node`, `node -` or `bash -s` run what they read.
    const script = args.find((a) => !a.startsWith('-'));
    const runs = program && RUNS_ITS_INPUT.has(program) && (['eval', 'xargs', 'source', '.'].includes(program) || !script || script === '-');
    return runs ? match : `<<heredoc${rest}`;
  });
}

// Words and redirect operators of one simple command, with quotes resolved the way a shell
// joins them (`.fe-del""ivery` is `.fe-delivery`; `'$1 > 5'` is one word, not a redirect).
export function tokenize(simple) {
  const s = String(simple || '');
  const tokens = [];
  let cur = '';
  let has = false;
  const push = () => {
    if (has) tokens.push({ text: cur });
    cur = '';
    has = false;
  };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      const stop = end < 0 ? s.length : end;
      cur += s.slice(i + 1, stop);
      has = true;
      i = stop + 1;
    } else if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\' && j + 1 < s.length) {
          cur += s[j + 1];
          j += 2;
        } else {
          cur += s[j];
          j += 1;
        }
      }
      has = true;
      i = j + 1;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[i + 1];
      has = true;
      i += 2;
    } else if (/\s/.test(c)) {
      push();
      i += 1;
    } else if (c === '>' || c === '<') {
      const fd = has && /^\d+$/.test(cur) ? cur : null;
      if (fd !== null) {
        cur = '';
        has = false;
      } else push();
      let op = c;
      i += 1;
      while (i < s.length && (s[i] === '>' || s[i] === '<' || s[i] === '|')) op += s[i++];
      if (s[i] === '&') op += s[i++];
      tokens.push({ op, fd });
    } else {
      cur += c;
      has = true;
      i += 1;
    }
  }
  push();
  return tokens;
}

const WRAPPERS = new Set(['sudo', 'env', 'exec', 'command', 'nohup', 'time', 'xargs', 'npx', 'bunx', 'nice', 'timeout', 'stdbuf']);
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '{', '!', 'done', 'fi']);

// The program a list of words runs, after env assignments and wrappers.
function commandOf(words) {
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || KEYWORDS.has(w)) i += 1;
    else if (WRAPPERS.has(w)) {
      i += 1;
      while (i < words.length && words[i].startsWith('-')) i += 1;
      if (w === 'timeout' && /^\d/.test(words[i] || '')) i += 1;
    } else if ((w === 'pnpm' || w === 'yarn') && ['dlx', 'exec'].includes(words[i + 1])) i += 2;
    else return { program: w.split('/').pop(), args: words.slice(i + 1) };
  }
  return { program: null, args: [] };
}

const positional = (args) => args.filter((a) => !a.startsWith('-'));
const file = (path) => ({ path, kind: 'file' });
const TREE = { path: null, kind: 'tree' };
const INDEX = { path: null, kind: 'index' };
const HISTORY = { path: null, kind: 'history' };

const EACH_ARG = new Set(['tee', 'rm', 'rmdir', 'unlink', 'touch', 'truncate', 'shred', 'chmod', 'chown', 'chgrp', 'mkdir', 'ln', 'mv', 'sponge', 'patch', 'ed', 'ex', 'vi', 'vim', 'nvim', 'nano', 'emacs', 'mkfifo']);
const COPY = new Set(['cp', 'install', 'rsync', 'scp', 'ditto']);
const IN_PLACE = { sed: /^(?:-[a-zA-Z]*i|--in-place)/, perl: /^-[a-zA-Z]*i/, ruby: /^-[a-zA-Z]*i/, yq: /^(?:-[a-zA-Z]*i|--inplace)/ };
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PACKAGE_WRITES = new Set(['install', 'i', 'add', 'remove', 'rm', 'uninstall', 'un', 'update', 'up', 'upgrade', 'link', 'unlink', 'publish', 'dedupe', 'prune', 'ci', 'import', 'patch', 'patch-commit', 'version', 'pack']);
const PILOTHIFY_READS = new Set(['query', 'explain', 'path', 'affected', 'god-nodes', 'diagnose', 'help', '--help', '-h', '--version', '-V']);
const FE_READS = new Set(['run status', 'graph status', 'report', 'doctor', 'profile check', 'profile suggest', 'stats', 'help']);

const valueAfter = (args, i) => {
  const a = args[i];
  const eq = a.indexOf('=');
  return eq >= 0 ? a.slice(eq + 1) : args[i + 1] || '';
};

function gitSubcommand(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (['-c', '-C', '--git-dir', '--work-tree', '--namespace'].includes(args[i])) i += 1;
    else if (!args[i].startsWith('-')) return { sub: args[i], rest: args.slice(i + 1) };
  }
  return { sub: null, rest: [] };
}

// Paths after `--`, or else the positional arguments (git pathspecs).
const pathsOf = (rest) => (rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : positional(rest));

function gitWrites(args) {
  const { sub, rest } = gitSubcommand(args);
  const out = [];
  rest.forEach((a, i) => {
    if (/^--output(?:=|$)/.test(a)) out.push(file(valueAfter(rest, i)));
  });
  const has = (...flags) => rest.some((a) => flags.includes(a));
  const shortHas = (letter) => rest.some((a) => new RegExp(`^-[a-zA-Z]*${letter}`).test(a) && !a.startsWith('--'));
  switch (sub) {
    case 'add': case 'update-index': case 'read-tree':
      return [...out, INDEX];
    case 'commit': case 'merge': case 'rebase': case 'cherry-pick': case 'revert': case 'am': case 'pull': case 'push':
    case 'init': case 'clone': case 'gc': case 'prune': case 'replace': case 'update-ref': case 'filter-branch': case 'switch':
      return [...out, HISTORY, TREE];
    case 'rm': case 'mv': case 'clean': case 'checkout-index':
      return [...out, ...pathsOf(rest).map(file), TREE];
    case 'checkout': {
      const paths = rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : positional(rest).slice(1);
      return [...out, ...paths.map(file), TREE];
    }
    case 'restore': {
      const staged = has('--staged') || shortHas('S');
      const worktree = has('--worktree') || shortHas('W') || !staged;
      return [...out, ...(worktree ? pathsOf(rest).map(file) : []), worktree ? TREE : INDEX];
    }
    case 'reset': {
      if (has('--hard', '--merge', '--keep')) return [...out, HISTORY, TREE];
      return [...out, INDEX];
    }
    case 'stash':
      if (['list', 'show'].includes(rest[0])) return out;
      return [...out, ...(rest[0] === 'push' ? pathsOf(rest.slice(1)).map(file) : []), TREE];
    case 'apply':
      return has('--check', '--stat', '--numstat', '--summary') ? out : [...out, TREE];
    case 'branch': {
      if (rest.some((a) => /^(?:-[dDmMcCfu]|--(?:delete|move|copy|force|set-upstream-to|unset-upstream|edit-description)(?:=|$))/.test(a))) return [...out, HISTORY];
      const listing = rest.some((a) => /^(?:-[lavr]+|-vv|--(?:list|all|remotes|contains|no-contains|merged|no-merged|points-at|format|sort|show-current|column|verbose)(?:=|$))/.test(a));
      return !listing && positional(rest).length ? [...out, HISTORY] : out;
    }
    case 'tag': {
      if (rest.some((a) => /^(?:-[dasfmFu]|--(?:delete|annotate|sign|force|message|file)(?:=|$))/.test(a))) return [...out, HISTORY];
      const listing = rest.some((a) => /^(?:-[lnv]\d*|--(?:list|contains|no-contains|merged|no-merged|points-at|format|sort|column|verify)(?:=|$))/.test(a));
      return !listing && positional(rest).length ? [...out, HISTORY] : out;
    }
    case 'worktree':
      return ['add', 'remove', 'move', 'prune', 'repair', 'lock', 'unlock'].includes(rest[0]) ? [...out, TREE] : out;
    case 'config':
      return positional(rest).length >= 2 || has('--unset', '--unset-all', '--add', '--replace-all', '--remove-section', '--rename-section') ? [...out, HISTORY] : out;
    case 'submodule':
      return ['add', 'update', 'init', 'deinit', 'sync', 'absorbgitdirs'].includes(rest[0]) ? [...out, TREE] : out;
    case 'notes':
      return ['add', 'append', 'copy', 'edit', 'merge', 'remove', 'prune'].includes(rest[0]) ? [...out, HISTORY] : out;
    case 'format-patch': case 'archive': case 'bundle':
      return [...out, ...rest.flatMap((a, i) => (a === '-o' ? [file(rest[i + 1] || '')] : [])), ...(sub === 'format-patch' ? [TREE] : [])];
    default:
      return out;
  }
}

function downloadWrites(program, args) {
  if (program === 'curl') {
    const out = [];
    args.forEach((a, i) => {
      if (/^--output(?:=|$)/.test(a)) out.push(file(valueAfter(args, i)));
      else if (/^--(?:remote-name|remote-name-all)$/.test(a)) out.push(TREE);
      else if (/^-[a-zA-Z]+$/.test(a)) {
        if (/o$/.test(a)) out.push(file(args[i + 1] || ''));
        if (a.includes('O')) out.push(TREE);
      } else if (/^-[a-zA-Z]*o./.test(a)) out.push(file(a.slice(a.indexOf('o') + 1)));
    });
    return out;
  }
  // wget writes a file unless its output is stdout.
  const out = [];
  let toStdout = false;
  args.forEach((a, i) => {
    let value = null;
    if (/^--output-document(?:=|$)/.test(a)) value = valueAfter(args, i);
    else if (/^-[a-zA-Z]*O$/.test(a)) value = args[i + 1] || '';
    else if (/^-[a-zA-Z]*O./.test(a)) value = a.slice(a.indexOf('O') + 1);
    else if (/^--directory-prefix(?:=|$)/.test(a) || a === '-P') out.push(file(valueAfter(args, i)));
    else if (a === '--spider') toStdout = true;
    if (value !== null) {
      if (value === '-') toStdout = true;
      else out.push(file(value));
    }
  });
  return out.length || toStdout ? out : [TREE];
}

// The files of `sed -i … script file…` / `perl -pi -e script file…`: the operands that are not
// a script (the first operand, unless -e / -f gave the script).
function inPlaceFiles(args) {
  const operands = [];
  let scripted = false;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '-e' || a === '-f' || a === '--expression' || a === '--file') {
      scripted = true;
      i += 1;
    } else if (/^--(?:expression|file)=/.test(a)) scripted = true;
    else if (a !== '' && !a.startsWith('-')) operands.push(a);
  }
  return scripted ? operands : operands.slice(1);
}

// What one simple command writes: [{ path, kind }], kind file (path named), tree (files it does
// not name), index or history (git).
function writesOf(tokens, depth) {
  const words = [];
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (!t.op) {
      words.push(t.text);
      continue;
    }
    const next = tokens[i + 1];
    const target = next && !next.op ? next.text : null;
    if (target !== null) i += 1;
    if (!t.op.startsWith('>')) continue;
    if (t.op.endsWith('&') && (target === null || /^(?:\d+|-)$/.test(target))) continue;
    if (target !== null) out.push(file(target));
  }
  const { program, args } = commandOf(words);
  if (!program) return out;
  if (SHELLS.has(program) || program === 'eval') {
    const at = program === 'eval' ? 0 : args.indexOf('-c') + 1;
    if ((program === 'eval' || at > 0) && depth < 3) out.push(...bashWrites(args.slice(at).join(' '), depth + 1));
    return out;
  }
  // `xargs rm` takes its files from stdin.
  if (words.includes('xargs') && (EACH_ARG.has(program) || COPY.has(program))) out.push(TREE);
  if (EACH_ARG.has(program)) {
    out.push(...positional(args).map(file));
    return out;
  }
  if (COPY.has(program)) {
    const t = args.findIndex((a) => a === '-t' || a === '--target-directory');
    const eq = args.find((a) => a.startsWith('--target-directory='));
    const files = positional(args);
    if (t >= 0) out.push(file(args[t + 1] || ''));
    else if (eq) out.push(file(eq.slice(eq.indexOf('=') + 1)));
    else if (files.length > 1) out.push(file(files[files.length - 1]));
    return out;
  }
  if (IN_PLACE[program]) {
    if (args.some((a) => IN_PLACE[program].test(a))) out.push(...inPlaceFiles(args).map(file), TREE);
    return out;
  }
  if ((program === 'awk' || program === 'gawk') && args.includes('inplace')) return [...out, ...positional(args).map(file), TREE];
  if (program === 'dd') return [...out, ...args.filter((a) => a.startsWith('of=')).map((a) => file(a.slice(3)))];
  if (program === 'find') {
    const roots = [];
    for (const a of args) {
      if (a.startsWith('-') || a === '(' || a === '!') break;
      roots.push(a);
    }
    if (args.some((a) => ['-delete', '-fprint', '-fprint0', '-fprintf', '-fls'].includes(a))) out.push(...(roots.length ? roots : ['.']).map(file), TREE);
    const ex = args.findIndex((a) => ['-exec', '-execdir', '-ok', '-okdir'].includes(a));
    if (ex >= 0 && depth < 3) {
      const end = args.findIndex((a, k) => k > ex && (a === ';' || a === '+'));
      const inner = args.slice(ex + 1, end < 0 ? args.length : end).map((a) => (a === '{}' ? `${roots[0] || '.'}/{}` : a));
      out.push(...writesOf(inner.map((text) => ({ text })), depth + 1));
    }
    return out;
  }
  if (program === 'sort') {
    args.forEach((a, i) => {
      if (/^--output(?:=|$)/.test(a)) out.push(file(valueAfter(args, i)));
      else if (/^-[a-zA-Z]*o$/.test(a)) out.push(file(args[i + 1] || ''));
      else if (/^-[a-zA-Z]*o./.test(a) && !a.startsWith('--')) out.push(file(a.slice(a.indexOf('o') + 1)));
    });
    return out;
  }
  if (program === 'uniq') {
    const files = positional(args);
    if (files.length > 1) out.push(file(files[files.length - 1]));
    return out;
  }
  if (program === 'curl' || program === 'wget') return [...out, ...downloadWrites(program, args)];
  if (program === 'tar' || program === 'bsdtar') {
    const mode = args[0] && !args[0].startsWith('-') ? args[0] : args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join('');
    const extract = /x/.test(mode) || args.includes('--extract') || args.includes('--get');
    const create = /[cru]/.test(mode) || args.includes('--create');
    args.forEach((a, i) => {
      if (extract && (a === '-C' || a === '--directory')) out.push(file(args[i + 1] || ''));
      if (create && (/^-[a-zA-Z]*f$/.test(a) || (a.startsWith('-') && !a.startsWith('--') && /f$/.test(a)))) out.push(file(args[i + 1] || ''));
    });
    if (extract) out.push(...positional(args).slice(args[0] && !args[0].startsWith('-') ? 1 : 0).map(file), TREE);
    return out;
  }
  if (program === 'unzip') {
    const d = args.indexOf('-d');
    if (d >= 0) out.push(file(args[d + 1] || ''));
    return [...out, ...positional(args).slice(1).map(file), TREE];
  }
  if (program === 'git') return [...out, ...gitWrites(args)];
  if (PACKAGE_MANAGERS.has(program)) {
    const words = positional(args);
    const sub = words[0] === 'run' ? words[1] : words[0];
    if (PACKAGE_WRITES.has(words[0]) || (program === 'yarn' && !words.length)) out.push(TREE);
    // Scripts named for what they write (format, lint:fix, codegen); a build only writes its output,
    // and `format:check`, `lint:format` or `check-format` only check.
    const named = (re) => sub && new RegExp(`(?:^|[:_-])(?:${re})(?:$|[:_-])`).test(sub);
    if (named('fix') || (named('format|codegen|generate|gen') && !named('check|verify|lint|ci|test|dry-run'))) out.push(TREE);
  }
  if (program === 'pilothify') {
    const sub = args[0];
    if (sub && !PILOTHIFY_READS.has(sub)) out.push(TREE);
    return out;
  }
  if (program === 'node' && /(?:^|\/)fe\.mjs$/.test(args[0] || '')) {
    const sub = positional(args.slice(1)).slice(0, 2);
    if (sub.length && !FE_READS.has(sub.join(' ')) && !FE_READS.has(sub[0])) out.push(HISTORY);
    args.forEach((a, i) => {
      if (/^--write(?:=|$)/.test(a)) out.push(file(valueAfter(args, i)));
    });
    return out;
  }
  if (program === 'gh' && ((args[0] === 'pr' && args[1] === 'checkout') || (args[0] === 'repo' && args[1] === 'clone'))) out.push(TREE);
  // Snapshot updates and formatters that write when told to.
  if (args.some((a) => a === '-u' || a === '--update' || /^--update-?[Ss]napshots?$/.test(a) || a === '--updateSnapshot')) {
    if (['vitest', 'jest', 'playwright'].includes(program) || (PACKAGE_MANAGERS.has(program) && /^test/.test(positional(args)[0] || ''))) out.push(TREE);
  }
  if (program === 'prettier' && args.some((a) => a === '-w' || /^-[a-zA-Z]*w$/.test(a))) out.push(...positional(args).map(file), TREE);
  args.forEach((a, i) => {
    if (a === '--write' || a === '--fix' || a.startsWith('--fix=')) out.push(...positional(args).map(file), TREE);
    if (/^--(?:out-file|out-dir|outfile|outdir)(?:=|$)/.test(a)) out.push(file(valueAfter(args, i)));
  });
  return out;
}

const WORKING_DIR = /\$\(\s*pwd\s*\)|\$\{PWD\}|\$PWD\b|`\s*pwd\s*`|~\+/g;
const TEMP_FILE = /\$\(\s*mktemp\b[^)]*\)|`\s*mktemp\b[^`]*`/g;
// Comparisons, not redirects: `[[ a > b ]]`, `$(( 2 > 1 ))`, `(( n > 0 ))`.
const NOT_REDIRECTS = /\[\[[^\]]*\]\]|\$?\(\([^()]*\)\)/g;

// Everything a command writes, as far as its text shows: [{ path, kind }]. A relative path after
// `cd <dir>` is taken inside that directory.
export function bashWrites(command, depth = 0) {
  const text = stripHeredocs(command).replace(WORKING_DIR, '.').replace(TEMP_FILE, '/tmp/mktemp')
    .replace(NOT_REDIRECTS, ' ').replace(/&>>?/g, ' >> ').replace(/>\|/g, '>');
  let cwd = null;
  const vars = new Map([['TMPDIR', '/tmp'], ['TMP', '/tmp']]);
  // `$name` / `${name}` at the start of a path, from `name=value` earlier in the command.
  const expand = (p) => p.replace(/^\$\{?([A-Za-z_]\w*)\}?/, (all, name) => (vars.has(name) ? vars.get(name) : all));
  const out = [];
  for (const simple of simpleCommands(text)) {
    const tokens = tokenize(simple);
    const words = tokens.filter((t) => !t.op).map((t) => t.text);
    if (words.length && !tokens.some((t) => t.op) && words.every((w) => /^[A-Za-z_]\w*=/.test(w))) {
      for (const w of words) vars.set(w.slice(0, w.indexOf('=')), expand(w.slice(w.indexOf('=') + 1)));
      continue;
    }
    if (words[0] === 'cd' && words.length <= 2) {
      const dir = expand(words[1] || '~');
      cwd = dir.startsWith('/') ? dir : cwd ? `${cwd}/${dir}` : null;
      continue;
    }
    for (const w of writesOf(tokens, depth)) {
      const path = w.path ? expand(w.path) : w.path;
      out.push(path && cwd && !path.startsWith('/') && !path.startsWith('$') ? { ...w, path: `${cwd}/${path}` } : { ...w, path });
    }
  }
  return out;
}

const SCRATCH = /^(?:\/dev\/(?:null|stdout|stderr|tty|fd\/\d+)$|\/tmp\/|\/private\/tmp\/|\/private\/var\/folders\/|\/var\/folders\/|\$\{?TMPDIR\}?\/)/;

// A write outside temporary space: what a read-only agent may not do.
export const writesOutsideScratch = (command) => bashWrites(command).some((w) => !(w.path && SCRATCH.test(w.path)));
