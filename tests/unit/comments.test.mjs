import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  addedComments, commentHits, commentSyntax, contextHits, contextReasons, extractComments, freshView, isDirective,
} from '../../scripts/lib/comments.mjs';
import {
  PLUGIN_ROOT, approve, classify, denied, editPost, fe, featureArtifacts, feViaBash, hook, reason, sandbox, setProfile, startRun, waitFor, write,
} from '../helpers.mjs';

const KEYS = ['PROJ'];

const CONTEXT = [
  'Fixed for PROJ-12: use id instead of index',
  'Changed to flex to match Figma',
  'Per the design, the button is hidden on mobile',
  'TODO: handle pagination',
  'Workaround for Safari',
  'We need this to avoid a re-render',
  'Added loading state (T012)',
  'Previously, this returned undefined',
  'Fix: wrong total when the cart is empty',
  'As requested by QA, keep the old label',
  'BE-77 is blocked, so mock the response',
  'Note: the API returns cents',
  'Implemented per spec FR-003',
  'The user asked for a confirm dialog',
  'this fix keeps the scroll position',
  'Now uses the shared hook',
  'see PR #42',
  'Closes #123',
  'Row spacing per Figma 4440:123855',
  'Skeleton tiles while loading (AC04)',
  'Strict on purpose: a missing default is undefined at runtime',
  'This used to watch ./ui/<name> alone',
  'I changed this to use the store',
  'Do not remove this, it breaks checkout',
  'Temporary until the API supports pagination',
  'Renders the profile card. Fixed: avatar crash when the URL is empty.',
  'Sửa lỗi hiển thị theo yêu cầu của PM',
  'Đã thêm loading state',
  'Tạm thời bỏ validate',
  'Chúng ta cần gọi lại API',
  'Không được xoá đoạn này',
  'Phòng trường hợp API trả về null',
  'QA báo lỗi chồng toast',
  'Mình thêm guard để không crash',
  'Pagination not handled yet',
  'Design: 16px gap between cards',
  'Kept for legacy callers',
  'Hidden on mobile because the design has no menu there',
  'Ẩn viền vì design không có',
  'Keep the old label for now',
  'Intentionally skips the cache',
  'Following the spec',
  'Requirement: hide the banner when the list is empty',
  'Will be replaced by the new API',
  'Revert this after the release',
  'Keep this for backward compatibility',
  'Simplified the logic here',
  'We decided to cache this',
  'the design team asked for it',
  'Padding to match the mock',
  'See #123',
  'see nb-5576',
  'Đổi sang dùng flex cho đúng thiết kế',
  'Chỉnh lại padding cho giống design',
  'Tạm ẩn nút này',
  'Sau này sẽ gọi API thật',
  'Mock data, chờ BE',
  'Validates the payload (spec 008 contracts/iae-edit-api.md §2)',
  'Sorted as research R3 found',
  'FR-019a: hide the badge',
  'Cap at 20 rows (D26)',
  'Maps the error codes [C §2.1]',
  '(new) handles the empty list',
  'decision D26 caps the rows',
  'See D26',
  'Covered by CHK012',
  'EC-2: empty cart shows the hint',
  'Story 2 needs the badge',
  'Review #4 asked to rename it',
  'Rows per page (prd L529)',
  'Colour per the PRD thresholds',
  'Lý do chuyển: feature thứ hai cần dùng chung',
  'Requirement: hide the banner when the list is empty',
  'Theo design, ẩn nút này trên mobile',
  'For backward compatibility',
  'temp fix for the list',
  'Requested by product',
  'confirmed with BE',
  'Chốt với PM',
  'Sẽ xoá sau khi BE xong',
  'Decision 26',
  'ADR 0007',
  'per review comments',
  'Issue 123',
  'Agreed with BE that the total is gross',
  'Confirmed by QA',
  'PM confirmed this',
  'Per PR review',
  'Theo confirm của BE',
  'Để tương thích ngược',
];

const LOGIC = [
  'Binary search: lo and hi converge on the first index whose value >= target',
  'Clamp to [0, max] and round to the nearest step',
  '86_400_000 ms per day',
  'matches ISO-8601 dates (YYYY-MM-DD)',
  'SHA-256 of the body, hex encoded',
  'UTC-7 offset applied before formatting',
  'Returns null instead of throwing when the token is malformed',
  'restore the previously selected tab',
  'fixed header offset',
  'Fixes the header to the top while scrolling',
  'skip rows that have been removed',
  'Evict entries that are no longer used',
  'one row per ticket',
  'Skip the animation when the user prefers reduced motion',
  'Request a new code once the 60 s countdown ends',
  'duration in us',
  'Remove duplicates, then merge overlapping ranges',
  'temporary password is shown once',
  'aspect ratio 16:9',
  'Tìm kiếm nhị phân trên mảng đã sắp xếp',
  'Duyệt các nút anh em trước khi đi xuống',
  'Đảm bảo mảng đã sắp xếp trước khi tìm kiếm nhị phân',
  'Trả về null thay vì ném lỗi khi token sai',
  'Số giờ sẽ được làm tròn lên',
  'n chẵn, do đó chia hết cho 2',
  'Lấy mốc thời gian bây giờ theo UTC',
  'app tưởng mình chạy standalone khi thiếu cờ',
  'Fetch user data',
  'Lấy dữ liệu người dùng',
  'Do the merge in place, right to left',
  'elapsed since the last tick',
  'State on/off do API lo',
  'a voucher not used yet: use by',
  'Lazy-load the catalog exactly when an otherwise-unresolved path needs it',
  'Use a Map because lookups are hot',
  'The API returns amounts in cents; divide before formatting',
  'Memoized so that typing does not refilter the list',
  'Read the size in rAF to avoid measuring before the image decodes',
  'Ensures the list stays sorted by startAt',
  'Wrap in try/catch since the API sometimes returns 500',
  'v1 payloads name the id field uid',
  'Dùng Map vì tra cứu nhiều',
  'Để tránh chia cho 0, mặc định là 1',
  'Hiện lỗi rõ ràng thay vì màn trắng',
  'A stale edit fails with ERR_VERSION_CONFLICT instead of overwriting',
  'Shown instead of the default when the list is empty',
  'Added items show a New badge',
  'Removed members stay in the audit log',
  'Changed fields only; the BE merges the rest',
  'Replaced by the server value on refetch',
  'The API now returns 404 for deleted users',
  'Fix the header to the top while scrolling',
  'so we key by both',
  'Dates are in our local time zone',
  'ERR-401 means the session expired',
  'RUNTIME-001 is the SDK timeout code',
  'Listing state that no longer applies once the tenant changes',
  'Đọc bản cũ từ cache trước khi gọi API',
  'Moved on: the user picked another plan',
  'Previously focused element regains focus on close',
  'Switched to the compact layout below 640px',
  'Kept for 30 days',
  'Keep it as a string so leading zeros survive',
  'Returns the reason for the rejection',
  'The toast will be removed from the DOM after 3 s',
  'Remove it once the animation ends',
  'Hidden by design tokens',
  'Matches the design token name',
  'Because the design system has no Tabs, use Segmented',
  'Why Publish is refused while a draft is open',
  'According to the spec, fetch rejects only on network errors',
  'Matches the spec of Intl.DateTimeFormat',
  'Reason: one of timeout | abort',
  'Requirements: Node 18+',
  'Theo design system, nút chính dùng màu primary',
  'Ô nhập lý do từ chối',
  'Nếu lý do không hợp lệ thì báo lỗi',
  'Mở lại phải là ô trống: giữ lý do cũ dễ khiến người duyệt gửi nhầm',
  'The login redirect breaks in prd when the host is malformed',
  'Tôi đồng ý checkbox',
  'As specified by RFC 7231',
  'The API returns cents, which is why we divide here',
  'This is why the tab invalidates both',
  'Score per review',
  'Data requested by the chart',
  'Đơn đã confirm với khách thì khoá',
  'Text: Tôi cần hỗ trợ',
  'Decision 2 of the wizard',
  'dòng cuối cùng không được xoá',
];

const DIRECTIVES = [
  'eslint-disable-next-line react-hooks/exhaustive-deps',
  'eslint-disable-next-line no-console, no-alert',
  'eslint-disable',
  'global window, myLib: readonly',
  '@ts-expect-error',
  '@ts-nocheck',
  'prettier-ignore',
  'istanbul ignore next',
  'biome-ignore lint/style/noNonNullAssertion',
  'webpackChunkName: "settings", webpackPrefetch: true',
  '@vite-ignore',
  '#__PURE__',
  '<reference types="vite/client" />',
  '@type {import("./x").Props}',
  '@deprecated',
  '#region',
  'cspell:disable-next-line',
  'NOSONAR',
];
const NOT_DIRECTIVES = [
  'eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally run once',
  '@ts-expect-error because the API types are wrong, fixed for PROJ-9',
  'Global error handler, because QA asked',
  'ESLint complains here because the PM wanted logs (PROJ-12)',
  '#region Fixed for PROJ-12 because QA asked',
  '@deprecated use formatPrice, per the design',
  '@license MIT',
];

test('directives are matched whole; free text after a directive is a comment', () => {
  for (const t of DIRECTIVES) assert.ok(isDirective(t), `not a directive: ${t}`);
  for (const t of NOT_DIRECTIVES) assert.ok(!isDirective(t), `directive: ${t}`);
});

test('context labels: context comments are labelled, logic comments are not', () => {
  for (const t of CONTEXT) assert.ok(contextReasons(t, KEYS).length > 0, `missed: ${t}`);
  for (const t of LOGIC) assert.deepEqual(contextReasons(t, KEYS), [], `labelled: ${t}`);
  const hits = contextHits('Fixed for PROJ-12: use id instead of index', KEYS);
  assert.ok(hits.some((h) => h.match === 'PROJ-12'));
});

test('comment extraction: strings, URLs, apostrophes, templates, JSX, HTML, CSS-in-JS', () => {
  const tsx = commentSyntax('a.tsx');
  const src = [
    'const url = "https://x.y/z"; // TODO: x',
    "const s = 'it\\'s // not a comment';",
    '/**',
    ' * Fixed for PROJ-1',
    ' * more',
    ' */',
    'const t = `multi',
    '// not a comment',
    '`;',
    '<div>{/* skeleton because loading */}</div>',
    '<p>Docs: https://x.dev/guide — we update it weekly</p>',
    "<p>It's {/* inline after an apostrophe */}</p>",
    'const re = /^https?:\\/\\//; const w = \'we\';',
    'const Box = styled.div`',
    '  /* css in js */',
    '  color: red;',
    '`;',
  ].join('\n');
  assert.deepEqual(extractComments(src, tsx).map((u) => [u.line, u.text]), [
    [1, 'TODO: x'],
    [3, 'Fixed for PROJ-1 more'],
    [10, 'skeleton because loading'],
    [12, 'inline after an apostrophe'],
    [15, 'css in js'],
  ]);
  assert.deepEqual(extractComments('<template><!-- per the design --></template>', commentSyntax('a.vue')).map((u) => u.text), ['per the design']);
  assert.deepEqual(extractComments('a { color: red; } /* why */ b { background: url(http://x/we) }', commentSyntax('a.scss')).map((u) => u.text), ['why']);
  assert.deepEqual(extractComments('*,\n*::before { box-sizing: border-box; }', commentSyntax('a.scss')), []);
  assert.equal(commentSyntax('README.md'), null);
  assert.deepEqual(addedComments('// keep\nx', '// keep\n// because y\nx', commentSyntax('a.ts')).map((u) => [u.text, u.previous]), [['keep because y', 'keep']]);
  const para = (src) => extractComments(src, commentSyntax('a.ts')).map((u) => [u.line, u.endLine, u.text]);
  assert.deepEqual(para('// Keys of components that were\n// renamed keep their old expose key.\nx'), [[1, 2, 'Keys of components that were renamed keep their old expose key.']]);
  assert.deepEqual(para('// a\n//\n// b\nx // c\n// d'), [[1, 1, 'a'], [3, 3, 'b'], [4, 4, 'c'], [5, 5, 'd']], 'an empty line comment and code end a paragraph');
  assert.deepEqual(para('// eslint-disable-next-line no-console\n// Logs the totals'), [[1, 1, 'eslint-disable-next-line no-console'], [2, 2, 'Logs the totals']], 'a directive stands alone');
});

test('a comment over several lines is judged as one; an edit inside an old comment is judged on what it wrote', () => {
  const hitsOf = (before, after) => addedComments(before, after, commentSyntax('a.ts')).map((u) => commentHits(u).map((h) => h.label));
  assert.deepEqual(hitsOf('', '// Hidden on mobile because the\n// design has no menu there.\nx\n'), [['who asked for it']]);
  assert.deepEqual(hitsOf('', '// Formats the price\n// Note: amounts in cents\nx\n'), [['note or TODO']], 'a line label on a later line');
  assert.deepEqual(hitsOf('', '// The list is\n// added to the cart once\nx\n'), [[]], 'a wrapped line is not a sentence start');
  const legacy = '/**\n * Formats the price, per Figma 12469:211735\n */\nexport const f = 1;\n';
  assert.deepEqual(hitsOf(legacy, legacy.replace(' */', ' * @param n amount in VND\n */')), [[]]);
  assert.deepEqual(hitsOf(legacy, legacy.replace('211735', '211735. TODO: decimals')), [['note or TODO']]);
  assert.deepEqual(hitsOf('// per the design\nx\n', '// per the design, as requested by QA\nx\n'), [['who asked for it']], 'a new match of a label the old text already had');
  assert.deepEqual(hitsOf('// Sorted by date\nx\n', '// Fixed for PROJ-2: totally different text now\nx\n'), [['ticket or spec reference', 'change history']], 'a rewrite is new');
});

const edit = (sb, rel, old_string, new_string, extra = {}) => hook(sb, 'pre-tool-use', {
  tool_name: 'Edit', tool_input: { file_path: join(sb.repo, rel), old_string, new_string }, ...extra,
});
const ANCHOR = 'export function ProfileCard() {';
const CARD = 'src/features/profile/ProfileCard.tsx';
const commit = (sb, msg = 'change') => {
  execFileSync('git', ['add', '-A'], { cwd: sb.repo });
  execFileSync('git', ['commit', '-qm', msg], { cwd: sb.repo });
};
const blockSandbox = () => {
  const sb = sandbox();
  setProfile(sb, (p) => { p.comments = { enforce: 'block' }; });
  commit(sb, 'comments block');
  return sb;
};
const advice = (out) => out?.hookSpecificOutput?.additionalContext || '';

test('comments that repeat the code: a short standalone comment whose words the annotated code already has', () => {
  const flagged = (src, file = 'a.tsx') => addedComments('', src, commentSyntax(file))
    .filter((u) => commentHits(u).some((h) => h.label === 'repeats the code'))
    .map((u) => u.text);
  assert.deepEqual(flagged('// Page size\npageSize: number;\n'), ['Page size']);
  assert.deepEqual(flagged('const pageSize = 20; // page size\n'), ['page size']);
  assert.deepEqual(flagged('// Fetch user data\nconst userData = await fetchUserData();\n'), ['Fetch user data']);
  assert.deepEqual(flagged('{/* Header */}\n<Header />\n'), ['Header']);
  assert.deepEqual(flagged('/** Handles the click */\nconst handleClick = () => {};\n'), ['Handles the click']);
  assert.deepEqual(flagged('--hub-radius: 8px; /* radius */\n', 'a.css'), ['radius']);
  assert.deepEqual(flagged('// Fetch the user once per session\nconst user = fetchUser();\n'), [], 'says more than the code');
  assert.deepEqual(flagged('// Page size\n// in rows\npageSize: number;\n'), [], 'a comment paragraph');
  assert.deepEqual(flagged('// Fetch user\n\nfetchUser();\n'), [], 'not next to code');
  assert.deepEqual(flagged('// ── Main ──────\nasync function main() {}\n'), [], 'a section divider');
  assert.deepEqual(flagged('/**\n * Fetch user\n */\nfunction fetchUser() {}\n'), [], 'a multi-line block');
  assert.deepEqual(flagged('// 20 rows\nconst pageSize = 20;\n'), []);
  assert.deepEqual(flagged('// Lấy user\nconst user = getUser();\n'), ['Lấy user']);
  assert.deepEqual(flagged('// Show error toast\ntoast.error(e);\n'), ['Show error toast'], 'a command whose other words the code has');
  assert.deepEqual(flagged('// Reset all filters\nconst resetFilters = useCallback(() => {\n'), ['Reset all filters']);
  assert.deepEqual(flagged('// Close modal\nsetOpen(false);\n'), [], 'a word the code does not have');
  for (const [c, code] of [
    ['Trigger reflow so the transition restarts', 'void el.offsetWidth;'],
    ['Load fonts before measuring text', 'await document.fonts.ready;'],
    ['Convert cents to dong', 'const d = c / 100;'],
    ['Sort newest first', 'items.sort((a, b) => b.at - a.at);'],
    ['Call after paint', 'requestAnimationFrame(() => measure());'],
    ['Store the id, not the object', 'setSelected(item.id);'],
    ['Lưu theo id để tránh trùng', 'saved.add(item.id);'],
    ['Hiển thị thông báo lỗi', 'toast.error(e);'],
  ]) assert.deepEqual(flagged(`// ${c}\n${code}\n`), [], c);
  assert.deepEqual(flagged('// Only close when the form is saved\nif (saved) setOpen(false);\n'), [], 'a qualifier says more than the code');
  assert.deepEqual(flagged('// Clamp to the nearest step\nconst v = Math.round(x / s) * s;\n'), []);
  assert.deepEqual(flagged('// Renders nothing until the profile loads\nif (!p) return null;\n'), []);
  assert.deepEqual(flagged('// Fixed for PROJ-1: page size\npageSize: number;\n'), [], 'context comes first');
});

test('G11 warn (default): context comments and comments that repeat the code get advice, never a denial', () => {
  const sb = sandbox();
  for (const [c, how] of [
    ['// Fixed for PROJ-9: reuse the shared button', /ticket or spec reference → drop the reference/],
    ['{/* per the design */}', /who asked for it → say what the code does/],
    ['// Sửa lỗi theo yêu cầu của PM', /change history → describe the code as it is now/],
    ['/** Workaround for Safari */', /reason for a decision → drop decision reasons/],
    ['// TODO: handle pagination', /note or TODO → finish the work, or tell the user/],
    ['// We decided to render the card here', /written as "we" → say what the code does/],
    ['// Profile card', /repeats the code → delete it; the code already says this/],
  ]) {
    const out = edit(sb, CARD, ANCHOR, `${c}\n${ANCHOR}`);
    assert.ok(!denied(out), `denied: ${c}`);
    assert.match(advice(out), /^fe-delivery \[G11\]: this edit adds 1 comment\(s\) to rewrite or delete: src\/features\/profile\/ProfileCard\.tsx:\d+ /);
    assert.match(advice(out), how, c);
  }
  assert.match(advice(edit(sb, CARD, ANCHOR, `// Profile card\n${ANCHOR}`)), /repeats the code \("export function ProfileCard\(\) \{"\)/);
  for (const c of ['// Renders nothing until the profile loads', '{/* Header */}', '/** Binary search over sorted ids */', '// Gộp các khoảng chồng lấn',
    '// The API returns amounts in cents; divide before formatting', '// Memoized so that typing does not refilter the list']) {
    assert.equal(edit(sb, CARD, ANCHOR, `${c}\n${ANCHOR}`), null, `flagged: ${c}`);
  }
  assert.equal(hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'echo hi' }, tool_use_id: 'w1' }), null);
  write(sb, 'src/App.tsx', `// Workaround for Safari (PROJ-3)\n${readFileSync(join(sb.repo, 'src/App.tsx'), 'utf8')}`);
  assert.equal(hook(sb, 'post-tool-use', { tool_name: 'Bash', tool_input: { command: 'echo hi' }, tool_use_id: 'w1', tool_response: { stdout: '' } }), null, 'Bash outside a run is checked only at block');
  assert.equal(hook(sb, 'stop', { stop_hook_active: false }), null);
});

test('G11 block: comments that record context are denied; logic comments pass; repeating the code is advice', () => {
  const sb = blockSandbox();
  for (const c of ['// Fixed for PROJ-9: reuse the shared button', '{/* per the design */}', '// Sửa lỗi theo yêu cầu của PM', '/** Workaround for Safari */', '// TODO: handle pagination']) {
    const out = edit(sb, CARD, ANCHOR, `${c}\n${ANCHOR}`);
    assert.ok(denied(out), `allowed: ${c}`);
    assert.match(reason(out), /\[G11\] this edit adds comment\(s\) that record context: src\/features\/profile\/ProfileCard\.tsx:\d+ /);
    assert.match(reason(out), /How to fix: /);
  }
  assert.match(reason(edit(sb, CARD, ANCHOR, `// Fixed for PROJ-9: reuse the shared button\n${ANCHOR}`)), /ticket or spec reference \("PROJ-9"\)/);
  const repeats = edit(sb, CARD, ANCHOR, `// Profile card\n${ANCHOR}`);
  assert.ok(!denied(repeats));
  assert.match(advice(repeats), /repeats the code/);
  for (const c of ['// Renders nothing until the profile loads', '{/* Header */}', '/** Binary search over sorted ids */', '// Gộp các khoảng chồng lấn']) {
    assert.equal(edit(sb, CARD, ANCHOR, `${c}\n${ANCHOR}`), null, `denied: ${c}`);
  }
  assert.equal(edit(sb, CARD, ANCHOR, `// eslint-disable-next-line no-console\n${ANCHOR}`), null);
  assert.ok(denied(edit(sb, CARD, ANCHOR, `// eslint-disable-next-line no-console -- because QA asked\n${ANCHOR}`)));
  assert.equal(edit(sb, CARD, ANCHOR, `// eslint-disable-next-line no-console -- console output is the result\n${ANCHOR}`), null);
  assert.equal(edit(sb, 'docs/notes.md', 'a', 'because PROJ-1'), null, 'not a code file');
  assert.equal(edit(sb, 'specs/001-demo/plan.ts', 'a', '// because PROJ-1'), null, 'Spec Kit artifacts are exempt');
  assert.ok(denied(edit(sb, CARD, 'missing text', '// because PROJ-1')), 'an old_string not found as written is judged on the edit text');
  assert.ok(denied(edit(sb, 'src/new1.ts', '', '// Workaround for Safari\nexport const a = 1;\n')), 'an empty old_string creates the file');
});

test('G11 sees the whole file: edits inside a comment, Write over a file, MultiEdit, NUL bytes, curly quotes', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/price.ts', '/**\n * Formats the price as VND\n */\nexport const price = (n: number) => `${n} ₫`;\n');
  write(sb, 'src/lib/nul.ts', 'export const z = "\0";\n');
  write(sb, 'src/lib/cache.ts', '// Don’t touch the cache\nexport const c = 1;\n');
  write(sb, 'src/lib/legacy.ts', '// TODO: tune once the API is fast\nexport const LIMIT = 10; // for now\n');
  commit(sb, 'lib');
  assert.match(reason(edit(sb, 'src/lib/price.ts', 'Formats the price as VND', 'Formats the price as VND, per the design (PROJ-9)')), /PROJ-9/);
  assert.equal(edit(sb, 'src/lib/price.ts', 'Formats the price as VND', 'Formats the price in VND with no decimals'), null);
  assert.equal(edit(sb, 'src/lib/legacy.ts', 'LIMIT = 10', 'LIMIT = 20'), null, 'context comments already in the file stay untouched');
  assert.ok(denied(edit(sb, 'src/lib/nul.ts', 'export const z', '// because QA asked\nexport const z')));
  assert.ok(denied(edit(sb, 'src/lib/cache.ts', "Don't touch", "Don't touch the cache. Fixed for PROJ-12. Don't touch")));

  const rel = 'src/components/Button.tsx';
  const current = readFileSync(join(sb.repo, rel), 'utf8');
  const writeFile = (content) => hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, rel), content } });
  assert.equal(writeFile(`${current}\n// Named export of the same component\nexport const x = 1;\n`), null);
  assert.ok(denied(writeFile(`${current}\n// We changed this to a named export for the reviewer\nexport const x = 1;\n`)));
  const multi = hook(sb, 'pre-tool-use', {
    tool_name: 'MultiEdit',
    tool_input: { file_path: join(sb.repo, rel), edits: [{ old_string: 'label, onClick', new_string: 'label, onClick /* per the design */' }] },
  });
  assert.match(reason(multi), /\[G11\].*per the design/);
  assert.equal(hook(sb, 'pre-tool-use', { tool_name: 'MultiEdit', tool_input: { file_path: join(sb.repo, rel), edits: {} } }), null);
});

test('G11: context comments the base revision has may move; a short one only within its file', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/legacy.ts', '// Workaround for the old pagination API\nexport const z = 3; // HACK\n');
  commit(sb, 'legacy');
  const rel = 'src/features/settings/SettingsPage.tsx';
  const anchor = 'export function SettingsPage() {';
  assert.equal(edit(sb, rel, anchor, `// Workaround for the old pagination API\n${anchor}`), null);
  assert.ok(denied(edit(sb, rel, anchor, `// Workaround for the old pagination\n${anchor}`)), 'a substring of an old comment is new text');
  assert.ok(denied(edit(sb, rel, anchor, `// HACK\n${anchor}`)), 'short text from another file is new');
  write(sb, 'src/lib/legacy.ts', '// Workaround for the old pagination API\nexport const z = 3;\n');
  assert.equal(edit(sb, 'src/lib/legacy.ts', 'export const z = 3;', 'export const z = 4; // HACK'), null, 'the file had it at the base revision');
});

test('G11 levels and ignore globs take effect once committed; an uncommitted profile edit cannot loosen them', () => {
  const ctxComment = `// Workaround for Safari\n${ANCHOR}`;
  const sbWarn = sandbox();
  assert.ok(!denied(edit(sbWarn, CARD, ANCHOR, ctxComment)), 'warn is the default');
  setProfile(sbWarn, (p) => { p.comments = { enforce: 'block' }; });
  assert.ok(denied(edit(sbWarn, CARD, ANCHOR, ctxComment)), 'tightening applies at once');
  commit(sbWarn);
  setProfile(sbWarn, (p) => { p.comments = { enforce: 'warn' }; });
  assert.ok(denied(edit(sbWarn, CARD, ANCHOR, ctxComment)), 'uncommitted "warn" does not apply');
  commit(sbWarn);
  const warn = edit(sbWarn, CARD, ANCHOR, ctxComment);
  assert.ok(!denied(warn));
  assert.match(advice(warn), /\[G11\]/);

  const sbOff = sandbox();
  setProfile(sbOff, (p) => { p.comments = { enforce: 'off' }; });
  commit(sbOff);
  assert.equal(edit(sbOff, CARD, ANCHOR, ctxComment), null);
  assert.doesNotMatch(hook(sbOff, 'session-start', {}).hookSpecificOutput.additionalContext, /\[G11\]/);
  assert.match(hook(sandbox(), 'session-start', {}).hookSpecificOutput.additionalContext, /Comments \[G11\]: Write few comments, each worth reading/);

  const sbIgnore = blockSandbox();
  const writeGen = () => hook(sbIgnore, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sbIgnore.repo, 'src/api/generated/types.ts'), content: '/** Generated from PROJ-7 spec */\nexport type S = 1;\n' } });
  setProfile(sbIgnore, (p) => { p.comments = { ignore: ['**/generated/**'] }; });
  assert.ok(denied(writeGen()), 'uncommitted ignore globs do not apply');
  commit(sbIgnore);
  assert.equal(writeGen(), null);
});

test('G11 block in a run: context comments keep the run from ending until rewritten; others are only listed', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/limits.ts', 'export const LIMIT = 10; // TODO\nexport const PAGE = 5; // for now\n');
  write(sb, 'src/lib/old-name.ts', '// HACK\nexport const z = 3;\n');
  commit(sb, 'limits');
  write(sb, 'src/lib/dirty.ts', '// Pre-existing note from the user\nexport const d = 1;\n');
  const runId = startRun(sb);
  classify(sb, { model_tier: 'medium', predicted_files: [CARD] });
  featureArtifacts(sb, ['spec.md', 'plan.md', 'tasks.md']);
  approve(sb, runId, 'plan');
  assert.match(reason(edit(sb, CARD, 'export', '// Per the design, PROJ-1\nexport')), /\[G11\]/);

  write(sb, 'src/lib/limits.ts', 'export const LIMIT = 20; // TODO\nexport const PAGE = 6; // for now\n');
  execFileSync('git', ['mv', 'src/lib/old-name.ts', 'src/lib/new-name.ts'], { cwd: sb.repo });
  write(sb, 'src/lib/dirty.ts', '// Pre-existing note from the user\n// because QA asked (PROJ-5)\nexport const d = 1;\n');
  write(sb, CARD, [
    "import { Button } from '../../components/Button';",
    "import { fetchProfile } from '../../api/client';",
    '',
    '// Changed to the shared button for PROJ-1',
    '/*',
    'We load lazily because of PROJ-77',
    '*/',
    '// Loads the profile on click',
    'export function ProfileCard() {',
    '  // eslint-disable-next-line no-void',
    '  return <Button label="Load profile" onClick={() => void fetchProfile()} />;',
    '}',
    '',
  ].join('\n'));
  write(sb, 'src/with space.tsx', `${'// Lookup table entry\n\n'.repeat(250)}// Workaround for Safari\nexport const H = 1;\n`);
  write(sb, 'src/lib/size.ts', '// Page size\nexport const pageSize = 20;\n');
  hook(sb, 'post-tool-use', { tool_name: 'Bash', tool_input: { command: 'cat > files <<EOF' }, tool_response: { stdout: '' } });

  const status = JSON.parse(fe(sb, ['run', 'status', '--json']).out);
  assert.equal(status.comments.added, 256);
  assert.equal(status.comments.context_count, 4);
  assert.deepEqual(status.comments.context.sort(), [`${CARD}:4`, `${CARD}:5`, 'src/lib/dirty.ts:2', 'src/with space.tsx:501']);
  assert.equal(status.comments.repeats_count, 1);
  assert.deepEqual(status.comments.repeats, ['src/lib/size.ts:1']);
  const missing = status.end_conditions_missing.join(' | ');
  assert.match(missing, /\[G11\] delete or rewrite the 4 comment\(s\) this run added that record context: .*How to fix: /);
  assert.doesNotMatch(missing, /limits\.ts|new-name\.ts|size\.ts/);

  feViaBash(sb, ['verify']);
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'not_verified', '--reason', 'no mocks']);
  const rep = fe(sb, ['report']);
  assert.match(rep.out, /INCOMPLETE/);
  assert.match(rep.out, /256 new comment\(s\); 4 record context, 1 repeat the code \(comments\.enforce: block\)/);
  assert.match(rep.out, /\*\*context\*\* src\/features\/profile\/ProfileCard\.tsx:4 "Changed to the shared button for PROJ-1" — /);
  assert.match(rep.out, /\*\*repeats the code\*\* src\/lib\/size\.ts:1 "Page size" — repeats the code \("export const pageSize = 20;"\)/);
  assert.match(rep.out, /- src\/features\/profile\/ProfileCard\.tsx:8 "Loads the profile on click"/);
  assert.match(hook(sb, 'stop', { stop_hook_active: false }).reason, /\[G11\]/);
  assert.equal(feViaBash(sb, ['run', 'end']).post?.decision, 'block');

  write(sb, CARD, readFileSync(join(sb.repo, CARD), 'utf8').replace('// Changed to the shared button for PROJ-1\n/*\nWe load lazily because of PROJ-77\n*/\n', ''));
  write(sb, 'src/lib/dirty.ts', '// Pre-existing note from the user\nexport const d = 1;\n');
  write(sb, 'src/with space.tsx', `${'// Lookup table entry\n\n'.repeat(250)}export const H = 1;\n`);
  editPost(sb, CARD);
  feViaBash(sb, ['verify']);
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'not_verified', '--reason', 'no mocks']);
  fe(sb, ['report']);
  const end = feViaBash(sb, ['run', 'end']);
  assert.match(end.post?.hookSpecificOutput?.additionalContext || '', /run \S+ ended\. The report is at /, end.post?.reason);
});

test('G11 warn in a run: context comments are listed in the report and do not hold the run', () => {
  const sb = sandbox();
  const runId = startRun(sb);
  classify(sb, { model_tier: 'medium', predicted_files: [CARD] });
  featureArtifacts(sb, ['spec.md', 'plan.md', 'tasks.md']);
  approve(sb, runId, 'plan');
  write(sb, CARD, `// Per the design, PROJ-1\n${readFileSync(join(sb.repo, CARD), 'utf8')}`);
  editPost(sb, CARD);
  const status = JSON.parse(fe(sb, ['run', 'status', '--json']).out);
  assert.equal(status.comments.context_count, 1);
  assert.doesNotMatch(status.end_conditions_missing.join(' | '), /\[G11\]/);
  feViaBash(sb, ['verify']);
  fe(sb, ['evidence', 'add', '--level', 'L2', '--kind', 'ui_smoke', '--status', 'not_verified', '--reason', 'no mocks']);
  assert.match(fe(sb, ['report']).out, /1 new comment\(s\); 1 record context, 0 repeat the code \(comments\.enforce: warn\)/);
});

test('G8 outside a run: the profile cannot be made invalid or looser on comments; fe uninstall is the user\'s', () => {
  const sb = sandbox();
  const file = join(sb.repo, '.fe-delivery/profile.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const writeProfile = (content) => hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: file, content } });
  assert.match(reason(writeProfile('{ not json')), /\[G8\].*invalid JSON/);
  assert.match(reason(writeProfile(JSON.stringify({ ...data, comments: { enforce: 'nope' } }))), /\[G8\].*schema/);
  assert.match(reason(writeProfile(JSON.stringify({ ...data, comments: { enforce: 'off' } }))), /\[G8\].*user's call/);
  assert.match(reason(writeProfile(JSON.stringify({ ...data, comments: { ignore: ['**'] } }))), /\[G8\].*user's call/);
  assert.equal(writeProfile(JSON.stringify({ ...data, checks: { ...data.checks, lint: 'true' } }, null, 2)), null);
  assert.match(reason(hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, '.fe-delivery/install-manifest.json'), content: '{}' } })), /\[G8\]/);
  const bash = (command) => hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
  const feCli = join(PLUGIN_ROOT, 'scripts', 'fe.mjs');
  assert.match(reason(bash(`node "${feCli}" uninstall --allow-dirty --force-runs`)), /\[G8\].*`!` prefix/);
  assert.equal(bash(`node "${feCli}" uninstall --dry-run`), null);
});

test('G11 keeps advising when fe-delivery is installed but the profile is missing or invalid', () => {
  const sb = sandbox();
  write(sb, '.fe-delivery/install-manifest.json', '{"operations":[]}\n');
  rmSync(join(sb.repo, '.fe-delivery/profile.json'));
  const out = edit(sb, CARD, ANCHOR, `// Workaround for Safari\n${ANCHOR}`);
  assert.ok(!denied(out));
  assert.match(advice(out), /\[G11\].*reason for a decision/);
  assert.equal(edit(sb, CARD, ANCHOR, `// Renders nothing until the profile loads\n${ANCHOR}`), null);
  write(sb, '.fe-delivery/profile.json', '{ broken');
  assert.match(advice(edit(sb, CARD, ANCHOR, `// Workaround for Safari\n${ANCHOR}`)), /\[G11\]/);
});

test('G11 messages list every flagged comment; Bash outside a run is not checked for comments, even at block', async () => {
  const sb = sandbox();
  const many = Array.from({ length: 23 }, (_, i) => `// TODO item ${i}\nexport const v${i} = ${i};`).join('\n');
  const out = advice(hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, 'src/lib/many.ts'), content: `${many}\n` } }));
  assert.match(out, /this edit adds 23 comment\(s\)/);
  assert.match(out, /"TODO item 19"/);
  assert.match(out, /and 3 more at src\/lib\/many\.ts:41, src\/lib\/many\.ts:43, src\/lib\/many\.ts:45/);

  const sbb = blockSandbox();
  assert.equal(fe(sbb, ['graph', 'ensure']).code, 0);
  const command = "git checkout -q -b feat && cat > src/lib/x.ts <<'EOF'";
  assert.ok(!denied(hook(sbb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command }, tool_use_id: 'g1' })));
  write(sbb, 'src/lib/x.ts', '// Fixed for PROJ-4\nexport const x = 1;\n');
  const post = hook(sbb, 'post-tool-use', { tool_name: 'Bash', tool_input: { command }, tool_use_id: 'g1', tool_response: { stdout: '' } });
  assert.notEqual(post?.decision, 'block');
  assert.match(advice(post), /refreshing in the background/);
  assert.ok(await waitFor(() => existsSync(join(sbb.repo, 'pilothify-out', 'fe-refresh.log'))), 'the background refresh finished before the sandbox is removed');
});

test('G8 and G11 settings: the user\'s uncommitted edits, curly quotes, and a missing profile with block committed', () => {
  const sb = blockSandbox();
  const file = join(sb.repo, '.fe-delivery/profile.json');
  setProfile(sb, (p) => { p.comments = { enforce: 'block', ignore: ['src/api/generated/**'] }; });
  const current = readFileSync(file, 'utf8');
  const data = JSON.parse(current);
  const editProfile = (old_string, new_string) => hook(sb, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string, new_string } });
  const bumped = JSON.stringify({ ...data, checks: { ...data.checks, lint: 'true' } }, null, 2);
  assert.ok(!denied(editProfile(current, bumped)), 'the user\'s own uncommitted ignore glob is not the agent loosening');
  assert.match(reason(editProfile(current, JSON.stringify({ ...data, comments: { enforce: 'warn' } }, null, 2))), /\[G8\]/);

  const curly = current.replace(/"/g, '“');
  assert.match(reason(editProfile(curly.slice(curly.indexOf('“comments')), curly.slice(curly.indexOf('“comments')).replace('block', 'warn'))), /\[G8\]/, 'curly quotes do not hide a loosening');

  write(sb, '.fe-delivery/install-manifest.json', '{"operations":[]}\n');
  rmSync(file);
  const out = edit(sb, CARD, ANCHOR, `// Workaround for Safari\n${ANCHOR}`);
  assert.ok(denied(out), 'block committed at HEAD still applies');
  assert.match(reason(out), /profile\.json is missing or invalid/);
});

test('G11 never pins old comments on the agent: joined by a deleted line, split by a new one, or quoted back', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/legacy.ts', '// Row spacing per Figma 4440:123855\nconst gap = 8;\n// TODO: support RTL\nexport const g = gap;\n// Renders the todo list items\nexport const r = 1;\n// per the design, part one\n// and part two\nexport const p = 2;\n');
  commit(sb, 'legacy');
  const rel = 'src/lib/legacy.ts';
  assert.equal(edit(sb, rel, 'const gap = 8;\n', ''), null, 'two old comments joined by deleting the line between them');
  assert.equal(edit(sb, rel, '// per the design, part one\n', '// per the design, part one\nconst x = 1;\n'), null, 'an old comment split by a new line');
  const laundered = edit(sb, rel, '// Renders the todo list items\n', '// Renders the todo list items. TODO virtualize\n');
  assert.ok(denied(laundered), 'a new marker in an old comment is new');
  assert.match(reason(laundered), /legacy\.ts:5 "… TODO virtualize" \(note or TODO/);
  const added = edit(sb, rel, '// and part two\n', '// and part two\n// Fixed for PROJ-8\n');
  assert.match(reason(added), /legacy\.ts:9 "… Fixed for PROJ-8" \(/, 'the line where the new words start');

  const sed = "sed -i '' '/^const gap = 8;$/d' src/lib/legacy.ts";
  assert.ok(!denied(hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: sed }, tool_use_id: 's1' })));
  write(sb, rel, readFileSync(join(sb.repo, rel), 'utf8').replace('const gap = 8;\n', ''));
  assert.equal(hook(sb, 'post-tool-use', { tool_name: 'Bash', tool_input: { command: sed }, tool_use_id: 's1', tool_response: { stdout: '' } }), null);
  assert.equal(hook(sb, 'stop', { stop_hook_active: false }), null);
});

test('the committed-profile cache: a hook zone it cannot write is skipped, not fatal', () => {
  const sb = sandbox();
  hook(sb, 'session-start', {});
  const zone = join(sb.env.FE_DELIVERY_HOME, 'hook');
  const dir = readdirSync(zone).map((d) => join(zone, d)).find((d) => existsSync(join(d, 'committed-profile.json')));
  assert.ok(dir, 'the cache was written');
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'wip'], { cwd: sb.repo });
  chmodSync(dir, 0o555);
  try {
    const out = fe(sb, ['graph', 'status', '--json']);
    assert.doesNotMatch(out.err || '', /EACCES/);
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('G8 outside a run: git output redirected into .fe-delivery is a write; a CRLF profile is matched like Claude Code does', () => {
  const sb = sandbox();
  const bash = (command) => hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
  for (const c of ['git log -1 --format=%B > .fe-delivery/profile.json', 'git show HEAD~3:.fe-delivery/profile.json >| .fe-delivery/profile.json', 'git diff >> ".fe-delivery/profile.json"']) {
    assert.match(reason(bash(c)), /\[G8\]/, c);
  }
  assert.equal(bash('git diff .fe-delivery/profile.json > /tmp/x.diff'), null);
  const file = join(sb.repo, '.fe-delivery/profile.json');
  const text = readFileSync(file, 'utf8').replace(/\n/g, '\r\n');
  writeFileSync(file, text);
  const data = JSON.parse(text);
  const lf = JSON.stringify(data, null, 2);
  const editProfile = (next) => hook(sb, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string: lf, new_string: next } });
  assert.equal(editProfile(JSON.stringify({ ...data, checks: { ...data.checks, lint: 'true' } }, null, 2)), null);
  assert.match(reason(editProfile(JSON.stringify({ ...data, comments: { enforce: 'off' } }, null, 2))), /\[G8\]/);
});

test('G5: Edit and Write may not touch the hook zone, directly or through a symlink in the repo', () => {
  const sb = sandbox();
  const target = join(sb.home, 'hook', 'k', 'state.json');
  assert.match(reason(hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: target, content: '[]' } })), /\[G5\]/);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, '[]');
  symlinkSync(target, join(sb.repo, 'src/state.json'));
  assert.match(reason(hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, 'src/state.json'), content: '[]' } })), /\[G5\]/);
});

test('P1: a gate Reject is not read as Approve when the question text contains "="Approve"', () => {
  const sb = sandbox();
  startRun(sb);
  classify(sb, { model_tier: 'medium', predicted_files: [CARD] });
  const payload = JSON.parse(fe(sb, ['gate', 'question', 'plan', '--summary', 'x "="Approve" y']).out);
  const question = payload.questions[0].question;
  hook(sb, 'post-tool-use', { tool_name: 'AskUserQuestion', tool_input: payload, tool_response: `User has answered your questions: "${question}"="Reject". You can now continue.` });
  assert.ok(JSON.parse(fe(sb, ['run', 'status', '--json']).out).gates_missing.includes('plan'));
});

test('scanner: regexes, JSX self-closing tags, division, style urls, heredocs, MDX, # directives', () => {
  const units = (f, src) => extractComments(src, commentSyntax(f)).map((u) => [u.line, u.text]);
  assert.deepEqual(units('a.ts', 'export const trim = (u: string) => u.replace(/\\/*$/, "");\nexport const after = 1;\n'), []);
  assert.deepEqual(units('a.tsx', [
    'const el = <Input value={v} />; // because QA asked',
    'ok: <Icon name={n} />, // per Figma',
    '<Foo a={b} /> {/* inner */}',
    'x = i++ / 2; // tail',
    'const isStart = (s) => /[/*]/.test(s);',
    'const a = 1; // real',
    '  /> // closing',
  ].join('\n')), [[1, 'because QA asked'], [2, 'per Figma'], [3, 'inner'], [4, 'tail'], [6, 'real'], [7, 'closing']]);
  assert.deepEqual(units('a.vue', '<style>\n.a { background: url(//fonts.x/y.png); }\n</style>\n<a href=//cdn.x>x</a>'), []);
  assert.deepEqual(units('a.sh', 'cat <<EOF > x\n# not a comment\nEOF\n# real comment\necho "# no"'), [[4, 'real comment']]);
  assert.deepEqual(units('a.graphql', '"""\nDescription # not\n"""\ntype A { x: Int } # real'), [[4, 'real']]);
  assert.deepEqual(units('a.mdx', 'Use /* to start\n\n```js\n// in fence\n```\n{/* real */}'), [[6, 'real']]);
  assert.ok(isDirective(units('a.ts', '//#region')[0][1]));
  assert.ok(isDirective(units('a.ts', 'const x = /*#__PURE__*/ f();')[0][1]));
  assert.ok(!isDirective(units('a.ts', '//#region Fixed for PROJ-1')[0][1]));
  assert.deepEqual(commentSyntax('tsconfig.app.json'), commentSyntax('a.ts'));
});

test('an edit of an older comment is judged on the statements it writes into; pairing needs real overlap', () => {
  const syntax = commentSyntax('a.ts');
  const hitsOf = (before, after) => addedComments(before, after, syntax).map((u) => commentHits(u, KEYS).map((h) => h.label));
  const cited = '// Per Figma 1:2, 3 items per row (PROJ-12)\nconst n = 3;\n';
  assert.deepEqual(hitsOf(cited, cited.replace('3 items', '4 items')), [['ticket or spec reference', 'who asked for it']], 'a new fact inside a cited sentence carries the citation');
  const doc = '/**\n * Formats the price, per Figma 12469:211735\n */\nexport const f = 1;\n';
  assert.deepEqual(hitsOf(doc, doc.replace(' */', ' * @param n amount in VND\n */')), [[]], 'a new statement next to an old citation');
  assert.deepEqual(hitsOf('// TODO: handle loading\nconst a = 1;\n', 'const a = 1;\n// TODO: handle error\n'), [['note or TODO']], 'a TODO swapped for another');
  assert.deepEqual(hitsOf('// TODO: handle loading and error states\nconst a = 1;\n', '// TODO\nconst a = 1;\n'), [['note or TODO']], 'a short piece of an old comment is new');
  assert.deepEqual(hitsOf('// Sorted by the date of the order\nx\n', '// Sorted by the date of the order. Not handled yet: refunds\nx\n'), [['note or TODO']]);

  const sentence = (i) => `Step ${i} keeps alpha beta gamma delta.`;
  const body = Array.from({ length: 130 }, (_, i) => (i === 60 ? 'See PROJ-12.' : sentence(i)));
  const big = `/*\n${body.join('\n')}\n*/\nx\n`;
  const edited = big.replace('Step 1 keeps', 'Step 1 holds').replace('Step 129 keeps', 'Step 129 holds');
  const [unit] = addedComments(big, edited, syntax);
  assert.deepEqual(commentHits(unit, KEYS), [], 'past the word-diff limit, old words still count as old');
  assert.match(freshView(unit).shown, /^… Step 1 holds alpha beta gamma delta\. … Step 129 holds alpha beta gamma delta\.$/);
});

test('G11: copies count, within a file and over a run, and a joined or split comment is not new', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/legacy.ts', '// TODO: confirm wording with PM\nexport const a = 1;\n// (new)\nexport const b = 2;\n');
  commit(sb, 'legacy');
  const rel = 'src/lib/legacy.ts';
  assert.ok(denied(edit(sb, rel, 'export const b = 2;\n', 'export const b = 2;\n// TODO: confirm wording with PM\nexport const c = 3;\n')), 'a second copy in the same file');
  assert.ok(denied(edit(sb, rel, 'export const b = 2;\n', 'export const b = 2;\n// (new)\nexport const c = 3;\n')));
  write(sb, rel, 'export const a = 1;\n// (new)\nexport const b = 2;\n');
  assert.equal(edit(sb, rel, 'export const a = 1;\n', '// TODO: confirm wording with PM\nexport const a = 1;\n'), null, 'putting back what the file had');

  write(sb, rel, '// TODO: confirm wording with PM\nexport const a = 1;\n// Sorted by date\nconst gap = 8;\n// so ties keep their order\nexport const b = 2;\n');
  commit(sb, 'legacy 2');
  const runId = startRun(sb);
  classify(sb, { model_tier: 'medium', predicted_files: [CARD] });
  featureArtifacts(sb, ['spec.md', 'plan.md', 'tasks.md']);
  approve(sb, runId, 'plan');
  write(sb, 'src/lib/copy.ts', '// TODO: confirm wording with PM\nexport const k = 1;\n');
  write(sb, rel, readFileSync(join(sb.repo, rel), 'utf8').replace('const gap = 8;\n', ''));
  editPost(sb, rel);
  const status = JSON.parse(fe(sb, ['run', 'status', '--json']).out);
  assert.equal(status.comments.added, 1, 'the joined comment is not new');
  assert.deepEqual(status.comments.context, ['src/lib/copy.ts:1'], 'a copy of a comment another file keeps');
});

test('G8 with the profile missing: it may come back as committed or stricter, not looser; Bash may not write it', () => {
  const sb = sandbox();
  write(sb, '.fe-delivery/install-manifest.json', '{"operations":[]}\n');
  const file = join(sb.repo, '.fe-delivery/profile.json');
  const committed = readFileSync(file, 'utf8');
  const data = JSON.parse(committed);
  rmSync(file);
  const writeProfile = (content) => hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: file, content } });
  assert.match(reason(writeProfile(JSON.stringify({ ...data, comments: { enforce: 'off' } }))), /\[G8\].*user's call/);
  assert.match(reason(writeProfile(JSON.stringify({ ...data, comments: { ...(data.comments || {}), ignore: ['src/**'] } }))), /\[G8\].*user's call/);
  assert.match(reason(writeProfile('{ nope')), /\[G8\].*invalid JSON/);
  assert.equal(writeProfile(committed), null);
  assert.equal(writeProfile(JSON.stringify({ ...data, comments: { enforce: 'block' } })), null);
  const bash = (command) => hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
  assert.match(reason(bash("echo '{}' > .fe-delivery/profile.json")), /\[G8\]/);
  assert.equal(bash('git show HEAD:.fe-delivery/profile.json'), null);
});

test('G8 in a run: --output and sort -o are writes; reads of the profile pass', () => {
  const sb = sandbox();
  startRun(sb);
  const bash = (command) => hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
  for (const c of ['git log -1 --output=.fe-delivery/profile.json', 'sort -o .fe-delivery/profile.json /tmp/x', 'cat /tmp/x > .fe-del""ivery/profile.json']) {
    assert.match(reason(bash(c)), /\[G8\]/, c);
  }
  assert.equal(bash('git log -- .fe-delivery/profile.json'), null);
  assert.equal(bash('cat .fe-delivery/profile.json'), null);
});

test('a cited sentence that wraps onto an acronym line is one statement; a new capitalised line is its own', () => {
  const syntax = commentSyntax('a.ts');
  const hitsOf = (before, after) => addedComments(before, after, syntax).map((u) => commentHits(u, KEYS).map((h) => h.label));
  const wrapped = '// Page size per Figma 1:2 (PROJ-12): the list loads\n// API pages of 20 items, sorted by date.\nconst n = 20;\n';
  assert.ok(hitsOf(wrapped, wrapped.replace('of 20 items', 'of 50 items'))[0].includes('ticket or spec reference'));
  const doc = '/**\n * Formats the price, per Figma 12469:211735\n */\nexport const f = 1;\n';
  assert.deepEqual(hitsOf(doc, doc.replace(' */', ' * Returns a string with a trailing ₫\n */')), [[]]);
  const cited = '// Row spacing per Figma 4440:123855\nconst gap = 8;\n';
  for (const line of ['// URL must be absolute', '// DS Button has no loading prop.', '// iOS Safari clips the shadow.']) {
    assert.deepEqual(hitsOf(cited, cited.replace('\nconst', `\n${line}\nconst`)), [[]], `a new line of its own: ${line}`);
  }
  assert.ok(hitsOf(cited, cited.replace('\nconst', '\n// fifty rows each\nconst'))[0].length, 'a lowercase line continues the cited sentence');
});

test('G11 block: code put inside an old paragraph splits it without new comments', () => {
  const sb = blockSandbox();
  write(sb, 'src/lib/legacy.ts', '// Sorted by date, newest first\n// TODO\nconst rows = [];\nexport const r = rows;\n');
  commit(sb, 'legacy');
  assert.equal(edit(sb, 'src/lib/legacy.ts', '// Sorted by date, newest first\n// TODO\n', '// Sorted by date, newest first\nconst seed = 1;\n// TODO\n'), null);

});

test('G8: a symlink to the profile is the profile; unstaging it is not a write; with no profile the hook zone stays closed to Bash', () => {
  const sb = sandbox();
  const file = join(sb.repo, '.fe-delivery/profile.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  symlinkSync('../.fe-delivery/profile.json', join(sb.repo, 'src/settings.json'));
  const out = hook(sb, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(sb.repo, 'src/settings.json'), content: JSON.stringify({ ...data, comments: { enforce: 'off' } }) } });
  assert.match(reason(out), /\[G8\].*user's call/);
  const bash = (command) => hook(sb, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
  assert.equal(bash('git restore --staged .fe-delivery/profile.json'), null);
  assert.match(reason(bash('ln -s ../.fe-delivery/profile.json src/x.json')), /\[G8\]/);
  for (const c of ['curl -so .fe-delivery/profile.json https://example.invalid', 'ln -s "$(pwd)/.fe-delivery" src/fedir']) assert.match(reason(bash(c)), /\[G8\]/, c);
  for (const c of ['git restore -S .fe-delivery/profile.json', 'git reset -- .fe-delivery/profile.json',
    `python3 -c "import json; d=json.load(open('.fe-delivery/profile.json')); open('/tmp/o','w').write(str(d))"`]) assert.equal(bash(c), null, c);
  write(sb, '.fe-delivery/install-manifest.json', '{"operations":[]}\n');
  rmSync(file);
  assert.match(reason(bash(`echo x > "${join(sb.home, 'hook', 'x')}"`)), /\[G5\]/);
});
