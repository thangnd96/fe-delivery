# fe-delivery

Plugin Claude Code để giao việc Front-End có kiểm soát. Từ một Jira key, một Figma URL hoặc một yêu cầu thường, plugin dẫn qua các bước:

1. Intake cách ly.
2. Phân loại hai trục: tier và risk.
3. Chạy chuỗi Spec Kit tương xứng với tier.
4. Human gate.
5. Kiểm chứng có bằng chứng.
6. Report.

Các luật không có ngoại lệ được **hook cưỡng chế**, không chỉ ghi trong prompt.

Các quyết định thiết kế (ADR, kèm nguồn: tài liệu Claude Code, Spec Kit, Anthropic Engineering, OWASP, Meta "Agents Rule of Two") được duy trì trong bộ blueprint kiến trúc đi kèm.

## Thành phần

| Thành phần | Vai trò |
|---|---|
| Skill `fe-deliver` | Conductor, và là skill duy nhất model tự gọi được. Các tier nằm trong `references/`. |
| Skill `/fe-delivery:fe-setup`, `/fe-delivery:fe-uninstall`, `/fe-delivery:speckit-upgrade` | Cài vào repo; gỡ sạch theo manifest; nâng cấp Spec Kit có review. Chỉ chạy khi người dùng gọi. |
| Agent `fe-intake`, `fe-verifier`, `fe-reviewer` | Intake chỉ đọc; kiểm chứng L2/L3; review độc lập. |
| `hooks/hooks.json` → `scripts/hook.mjs` | Guard: U1 · S · G0–G11 · SA · P1–P4 · T1. |
| `scripts/fe.mjs` | CLI cho conductor: `run`, `intake`, `classify`, `gate`, `verify`, `evidence`, `report`, `graph ensure\|status`, `git-hooks`, `profile check\|suggest`, `stats`, `doctor`, `install`, `uninstall`. |
| `scripts/graph-refresh.mjs` | Refresh graph ở nền sau lệnh git đổi cây làm việc (do P4 khởi chạy). |
| `schemas/` | profile, intake, classification, evidence, claim. |
| `compat/speckit.json` | Phiên bản Spec Kit, pilothify và Claude Code mà plugin đã kiểm. |

Script dùng Node.js ≥ 18 và không có dependency nào. Máy dev FE luôn có sẵn Node.

## Luật của guard

| Rule | Hook | Nội dung |
|---|---|---|
| U1 | UserPromptSubmit | Bắt Jira key (chỉ các project key trong profile), Figma URL và token `[tier:…]`, `[stop-after:…]`. Token `[no-run]` cho phép bỏ qua workflow. |
| G0 | PreToolUse | Prompt có Jira/Figma thì chưa được sửa file hay chạy Spec Kit cho tới khi có run. |
| G1 | PreToolUse | Thứ tự skill `speckit-*` suy ra từ artifact trên đĩa và approval đã ghi. |
| G2 | PreToolUse | Sửa source cần gate đã được duyệt; tier Spec Kit cần có `tasks.md` trước. |
| G3 | PreToolUse | File thuộc vùng rủi ro mà classification chưa gắn cờ → phải phân loại lại. |
| G4 | PreToolUse | Vượt ngân sách diff của tier → phải phân loại lại. |
| G5 | PreToolUse | Chặn mở phiên `claude` lồng nhau, `specify workflow run/resume`, cờ `--dangerously-skip-permissions`, và mọi truy cập hook zone (Bash, Edit, Write). Lệnh `claude` chỉ xem (`--version`, `plugin list`, `mcp list`, `plugin validate`) được phép; cài, gỡ, bật, tắt plugin, MCP hay config là việc của người dùng. Heredoc là dữ liệu (thân PR, commit, JSON cho `fe intake save`) không bị đọc như lệnh; heredoc mà shell hay `node -` chạy thì vẫn bị đọc. |
| G6 | PreToolUse | Câu hỏi gate phải đúng hai lựa chọn Approve/Reject và không được điền sẵn câu trả lời. |
| G7 | PreToolUse | Run shadow (dừng sau bước lập plan) không được sửa mã nguồn sản phẩm và không được gọi `speckit-implement`, `speckit-converge`, `speckit-bug-fix`, `speckit-bug-test`. Run là shadow khi profile đặt `rollout.mode = "shadow"`, khi người dùng viết `[stop-after:plan]`, hoặc khi chạy `fe run start --stop-after plan`. Nếu mã nguồn bị đổi qua đường khác (ví dụ Bash) thì run không kết thúc được cho tới khi hoàn tác. |
| G8 | PreToolUse | Khi đang giao việc, không được sửa `.fe-delivery/profile.json` và install manifest, bằng Edit/Write hay bằng Bash. Run luôn dùng bản profile chụp lúc bắt đầu, nên sửa hoặc xoá file giữa chừng cũng không nới được luật. Ngoài run, Edit/Write không được làm hỏng profile hay nới `comments`. Trong lẫn ngoài run, Bash không được ghi hai file này; đọc thì thoải mái. |
| G9 | PreToolUse | Graph trước: trong run, `fe-intake` chưa được tìm code bằng `grep`/`rg`/`find`/Grep/Glob khi run chưa có `pilothify query`/`explain` nào. Mỗi lần query được ghi lại cho report và cho `fe intake save`. |
| G10 | PreToolUse | `fe-reviewer` chỉ bắt đầu khi graph khớp cây làm việc, để `pilothify affected` thấy code mới (`fe graph ensure`). |
| G11 | PreToolUse | Comment smart: comment mới ghi ngữ cảnh hoặc chỉ nhắc lại code thì agent được báo ngay, kèm cách sửa. Mặc định (`warn`) không chặn; `comments.enforce: block` chặn comment ngữ cảnh. Áp dụng ở mọi repo có profile, kể cả ngoài run. Xem mục "Comment trong code". |
| SA | PreToolUse | `fe-intake`/`fe-reviewer` không được chạy lệnh mà câu lệnh cho thấy là ghi (redirect vào repo, `rm`/`mv`/`cp`/`tee`, `sed -i`, lệnh git đổi cây làm việc, index hay lịch sử, cài package, `--write`/`--fix`, cập nhật snapshot, script format, `pilothify update`); lệnh đọc, pipe, `2>/dev/null` và file nháp trong `/tmp` đều được. `fe-verifier` không sửa file. Subagent không được gọi MCP ghi ra ngoài (Jira, Figma, Slack, Drive…), và không được thao tác trình duyệt đã đăng nhập của người dùng; `create_session` của Figma và trình duyệt kiểm thử cục bộ (chrome-devtools, playwright) không tính là ghi. |
| P1 | PostToolUse | Ghi approval từ câu trả lời của người. Chỉ đúng chữ "Approve" mới được tính. |
| P2 | PostToolUse | Tính lại diff từ git; `last_edit_at` chỉ đổi khi nội dung file đổi. |
| P3 | PostToolUse | Chỉ tin trailer `FE_*` khi lệnh là một lệnh `fe` trần (không nối lệnh): bắt đầu run, ghi evidence, kết thúc run. Evidence chỉ được nhận khi lệnh check trùng với lệnh trong profile chụp lúc bắt đầu run. |
| P4 | PostToolUse | Lệnh git đổi cây làm việc (`checkout`, `switch`, `pull`, `merge`, `rebase`, `reset`, `stash`, `restore`, `cherry-pick`, `revert`) khởi chạy `pilothify update` ở nền. |
| T1 | Stop | Run có thay đổi mà thiếu điều kiện → chặn một lần cho mỗi lượt sửa. Mỗi check phải có lần chạy **pass** sau lần sửa cuối; check fail cũng được ghi lại, nhưng ghi lại là bằng chứng của việc fail. Với `comments.enforce: block`, comment ngữ cảnh mà run thêm vào (G11) cũng là một điều kiện còn thiếu. `fe run end` tự chạy các check chưa có kết quả sau lần sửa cuối, và hook tự viết report, nên report không còn là điều kiện agent phải tự làm. |

G9, G10 và bước kiểm graph của `fe intake save` theo `graph.enforce` trong profile: `warn` (mặc định) cho đi tiếp, cảnh báo ở console và ghi vào report; `block` từ chối; `off` bỏ qua.

## Comment trong code

Agent hay comment vô tội vạ: nhắc lại code, kể việc vừa làm, ghi ticket và lý do. Comment ghi ngữ cảnh về sau thành "tư liệu" để agent biện minh cho cách làm sai. G11 hướng agent viết comment **smart**: ít, và comment nào cũng đáng đọc. Mặc định G11 không chặn gì: hook nhắc ngay lúc agent viết, kèm cách sửa.

- **Comment nên viết:** chỉ ở chỗ người chỉ đọc code dễ hiểu sai hoặc mất thời gian, và nói về code như hiện tại để comment còn đúng tới khi code đó đổi:
  - bất biến, edge case, đơn vị, thứ tự, công thức không hiển nhiên;
  - sự thật lâu dài mà code dựa vào: hợp đồng API, hành vi trình duyệt, dạng dữ liệu. Ví dụ `// /wallet returns amounts in cents.`
- **Comment bị nhắc** (Anh và Việt). Hook nêu comment nào, cụm nào bị bắt, và cách sửa cho từng loại:
  - **nhắc lại hoặc kể lại code:** comment một dòng nằm sát dòng code nó chú thích, và
    - mọi từ (tối đa 5) đã có trong dòng code đó: `// Page size` trên `pageSize: number;`, `{/* Header */}` trên `<Header />`;
    - hoặc là một câu lệnh ngắn (tối đa 6 từ) mà mọi từ ngoài động từ đều đã có trong dòng code đó: `// Show error toast` trên `toast.error(e)`, `// Reset all filters` trên `const resetFilters = …`.

    Không bị xét: comment chia mục kiểu `// ── Main ──`, comment nhiều dòng, comment có số hay dấu `:`, câu có "only", "when", "before", "after", "so", "not", "chỉ", "khi", "để", "theo"…, câu lệnh có từ mà code không có (`// Convert cents to dong` trên `c / 100`), và câu lệnh ngắn nằm trên khai báo (prop, type, `export const`), vì ở đó nó là tài liệu. Sửa: xoá;
  - **tham chiếu ticket, spec, Figma, review:** key Jira (`PROJ-12`, `NB-5576`, cả chữ thường sau "see"), `FR-003`, `FR-019a`, `AC04`, `T012`, node Figma `12469:211735`, `PR #42`, "See #123", "Design: …", tham chiếu kiểu Spec Kit: `spec 008`, `§2.1`, `research R3`, `contract §6`, `contracts/….md`, `(D26)`, `decision D26`, `CHK012`, `EC-2`, `Story 2`, và tham chiếu tài liệu và quyết định: `Review #4`, `prd L529`, `uic L181`, "the PRD", `PRD 9.2`, `Decision 26`, `ADR 0007`, `Issue 123`. Mã lỗi kiểu `ERR-401`, `RUNTIME-001`, `CVE-…` không tính; `prd` viết thường không kèm số dòng (môi trường production) không tính. Sửa: bỏ tham chiếu; người đọc cần quy tắc thì ghi chính quy tắc;
  - **ai yêu cầu:** "per the design", "per PR review", "per review comments", "following the spec", "to match the mock", "because the design …", "as requested by QA", "requested by product", "confirmed with BE", "agreed with BE", "confirmed by QA", "PM confirmed", "the design team asked", "Requirement: …", "theo yêu cầu của PM", "vì design …", "cho đúng thiết kế", "chốt với PM", "theo confirm của BE". Không tính: "Score per review", "Data requested by the chart", "đã confirm với khách" (trạng thái nghiệp vụ); "design system", "design token", "theo design system"; "the spec", "as specified" hay "Requirements:" trong câu nói về chuẩn web hay nền tảng ("According to the spec, fetch rejects…", "As specified by RFC 7231", "Requirements: Node 18+"). Sửa: nói code làm gì, không nói ai muốn;
  - **lịch sử thay đổi:** "Fixed …", "Added the …", "Simplified the …", "Now uses …", "Previously, …", "it used to", "this fix", "(new)", "đã thêm", "chỉnh lại", "trước đây". Động từ đầu câu chỉ tính khi kể việc đã làm ("Added a guard"), không tính khi tả trạng thái ("Added items show a badge", "Switched to the compact layout below 640px", "Previously focused element regains focus"). Sửa: tả code như hiện tại; lịch sử để trong commit message;
  - **lý do của một quyết định:** "on purpose", "intentionally", "by design", "just in case", "for now", "for backward compatibility", "workaround", "temp fix", "Kept for legacy …", "Why we …"/"Why not …" ở đầu câu, "do not remove", "để tương thích ngược", "đừng xoá đoạn này", "cố ý", "phòng trường hợp", "lý do là …", "Lý do chuyển: …", "vì lý do …", "tạm thời", "tạm ẩn". "lý do" dùng như danh từ ("ô nhập lý do", "giữ lý do cũ") không tính. Sửa: bỏ; nếu code dựa vào một sự thật lâu dài thì ghi sự thật đó;
  - **ghi chú:** `TODO`, `FIXME`, `NOTE:`, "not handled yet", "handle later", "will be replaced", "revert this", "remove this after the release", "lưu ý:", "xử lý sau", "sau này sẽ", "chờ BE", "xoá sau khi BE xong". Sửa: làm luôn, hoặc báo người dùng;
  - **giọng "we" kể quyết định:** "we decided", "we need", "we should", "we'll", "let's", "chúng ta", "chúng tôi", "tôi đã thêm". "so we key by both", "our time zone" hay chữ trích từ giao diện ("Tôi đồng ý", "Tôi cần hỗ trợ") không bị nhắc.

  Lý do kỹ thuật ("because the API returns cents", "so that", "to avoid", "ensures", "since the API …", "instead of throwing", "which is why …", "vì", "để tránh", "thay vì") không bị nhắc.
- **Đơn vị xét:** các dòng `//` (hoặc `#`) liền nhau là một comment, nên comment ngữ cảnh chia nhiều dòng vẫn bị bắt; directive trần đứng riêng.
- **Chỉ xét câu agent viết vào:** khi comment mới là bản sửa của comment cũ, hook so từng từ giữa hai bản, rồi xét những câu có từ mới. Một câu dừng ở dấu chấm, hoặc ở dòng mới khi dòng sau mở câu mới: `@`, gạch đầu dòng, hay một từ viết hoa chữ đầu (không phải từ viết tắt như `API`, `NFC`) sau một dòng không kết thúc bằng từ nối ("the", "of", "per", "và"…). Một dòng mà mọi từ đều mới và không mở đầu bằng chữ thường (`// URL must be absolute`, `// iOS Safari clips the shadow.`) cũng là câu riêng. Vì vậy:
  - thêm dòng `@param` vào JSDoc cũ có "per Figma …" không bị nhắc;
  - đổi "3 items" thành "4 items" trong `// Per Figma 1:2, 3 items per row (PROJ-12)` thì bị nhắc: câu đó giờ mang thông tin mới dưới trích dẫn cũ. Câu cũ xuống dòng sang một dòng mở đầu bằng từ viết tắt (`// API pages of 20 items`) vẫn là một câu;
  - thêm "TODO" vào comment cũ thì bị nhắc dù comment cũ có chữ "todo"; xoá `// TODO: handle loading` rồi viết `// TODO: handle error` trong cùng một lần sửa cũng bị nhắc;
  - xoá dòng code nằm giữa hai comment cũ (chúng dính lại thành một đoạn), hay chèn dòng code vào giữa một comment cũ, không bị nhắc và không được đếm là comment mới;
  - chỉ thêm dấu câu không tính là viết.

  Comment mới được ghép với comment cũ khi nó là mảnh cắt ra từ comment cũ (từ 12 ký tự, hoặc trọn các dòng đầu hay cuối của đoạn cũ, như `// TODO` cuối đoạn khi chèn code vào giữa), nối các comment cũ lại, hoặc giống ít nhất nửa số từ (không tính từ đệm như "the", "to"). Mảnh ngắn hơn, như `// TODO` cắt từ `// TODO: handle loading and error states`, được xét như comment mới. Phần khác nhau quá 500 từ mỗi bên thì so theo tập từ.
- **Lời nhắc** trích nguyên các câu có chữ mới (`"… TODO virtualize"`) và dòng bắt đầu chữ mới; liệt kê đủ 20 comment đầu kèm cụm bị bắt, phần còn lại theo vị trí `file:dòng`.
- **Mức** (`comments.enforce` trong profile):
  - `warn` (mặc định, kể cả khi profile không có khoá này): edit luôn đi qua. Hook báo cho agent ngay trong lượt đó, và report liệt kê các comment bị nhắc;
  - `block`: chặn thêm edit có comment ngữ cảnh, và chặn kết thúc run khi diff còn comment ngữ cảnh. Comment nhắc lại code vẫn chỉ được nhắc;
  - `off`: bỏ qua.

  `comments.ignore`: glob cho code sinh tự động.
- **Không bị xét:**
  - directive trần, khớp nguyên dòng: `eslint-disable-next-line <rule>`, `@ts-expect-error`, `prettier-ignore`, magic comment của webpack/vite, `#region`, `@type {…}`, … Có chữ đi sau (`-- lý do`) thì phần chữ được xét như comment thường;
  - comment file đã có trước edit, hoặc file đã có ở commit gốc (trong run là commit lúc bắt đầu run, ngoài run là `HEAD`). Hook đếm số bản: chép thêm một bản `// (new)` hay `// TODO: confirm wording with PM` mà file đã có vẫn bị nhắc. Sửa số trên dòng có `// TODO` cũ không làm comment đó thành mới;
  - lúc Edit: comment mà một file khác đã có ở commit gốc, nguyên văn và dài từ 12 ký tự, được coi là đi theo code chuyển chỗ. Trong run, comment chỉ được coi là chuyển chỗ khi file kia mất nó; chép từ file khác mà file kia vẫn giữ thì tính là mới;
  - file khớp `comments.ignore`, file không phải code và artifact của Spec Kit (`specs/`, `.specify/`).
- **Các lớp kiểm:**
  - **PreToolUse:** dựng nội dung file sau edit rồi so toàn bộ comment trước và sau. Sửa chữ bên trong một comment có sẵn cũng bị thấy. Edit có `old_string` rỗng được coi là tạo file. Edit có `old_string` không khớp nguyên văn (Claude Code còn khớp sau khi chuẩn hoá dấu nháy) thì xét phần text của chính edit.
  - **Trong run:** mỗi lần tính diff (P2), hook so comment của từng file đã đổi với bản ở commit gốc, tách rename thành xoá + thêm. File đã bẩn lúc bắt đầu run được so với trạng thái lúc đó. Comment chuyển giữa các file trong run thì triệt tiêu nhau; comment chỉ dính lại hay tách ra không được đếm. Comment viết bằng đường khác (Bash, heredoc) cũng vào report; ở mức `block`, comment ngữ cảnh khiến run không kết thúc được (T1, `fe run end`) cho tới khi bị xoá hoặc viết lại.
- **Không tự nới được:**
  - Ngoài run, agent sửa profile bằng Edit/Write vẫn được, trừ khi làm profile hỏng (JSON sai, sai schema) hoặc nới `comments` (hạ `enforce`, thêm glob vào `ignore`) so với file trên đĩa; thay đổi chưa commit của người dùng không làm agent bị chặn khi sửa khoá khác. Edit có `old_string` không khớp profile, kể cả sau khi chuẩn hoá dấu nháy và xuống dòng CRLF, bị chặn. Bash đọc `.fe-delivery/` và `git add`/`git commit`/`git push` thoải mái; lệnh ghi profile, install manifest, hay xoá hoặc ghi đè cả thư mục của repo này thì bị chặn, trong run lẫn ngoài run (`.fe-delivery/` của một clone khác, ví dụ trong `/tmp`, không tính). Hook nhận ra lệnh ghi bằng cách tách lệnh thành từ như shell (dấu nháy, `./`, `..`, `$(pwd)` chen trong đường dẫn không qua mặt được): redirect (kể cả `cat <<EOF > …`), `tee`, `cp`/`mv`/`rm`/`ln`/`touch`/`dd of=`, `sed -i`/`perl -i`, `git checkout|restore|rm … -- profile`, `--output=`, `sort -o`, `curl -o`/`wget`, `tar -x`/`unzip`, `bash -c "…"`. `git restore --staged` và `git reset -- profile` (chỉ đụng index) được phép. Cùng bộ nhận diện này quyết định lệnh nào subagent chỉ-đọc được chạy (SA). Edit/Write qua symlink trỏ tới profile hay tới thư mục `.fe-delivery` được xét như sửa profile. Agent không tự chạy `fe uninstall` được, trừ `--dry-run` (G8).
  - Khi profile đã track trong git, cấu hình `comments` có hiệu lực khi đã commit. Trước đó hook áp mức chặt hơn giữa profile trên đĩa và profile ở `HEAD`; `ignore` chỉ giữ các glob cả hai cùng có. Repo để `.fe-delivery/` ngoài git (như portal) thì người dùng sửa profile bằng tay.
  - Repo đã cài (có install manifest) mà profile bị xoá hoặc hỏng: các luật khác tắt, nhưng G11 vẫn chạy ở mức chặt hơn giữa mặc định (`warn`) và profile ở `HEAD`, hook zone vẫn đóng với cả Edit/Write và Bash, và G8 vẫn chặn tạo lại profile lỏng hơn profile ở `HEAD` (hoặc mặc định, khi `HEAD` không có) và chặn Bash ghi profile.
  - Edit/Write vào hook zone bị chặn (G5), kể cả qua symlink nằm trong repo.
- **Report** có mục `## Comments added`: comment ngữ cảnh lên trước, rồi comment nhắc lại code, kèm cụm bị bắt, rồi tới các comment mới khác. `fe run status --json` có trường `comments` (`added`, `context_count`, `context`, `repeats_count`, `repeats`).
- **`fe-reviewer`** bắt những comment lọt qua bộ dò (ngữ cảnh viết khác cụm quen, comment sai so với code), và không bắt comment nói bất biến, đơn vị hay sự thật lâu dài mà code dựa vào.
- **Giới hạn:** bộ dò là heuristic theo câu chữ, đủ để sửa thói quen viết comment của agent, không chặn được agent cố tình lách.
  - Comment ngữ cảnh không có cụm nào trong danh sách thì lọt; phần đó dựa vào `fe-reviewer`.
  - Nhãn chia mục ngắn (`// Dialogs` trên một key i18n có chữ `Dialog`, `// Create panel` trên `if (createMode)`) có thể bị nhắc là nhắc lại code.
  - Câu lệnh ngắn kể việc mà dùng từ khác code (`// Close modal` trên `setOpen(false)`), và phần lớn câu kể việc tiếng Việt, không bị nhắc; phần đó dựa vào hướng dẫn và `fe-reviewer`.
  - Comment viết qua Bash ngoài run không được xét, ở mọi mức. Trong run, comment viết bằng cách nào cũng vào report (và giữ run lại ở mức `block`). Lớp kiểm Bash ngoài run có ở các bản thử nghiệm 0.5.0 đã bị bỏ: không repo nào dùng `block`, nó phức tạp nhất và là nơi có nhiều lỗi nhất.
  - Lúc Edit, comment chép từ file khác (từ 12 ký tự) không được nhắc, vì hook chưa biết file kia có mất nó hay không; report của run vẫn đếm.
  - Sửa chính tả trong một câu cũ có trích dẫn cũng bị nhắc (ở mức `block` thì bị chặn): agent bỏ trích dẫn hoặc để nguyên câu.
  - Ở mức `block`, vài việc bình thường vẫn bị chặn, nên `warn` là mức nên dùng:
    - đổi tên một định danh được trích trong câu cũ có trích dẫn (`` `fetchUser` returns cents (FR-012) ``), bằng `replace_all` hay `sed -i`;
    - chuyển hàm kèm comment ngữ cảnh ngắn (dưới 12 ký tự, như `// HACK`) sang file khác: lúc Edit bị chặn, dù trong run thì triệt tiêu;
    - thêm một dòng viết hoa không có dấu chấm ngay trên một dòng cũ viết thường có trích dẫn (`// see PROJ-12`): hai dòng thành một câu.
  - Mảnh dưới 12 ký tự cắt từ giữa một comment cũ (không trọn dòng) được đếm là comment mới.
  - Run shadow (chỉ lập plan) không đổi mã nguồn nên Stop không nhắc `fe run end`; conductor tự chạy nó ở cuối bước lập plan.
  - Câu có trích dẫn xuống dòng sang dòng mở đầu bằng một từ viết hoa thường (`// Pages of 20 items`, `// GraphQL pages …`) bị coi là câu mới, nên đổi số liệu ở dòng đó không bị nhắc.
  - Thiếu profile thì `git checkout HEAD -- .fe-delivery/profile.json` cũng bị chặn, dù chỉ khôi phục bản đã commit; người dùng tự chạy lệnh này.
  - `git clean -fdx` xoá `.fe-delivery/` ở repo để thư mục này ngoài git (như portal), và mọi hook ngừng chạy; lỗi này có từ trước.
  - Hook chỉ thấy lệnh ghi qua chính câu lệnh. Không thấy: script nội tuyến (`node -e`, `python -c`, script đưa vào bằng heredoc) hay script chạy từ file, script trong `package.json` không mang tên format/fix/codegen (ví dụ `pnpm build`), `tsc` không có `--noEmit`, `git fetch`, `npx shadcn add`, đường dẫn ghép từ biến shell, `tar -xzf x.tgz` hay `unzip x.zip` không nêu đường dẫn. Đây là lựa chọn có chủ ý: không đuổi theo mọi cách lách bằng heuristic. Subagent chỉ-đọc được dặn không chạy những lệnh này. Profile ở `HEAD` vẫn là chốt chặn, trừ repo để `.fe-delivery/` ngoài git.
  - Scanner không phải parser thật. Ví dụ `//` nằm trong chữ của JSX (`<p>Use // to…</p>`) bị coi là comment.
  - File lớn hơn 2 MB không được kiểm.
  - Ghi vào hook zone hay xoá profile bằng Bash, với đường dẫn ghép từ biến, chỉ bị sandbox chặn; hook không thấy.
- Đầu phiên nhắc luật này cho mọi repo đã cài, kể cả repo cài từ bản cũ chưa có dòng này trong `CLAUDE.md`.

## Graph luôn khớp code

Graph khớp với một **cây làm việc**, không chỉ với một commit. fe ghi dấu `{ head, fingerprint }` sau mỗi lần refresh thành công. `fingerprint` là hash của `git status`, `git diff HEAD` và nội dung các file chưa track. Fingerprint không tính:
- thư mục `pilothify-out/`;
- các file mà template settings cấm đọc, nên sandbox của Claude Code không đọc được: `.env`, `.env.*` (kể cả `.env.example`), `*.pem` và `*.key`, ở mọi cấp thư mục. pilothify cũng không đưa các file này vào graph.
- path mà process không đọc được (EPERM/EACCES) do một luật cấm khác. Đó có thể là:
  - file đang track mà git báo nhầm là đã xoá;
  - file chưa track mà sandbox chỉ cho thấy tên;
  - thư mục không liệt kê được, nếu trong đó có file đang track.

  Dấu ghi lại các path này ở trường `unreadable`, và phía kiểm tra cũng bỏ qua đúng các path đó.

Với các luật cấm của template, dấu tính trong sandbox (lệnh `fe` do agent chạy) luôn khớp với dấu tính ngoài sandbox (hook của fe và lần refresh nền `graph-refresh.mjs`).

Nếu team tự thêm luật cấm đọc, còn ba giới hạn:
- Dưới luật đó có file chưa track hoặc file đã sửa: sau mỗi lần refresh nền, lần kiểm đầu tiên trong sandbox sẽ refresh thêm một lần.
- Hai trường hợp vẫn báo lệch như 0.4.2:
  - file chưa track trong một thư mục mà sandbox không liệt kê được, khi trong thư mục đó không có file đang track nào bị ẩn;
  - file mới hoặc file `git mv` đã stage vào path bị cấm theo từng file.
- Hơn 1.000 mục không đọc được: graph luôn bị coi là lệch, cho tới khi số path bị ẩn giảm xuống.

Khi git lỗi, hoặc vượt giới hạn 1.000 mục, fingerprint là `null` và graph bị coi là lệch. Lý do đầy đủ chỉ hiện khi chạy `fe graph status` trong sandbox. Ngoài sandbox, G10 chỉ báo là cây làm việc đã đổi kể từ lần refresh cuối. Mọi chỗ kiểm độ mới đều so cả hai phần. Graph thiếu `built_at_commit`, hoặc chưa có dấu, luôn bị coi là lệch.

| Thời điểm | Ai lo | Làm gì |
|---|---|---|
| Commit, đổi nhánh, merge, rebase (cả khi dev tự làm ngoài agent) | git hook của pilothify, cài bằng `fe git-hooks install` (mỗi clone một lần) | dựng lại ở nền |
| Agent chạy lệnh git đổi cây làm việc, kể cả `stash`/`reset`/`restore` | P4 | `pilothify update` ở nền |
| `fe run start` | fe | chờ khoá, rồi **dựng lại toàn bộ** (`pilothify update --full`) |
| `fe intake save`, `fe classify`, `fe verify` (trước fe-reviewer), `fe run end` | fe | chờ khoá; lệch dấu thì `pilothify update` |
| Sửa code trong task | không làm gì | |

- **Chờ khoá:** trước khi đọc graph, fe chờ `pilothify-out/.rebuild.lock` được nhả (mặc định tối đa 100 s, dưới timeout 2 phút của một lệnh Bash; đặt lại bằng `FE_DELIVERY_GRAPH_LOCK_TIMEOUT_MS`). Hết giờ thì báo rõ PID đang giữ khoá.
- **Từ chối ghi là lỗi:** khi pilothify từ chối ghi graph (guard chống co graph) hoặc thoát mã khác 0, `fe graph ensure` thoát mã 1 và dấu cũ được giữ nguyên.
- **Linked worktree:** hook của pilothify bỏ qua việc dựng lại ở đây; các điểm kiểm của fe vẫn tự refresh.
- **pilothify 0.1.5:** không có `--full` nên fe dùng `update --force`; `git-hooks install` cần 0.1.6.
- `fe graph status [--json]` cho biết graph còn khớp không, ai đang giữ khoá, và trạng thái git hook. Report có mục `## Graph`: số lần refresh, số query của intake theo exit code (0/3/4), có grep fallback không, và graph so với cây làm việc lúc viết report.

## Đo giá trị và ma sát: `fe stats`

`fe stats` tổng hợp từ bản ghi run trên máy (hoặc của cả team, xem dưới), theo ba nhóm:
- **đã giao:** số run, tier, Jira key, số file đã đổi (số dòng chỉ có trong `--json`: nó không đo được giá trị, và dễ thành thước đo người theo lượng code AI viết), số lần người duyệt gate, thời gian mỗi run và theo từng giai đoạn (intake, lập plan, code, check, chờ người trả lời gate);
- **bắt được trước review:** kết quả check, kiểm UI (L2), so Figma (L3), số kết quả fail được ghi lại rồi sửa trước khi run kết thúc, và tín hiệu làm lại: run sửa bug đụng lại file mã nguồn mà một run vừa giao đã đổi trong 14 ngày trước (tín hiệu để xem, không phải bằng chứng có lỗi);
- **chi phí của guard:** số lần bị chặn theo từng luật trên mỗi run và ngoài run, số lần Stop bị giữ, số lời nhắc comment (G11) trong và ngoài run, và số comment ngữ cảnh còn lại trong diff lúc kết thúc. Số lần bị chặn và Stop bị giữ được tách theo phiên bản plugin, để so một bản phát hành với bản trước. Mỗi run ghi phiên bản plugin từ 0.6.0; run cũ hơn được gộp vào nhóm "unrecorded".

```text
fe stats                          # repo này, trên máy này
fe stats --all                    # mọi repo trên máy này
fe stats --since 2026-11-24 --until 2026-12-07   # một sprint
fe stats --team                   # cả team, từ summary đã commit
fe stats --json
```

Bản markdown gửi thẳng cho lead được. Nhóm "chi phí của guard" là thước đo để giữ plugin không thành gánh nặng: luật nào chặn nhiều mà toàn chặn nhầm thì phải sửa luật, không bắt developer chịu.

### Kiểm UI tự động

Đặt `checks.ui_smoke` trong profile là một lệnh test UI tự chạy tới hết (Playwright, Storybook test runner, Cypress `run`). Khi run đổi giao diện mà L2 còn thiếu, `fe run end` chạy lệnh này, và kết quả pass được tính là bằng chứng L2, không cần `fe-verifier` làm tay.
- Một kết quả fail của `fe-verifier` luôn chặn kết thúc run. Khi đã đặt `ui_smoke`, chỉ một lần `ui_smoke` pass hoặc một kết quả pass của `fe-verifier` (khi lỗi do môi trường, không do UI) mới đủ cho L2; `not_verified` thì không.
- Mỗi check chạy trong một nhóm tiến trình riêng, bị dừng cả nhóm (kể cả server và trình duyệt nó mở) và tính là fail sau `checks_timeout_seconds` (mặc định 540 giây). Một lệnh không bao giờ thoát (chế độ watch, `--ui`) không treo được `fe run end`, và thông báo nói rõ là check bị dừng vì chạy quá lâu.
- Một lệnh `fe verify` hay `fe run end` chạy check trong tối đa 560 giây, để vừa một lệnh Bash 10 phút (`timeout: 600000`). Check không còn đủ thời gian thì để lại cho lần gọi sau, kèm hướng dẫn.
- `fe-verifier` vẫn dùng cho phần lệnh không bao phủ, và cho so Figma (L3).
- `fe profile suggest` gợi ý lệnh này theo nội dung script (`playwright test`, `test-storybook`, `cypress run`), không theo tên, và bỏ qua script mở công cụ tương tác (`--ui`, `open`, `watch`).

### Lưới an toàn cho subagent chỉ-đọc

Trong run, ngay trước mỗi lệnh Bash của `fe-intake` hay `fe-reviewer`, hook chụp trạng thái cây làm việc (các file git báo là đổi hay chưa track, kèm cỡ và thời điểm sửa; bỏ file bị ignore và thư mục của plugin). Sau lệnh, hook so lại. Nếu có file đổi trong lúc lệnh chạy, agent được báo ngay, kể cả khi câu lệnh không cho thấy là ghi (`node scripts/gen.mjs`), và report liệt kê lại. Thay đổi có trước lệnh không bị tính. Thay đổi có thể do người dùng sửa cùng lúc, nên agent được dặn chỉ hoàn tác khi chính lệnh đó gây ra, và report ghi "trong lúc agent chạy lệnh", không quy lỗi.

### Thử với đồng đội

[docs/PILOT.md](docs/PILOT.md): đợt thử 1–2 tuần, các chỉ số cần xem mỗi tuần và mục tiêu cho từng chỉ số.

### Chế độ team

Đặt `team.share_summaries: true` trong profile: mỗi run kết thúc ghi một summary vào `.fe-delivery/summaries/<run-id>.json`, để commit cùng thay đổi. Repo để `.fe-delivery/` ngoài git (như portal) thì summary không lên được git, nên chế độ team không dùng được ở đó. Summary không chứa mã nguồn: phiên bản plugin, tier, thời gian (cả theo giai đoạn), kết quả check và kiểm UI, số lần bị chặn, đường dẫn các file đã đổi (tối đa 200, cho tín hiệu làm lại), tên tác giả theo `git config user.name`. `fe stats --team` đọc các summary đó để ra báo cáo theo sprint cho cả team. Profile đã commit vào repo là profile chung của team.

## State nằm ngoài repo

- **Agent zone** `~/.fe-delivery/agent/`: CLI `fe` ghi vào đây, gồm cả dấu độ mới của graph theo từng checkout, nhật ký graph của run và bản ghi git hook do fe cài. Settings cho phép sandbox ghi vào thư mục này.
- **Hook zone** `~/.fe-delivery/hook/`: chỉ hook ghi, gồm active run, approval, evidence đo được, diff, events. Bash bị chặn truy cập ở hai lớp: rule G5 và sandbox.

Khi tắt sandbox, việc bảo vệ hook zone chỉ còn ở mức best-effort; `fe doctor` sẽ cảnh báo.

## Cài đặt

Plugin được phát hành qua `piloth-marketplace`:

```text
/plugin marketplace add thangnd96/piloth
/plugin install fe-delivery@piloth-marketplace
```

Sau đó mở repo FE và chạy `/fe-delivery:fe-setup`. Bước profile dùng `fe profile suggest` để soạn sẵn từ chính repo (trình quản lý package, các check có thật, cổng dev, Jira key trong lịch sử git, glob vùng rủi ro khớp file có thật); người dùng chỉ việc duyệt. pilothify chỉ cài từ GitHub và phải pin tag (xem `compat/speckit.json`). Hướng dẫn 10 phút: [docs/QUICKSTART.md](docs/QUICKSTART.md). English overview: [README.en.md](README.en.md).

- **Chế độ chạy:** `rollout.mode` mặc định là `full`. Đặt `shadow` nếu muốn thử: mọi run chỉ phân loại và lập plan, không sửa code. Mỗi team tự chọn.
- **Jira:** profile chỉ cần project key để nhận ra ticket trong prompt. Không cần cấu hình Jira site; plugin dùng kết nối Atlassian mà máy đang có.
- **Chỉ nhắc, không can thiệp:** `fe install`, `fe doctor` và đầu phiên chỉ in một dòng nhắc khi cần, và không sửa cấu hình của consumer. Hai trường hợp nhắc là:
  - file của fe-delivery bị repo gitignore, nên không đến được đồng đội;
  - `.mcp.json` còn dùng endpoint Atlassian v1 đã bị deprecate.

## Gỡ cài đặt

`fe install`, do `fe-setup` gọi, ghi mọi thay đổi trong repo vào `.fe-delivery/install-manifest.json`. `fe uninstall` chỉ đảo ngược đúng những gì có trong manifest:

- **File chưa bị sửa sau khi cài:** khôi phục y nguyên từng byte.
- **File đã bị sửa:** chỉ gỡ entry hoặc khối do fe-delivery thêm, phần của team giữ nguyên.
- **Không bao giờ đụng tới:** `src/`, `specs/`, constitution của Spec Kit mà team đã viết, worktree, branch, lịch sử commit.
- **`--speckit`** (chỉ khi `fe-setup` đã cài Spec Kit): chạy lệnh gỡ của Spec Kit, rồi xoá đúng các file mà `specify init` đã tạo và chưa bị sửa. Danh sách file này được ghi vào manifest lúc cài.
- **Safety check:** cuối lệnh, mọi path đã đổi được đối chiếu với manifest. Có path ngoài manifest thì lệnh thoát mã 2.
- **Git hook của pilothify:** chỉ gỡ hook do `fe git-hooks install` cài trong clone này (theo bản ghi trong agent zone), hook do người khác cài thì giữ. Clone khác tự chạy `fe git-hooks uninstall`.

```text
/fe-delivery:fe-uninstall                          # xem trước rồi hướng dẫn từng bước
node "<plugin>/scripts/fe.mjs" uninstall --dry-run # chỉ đọc
node "<plugin>/scripts/fe.mjs" uninstall [--speckit] [--machine-state]
claude plugin uninstall fe-delivery@piloth-marketplace --scope project
```

Chạy bước apply bằng tiền tố `!` hoặc trong terminal, vì sandbox chặn ghi vào `.claude/`.

## Phát triển

```bash
npm run check          # kiểm cú pháp
npm test               # unit + test đầu-cuối cho hook (không cần mạng; pilothify là test double trong tests/fixtures/bin)
npm run test:contract  # contract với pilothify / Spec Kit đã cài; tool chưa cài (hoặc pilothify < 0.1.6 cho P9–P12) thì skip
claude plugin validate .
```

Phát hành: tăng `version` trong `.claude-plugin/plugin.json` và `package.json`, ghi `CHANGELOG.md`, rồi chạy `claude plugin tag --push` để tạo tag `fe-delivery--vX.Y.Z`.

Workflow `.github/workflows/speckit-update.yml` (U1) kiểm Spec Kit mới mỗi tuần và mở PR, tự chạy CI cho PR đó và đóng PR Spec Kit cũ mà nó thay thế. Workflow này không bao giờ tự merge. Workflow `upstream-canary.yml` chạy mỗi tuần với Claude Code mới nhất trên Node LTS và Node ổn định mới nhất (`claude plugin validate .` và toàn bộ test), mở issue khi có gì gãy và đóng issue khi chạy xanh lại.

Trước khi thêm hay sửa luật, đọc [CONTRIBUTING.md](CONTRIBUTING.md): mọi luật mới phải dựa vào dữ liệu dùng thật và tính cả chi phí cho developer.
