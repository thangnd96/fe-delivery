// What G11 says about a comment: the context it records (ticket, spec, who asked, history,
// decision reasons, notes, "we"), whether it only repeats the code it annotates, and, for an edit
// of an older comment, which statements the edit wrote words into.
import { isDirective } from './comment-scan.mjs';

// Texts this long that some file had are taken as moved, and a piece this long cut from an old
// comment is paired with it.
export const MIN_MOVED = 12;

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
