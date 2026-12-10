# Changelog

## v0.6.1 — 2026-12-10

Repo cài mới nhận Spec Kit 1.5.0. Repo đang dùng Spec Kit 1.4.3 được nhắc chạy `/fe-delivery:speckit-upgrade`; range vẫn nhận 1.4.3, nên không có thêm dòng "ngoài range". Hành vi của plugin không đổi; phần còn lại là bảo trì: hai bot hàng tuần và test.

- **Spec Kit 1.5.0** (PR #13, từ workflow `speckit-update`): `speckit.tested` 1.5.0, cài `specify-cli==1.5.0`, range `>=1.4.3 <1.6.0`; template profile ghi `versions.speckit` 1.5.0.
  - Bản này lên minor để báo trước việc bỏ PowerShell 5.1; bản 1.6 sẽ cần PowerShell 7. Repo chạy script bash không bị ảnh hưởng. `fe-setup` không truyền `--script`, nên repo được setup trên Windows sẽ dùng script PowerShell.
  - Phần tới repo, so với 1.4.9: `speckit-checklist` đòi phải có `spec.md` (#5785), việc G1 đã chặn sẵn. `setup-plan.sh` dừng khi không đọc được template, thay vì ghi ra `plan.md` rỗng (#5710). `json_escape` có đường nhanh (#5430); đo trên macOS, `resolve-template` nhanh hơn khoảng 20 ms mỗi lần. `markdown_sections.py` nhận dòng mở YAML có khoảng trắng thừa (#5779), chỉ dùng khi ghép preset. Các skill khác chỉ đổi số phiên bản.
  - Đã thử nâng một repo 1.4.3 lên 1.5.0 theo `/fe-delivery:speckit-upgrade` (không `--force`): script và template sau khi nâng giống hệt bản `specify init` 1.5.0.
  - Test: contract 10/10 với Spec Kit 1.5.0 và pilothify 0.1.7.
- **Spec Kit 1.4.9** (PR #5, từ workflow `speckit-update`): `speckit.tested` 1.4.9, cài `specify-cli==1.4.9`; template profile ghi `versions.speckit` 1.4.9.
  - Range giữ `>=1.4.3 <1.5.0` ở bản này. PR không đổi code của fe-delivery nên 1.4.3 vẫn chạy như trước, và repo pin 1.4.3 đã được nhắc chạy `/fe-delivery:speckit-upgrade`; nâng mức tối thiểu chỉ thêm dòng "ngoài range" cho cùng một việc.
  - Phần tới repo đang dùng: skill sinh ra chỉ đổi số phiên bản trong metadata. Thay đổi thật nằm ở bốn script trong `.specify/scripts/bash/`: `spec.md` và `plan.md` mới có ngày thật thay cho `[DATE]` (#5608); `common.sh` đọc `feature_directory` dạng UTF-8 trên Windows (#5594); `markdown_sections.py` bỏ qua comment HTML và BOM khi ghép preset (#5683, #5693).
  - `specify integration upgrade claude` không `--force` (cách `/fe-delivery:speckit-upgrade` làm) vẫn cập nhật bốn script này khi repo chưa sửa chúng, dù Spec Kit báo "13 shared infrastructure path(s) already exist and were not updated". Đã thử trên một repo 1.4.3: script sau khi nâng giống hệt bản `specify init` 1.4.9.
  - Test: contract 10/10 với Spec Kit 1.4.9 và pilothify 0.1.7; 126 test unit.
- **Hai bot hàng tuần chạy không cần người làm tay.** Run đỏ giờ chỉ có nghĩa là chính bot hỏng. Spec Kit mới làm gãy thì ra PR `BREAKING`; Claude Code hay Node mới làm gãy thì ra issue; còn run vẫn xanh. Mọi bước chạy với `pipefail`, để lỗi giữa pipeline không còn bị nuốt thành một run xanh giả.
  - `speckit-update` bỏ qua thay vì fail khi PR cho cùng phiên bản đang mở (trước đây lần chạy sau fail lúc push nhánh). Nó cũng bỏ qua khi PR đó đã bị đóng (chạy tay với `target_version` để thử lại), khi `specify-cli` chưa lên PyPI, và khi `target_version` cũ hơn bản đang test.
  - Cài candidate lỗi, treo quá 25 phút hay gãy contract đều ra PR `BREAKING` kèm log; lệnh cài được thử lại tối đa 3 lần. Khi PR của bot còn mở, PR `BREAKING` được thử lại mỗi tuần, còn PR đã cũ so với `main` được dựng lại trên `main` mới nhất rồi chạy lại contract và CI. Nhờ vậy một lần lỗi mạng không thành PR hỏng mãi, và PR không bị conflict khi `main` đi tiếp (pin pilothify nằm cùng dòng với pin Spec Kit trong template). PR có commit của người thì bot để yên.
  - Candidate chạy trong một job chỉ có quyền đọc, và job mở PR không chạy code của Spec Kit. Repo công khai và `main` không có branch protection, nên trước đây một bản Spec Kit độc hại có thể push lên `main`.
  - CI của PR do bot mở trước đây chờ người approve. Giờ bot chạy CI qua `workflow_dispatch` và xoá run đang chờ. PR không hiện check của run `workflow_dispatch`, nên kết quả hiện qua commit status `ci` (do `ci.yml` ghi) và `contract`.
  - Mỗi lần chạy, bot đóng các PR Spec Kit mà `main` đã phủ hay một PR mới hơn thay thế. PR đang pass không bị đóng vì một PR `BREAKING` mới hơn; PR từ fork hay có commit của người khác thì để người quyết.
  - Bot không tự nâng mức tối thiểu của range, kể cả khi có bản minor hay major mới; nó chỉ nới mức trần theo bản vừa test. Repo đang dùng Spec Kit cũ đã có thông báo pin nhắc nâng, nên nâng mức tối thiểu chỉ thêm dòng "ngoài range" cho cùng một việc. Người bảo trì nâng tay khi fe-delivery cần tính năng của bản mới hơn. Các quyết định này nằm ở `.github/scripts/speckit-bot.mjs` và có test unit.
  - `upstream-canary` chạy trên Node ổn định mới nhất thay cho `current`, vốn nay trỏ tới bản alpha của Node 27. Nếu npm vẫn bỏ qua postinstall của Claude Code, bước cài chạy `install.cjs` của gói.
  - Một job báo cáo cho cả matrix, nên hai bản Node cùng gãy ra một comment chứ không chạy đua tạo hai issue. Báo cáo vẫn còn khi bước cài Claude Code gãy. Canary hỏng ở checkout hay cài Node thì run đỏ mà không mở issue, vì đó không phải upstream gãy. Issue tự đóng khi canary trên `main` xanh lại; canary chạy trên nhánh khác chỉ ghi vào job summary.
  - Action lên bản chạy Node 24 (`checkout@v7`, `setup-node@v7`, `setup-uv@v10.4.2`, `upload-artifact@v7`, `download-artifact@v8`), hết cảnh báo GitHub bỏ Node 20.
- **Canary cài được Claude Code trên Node mới** (issue #6). Node "current" giờ là 27.0.0-alpha, và npm đi kèm bỏ qua install script nếu không được cho phép, nên postinstall của `@anthropic-ai/claude-code` không tải binary `claude` và canary báo `plugin validate` fail. fe-delivery không gãy: toàn bộ test vẫn pass trên Node 27 alpha.
  - Bước cài nay cho phép script đó (`--allow-scripts=@anthropic-ai/claude-code`; npm cũ bỏ qua cờ này) và chạy với `pipefail`. Trước đó `claude --version | tee` vẫn báo bước cài thành công khi `claude` không chạy được, nên issue đổ lỗi cho bước sau và mất dòng phiên bản.
  - Giới hạn: repo chưa có secret `ANTHROPIC_API_KEY`, nên bước chạy một phiên Claude Code thật để kiểm hook vẫn bị bỏ qua.
- **Test không còn để lại thư mục tạm.** Mỗi lần `npm test` để lại khoảng 100 thư mục trong `$TMPDIR`; trên máy người bảo trì đã tích lại 11.726 thư mục. Giờ test unit và contract tạo thư mục tạm qua `tempDir()` trong `tests/helpers.mjs`, và các thư mục này bị xoá khi tiến trình của file test kết thúc. Giới hạn: thư mục tạm vẫn còn lại khi test để một thư mục ở trạng thái chỉ đọc hay không đọc được (hiện không test nào làm vậy), khi lần chạy bị ngắt (Ctrl-C, file bị `--test-timeout` dừng, `abort`), hay khi một file test không thoát được vì còn timer hay socket đang chạy. Một test có tiến trình refresh nền giờ chờ tiến trình đó xong, để nó không tạo lại thư mục sau khi đã dọn.

## v0.6.0 — 2026-12-03

Một chủ đề: đo được giá trị và bớt ma sát còn lại. Bản này nhỏ hơn 0.5.0 có chủ ý.

- **Kiểm UI tự động (`checks.ui_smoke`).** Thiếu kết quả L2 là lý do lớn nhất còn giữ Stop: khoảng 3/4 số lần trong dữ liệu dùng thật. Khi profile đặt `checks.ui_smoke` (Playwright, Storybook test runner, Cypress `run`) và run đổi giao diện mà L2 còn thiếu, `fe run end` chạy lệnh này; kết quả pass là bằng chứng L2 đo được, không cần `fe-verifier` làm tay.
  - Một kết quả fail của `fe-verifier` luôn chặn. Một lần `ui_smoke` fail chỉ được vượt qua bằng một pass của `fe-verifier`, không bằng `not_verified`. Report ghi rõ khi L2 lấy từ `fe-verifier` sau một lần `ui_smoke` fail.
  - Mỗi check chạy trong một nhóm tiến trình riêng và bị dừng cả nhóm (kể cả server và trình duyệt nó mở), rồi tính là fail, sau `checks_timeout_seconds` (mặc định 540 giây). Một lệnh `fe verify` hay `fe run end` chạy check trong tối đa 560 giây, để vừa một lệnh Bash 10 phút; check không còn đủ thời gian thì để lại cho lần gọi sau.
  - Khi đã đặt `ui_smoke`, `not_verified` của `fe-verifier` không đủ cho L2, nên không còn bỏ qua được `ui_smoke`.
  - `fe profile suggest` gợi ý lệnh theo nội dung script, bỏ qua script mở công cụ tương tác (`vitest --ui`, `cypress open`).
  - `fe stats` tách kết quả L2 của `fe-verifier` và của `ui_smoke`.
- **Thời gian theo giai đoạn.** `fe stats` chia thời gian mỗi run thành intake, lập plan (tới lần sửa mã nguồn đầu tiên), code, check, và thời gian chờ người trả lời gate. Hook ghi lúc hỏi gate và lúc sửa mã nguồn lần đầu, `fe intake save` ghi lúc lưu intake lần đầu; nhiều gate hỏi cùng lúc chỉ tính một lần chờ. Run cũ chỉ có thời gian check.
- **Đo được G11.** `fe stats` đếm lời nhắc comment trong và ngoài run, và số comment ngữ cảnh còn lại trong diff lúc kết thúc.
- **Ghi phiên bản plugin vào mỗi run.** 0.5.0 chưa từng được phát hành, nên cả 67 run trong dữ liệu thật đều chạy bản 0.4.3 trở về trước. Không có phiên bản trong bản ghi run thì không biết bản sửa ma sát của 0.5.0 và 0.6.0 có tác dụng thật hay không.
  - Khi `fe run start` thành công, hook ghi `plugin_version` vào state của run; summary của team và report (mục Sources) mang theo phiên bản này.
  - `fe stats` tách số lần bị chặn và số lần Stop bị giữ mỗi run theo phiên bản, mới nhất trước. Run cũ không có phiên bản được gộp vào nhóm "unrecorded (before 0.6.0)". Trên dữ liệu thật hiện có: 67 run, 13,3 lần bị chặn và 2,2 lần Stop bị giữ mỗi run. Đó là mốc để so với 0.6.0.
  - Giới hạn: run chạy thẳng từ repo plugin (`--plugin-dir`) ghi số phiên bản đang có trong `plugin.json`, nên run thử của người bảo trì trước khi tăng phiên bản bị gộp chung với run thật của bản đó. Lời nhắc ngoài run không mang phiên bản.
- **Bỏ số dòng khỏi bản markdown của `fe stats`.** Số dòng không đo được giá trị, và gửi cho lead thì dễ thành thước đo người theo lượng code AI viết. `--json` vẫn có `loc_changed`.
- **Tín hiệu làm lại.** `fe stats` đếm run sửa bug (đã kết thúc, có đổi mã nguồn) đụng lại file mã nguồn mà một run vừa giao trong cùng repo đã đổi trong 14 ngày trước. Đây là tín hiệu để xem, không phải bằng chứng có lỗi.
  - Bản đầu tính cả tài liệu và changelog, ra 26/26 run sửa bug trên dữ liệu thật, vô nghĩa. Giờ chỉ tính file mã nguồn (bỏ test, tài liệu, JSON, file cấu hình, script) và chỉ so trong cùng repo: ra 14/26.
  - Phần lớn các ca trùng là vòng sửa trên cùng ticket trong vài giờ sau khi giao. Đó là làm lại thật, nhưng chưa có mốc so sánh nên con số chưa nói gì về chất lượng của fe-delivery.
- **Lưới an toàn cấu trúc cho subagent chỉ-đọc.** Trong run, hook chụp trạng thái cây làm việc ngay trước mỗi lệnh Bash của `fe-intake` hay `fe-reviewer`, rồi so sau lệnh. Nếu có file đổi trong lúc lệnh chạy, agent được báo ngay và report liệt kê lại; thay đổi có trước lệnh không bị tính. Cách này bắt được cả lệnh ghi mà phân tích câu lệnh không thấy (`node scripts/gen.mjs`, `pnpm build` ghi file được track). Report ghi "trong lúc agent chạy lệnh", vì thay đổi có thể do người dùng sửa cùng lúc.
- **Dễ bảo trì hơn.** `comments.mjs` (1.053 dòng) được tách thành `comment-scan.mjs` (tìm comment), `comment-detect.mjs` (bộ dò) và `comments.mjs` (comment mới của một edit hay một run, 375 dòng).
- **`docs/PILOT.md`.** Đợt thử 1–2 tuần với một đồng đội: chuẩn bị, bốn chỉ số xem mỗi tuần kèm mục tiêu, và cách mời người bảo trì thứ hai.
- **Chưa giải được bằng code:** chứng minh giá trị so với làm không có fe-delivery, hiệu quả thật của G11, và có thêm người dùng và người bảo trì. Bản này thêm công cụ đo và tài liệu dùng thử; phần còn lại cần thời gian dùng thật và cần người.
- **Kiểm độc lập (vòng 12)** xác nhận các tính năng đo không làm hỏng dữ liệu cũ, và bộ dò comment cho kết quả giống hệt 0.5.0 trên 15.700 comment thật sau khi tách module. Vòng này tìm ra, và đã sửa kèm test:
  - `ui_smoke` không bao giờ thoát làm treo `fe run end`;
  - `fe profile suggest` gợi ý sai lệnh ở 2/3 repo thật;
  - quy tắc L2 để `not_verified` hay một lần `ui_smoke` pass vượt qua một lần fail;
  - tín hiệu làm lại so khác repo;
  - thời gian chờ bị cộng trùng, và thời gian intake lấy từ thời điểm sửa file;
  - lưới an toàn quy cho agent cả thay đổi có trước lệnh;
  - Stop vẫn nhắc `fe-verifier` khi đã có `ui_smoke`.
- **Kiểm độc lập (vòng 13)** xác nhận 6 lỗi vòng 12 đã sửa; chạy lại 47.149 lệnh thật không đổi kết quả, không lệnh nào của subagent bị chặn mới. Vòng này tìm ra, và đã sửa kèm test:
  - tổng thời gian các check có thể vượt giới hạn 10 phút của một lệnh Bash;
  - hết giờ chỉ dừng shell, tiến trình con vẫn chạy;
  - `not_verified` ghi trước `fe run end` làm `ui_smoke` không bao giờ chạy;
  - lưới an toàn bảo subagent chỉ-đọc tự hoàn tác, việc nó không làm được;
  - hai con số fail trong `fe stats` lệch nhau;
  - thông báo bảo "sửa UI" khi check bị dừng vì chạy quá lâu.
- **Test:** 126 test unit.

## v0.5.0 — 2026-12-03

Agent comment quá vô tội vạ: nhắc lại code, kể việc vừa làm, ghi ticket và lý do. Comment ghi ngữ cảnh về sau thành tư liệu để agent biện minh cho cách làm sai. Bản này hướng agent viết comment **smart**: ít, comment nào cũng đáng đọc, nói về code như hiện tại. Mặc định hook không chặn comment; nó nhắc ngay lúc agent viết, kèm cách sửa.

Bản này cũng sửa những nhược điểm lộ ra khi đọc dữ liệu dùng thật: 66 run trên 4 repo, từ 16/11 đến 2/12. Nhìn lại thì các bản trước, và phần lớn quá trình làm bản này, đã sai cùng một chỗ: kiểm bằng kịch bản giả lập, thêm luật và vá heuristic, trong khi dữ liệu thật cho thấy guard đang chặn nhầm rất nhiều việc vô hại.

- **Subagent chỉ-đọc không còn bị chặn khi chỉ đọc.**
  - Trước đây `fe-intake`/`fe-reviewer` chỉ được chạy một danh sách lệnh đọc hẹp, nên bị chặn 755 lần trong 66 run (khoảng 11 lần mỗi run), với cả `git grep`, `git -C … log`, `ls … 2>/dev/null`, `cd … &&`, `sed -n`, `node fe.mjs report`.
  - Giờ hook chỉ chặn lệnh **ghi**. Lệnh được tách thành từ theo đúng cách shell xử lý dấu nháy, rồi đối chiếu với redirect, chương trình ghi file, sửa tại chỗ, lệnh git đổi cây làm việc, index hay lịch sử, cài package, tuỳ chọn ghi ra file, và giải nén. File nháp trong `/tmp` được phép.
  - Chạy lại các lần chặn thật trong transcript cũ (943 lần, 919 lệnh khác nhau) qua luật mới: còn 0. Chạy lại mọi lệnh Bash từng được cho qua: chỉ vài dạng `git branch --contains`/`--list` của `fe-intake` bị chặn mới, và đã sửa.
- **G8 trong run cũng chỉ chặn lệnh ghi.** Trước đây Bash trong run chỉ được đọc `.fe-delivery` bằng vài lệnh quen thuộc, nên bị chặn 94 lần. Chạy lại 141 lần chặn G8 bằng Bash trong transcript cũ: không lần nào là ghi thật, và luật mới cho qua cả 141. Trong lẫn ngoài run, G8 và luật subagent chỉ-đọc giờ dùng chung một bộ nhận diện lệnh ghi (`scripts/lib/bash-writes.mjs`).
- **Sửa lỗi: `fe-intake` không đọc được Figma.** Gọi `create_session` của Figma MCP, bước bắt buộc trước khi đọc design, bị coi là "ghi" vì tên mở đầu bằng `create`, và bị chặn 39 lần. Giờ hook có danh sách công cụ chỉ đọc dù tên là động từ, và thao tác trên trình duyệt kiểm thử cục bộ (chrome-devtools, playwright; ví dụ `upload_file` khi kiểm UI) không còn bị coi là ghi ra ngoài. Ngược lại, công cụ MCP giờ được xét theo mọi từ trong tên (`jira_add_comment`, `slack_send_message`, `trash_file` là ghi), và trình duyệt đã đăng nhập của người dùng (Claude in Chrome, trình duyệt có sẵn) bị coi là ghi trừ khi chỉ xem.
- **`fe run end` tự làm việc vặt.** Stop từng bị giữ 143 lần (khoảng 2,2 lần mỗi run). 142 lần trong đó có "report chưa mới", nhưng 107 lần còn thiếu kết quả kiểm UI (L2), là điều kiện được giữ có chủ ý. Chỉ 33 lần là chỉ vì report hay check chưa chạy lại, nên số lần Stop bị giữ dự kiến giảm khoảng một phần tư (từ khoảng 2,2 xuống khoảng 1,7 mỗi run), không phải phần lớn.
  - `fe run end` giờ tự chạy các check chưa có kết quả pass sau lần sửa cuối, rồi hook tự viết report khi run xin kết thúc. Report không còn là điều kiện agent phải tự làm.
  - Khi còn thiếu điều kiện khác check (gate, classification, kết quả L2), `fe run end` không chạy check, vì run chưa thể kết thúc.
  - Khi check tự sửa file trong cây làm việc, nên kết quả của nó luôn cũ hơn "lần sửa cuối", `fe run end` cảnh báo kèm tên file.
  - Run kết thúc thì hook báo đường dẫn report, và `fe report` vẫn in được report của run vừa xong (`--run <id>` cho run khác).
  - Run đủ điều kiện mà chưa `fe run end` thì Stop nhắc một lần cho mỗi lượt sửa.
  - Kiểm UI (L2) vẫn là bước của `fe-verifier`. `fe verify` và `fe run end` cần `timeout: 600000` vì chạy cả bộ check (skill đã dặn).
- **`fe stats`.** Tổng hợp từ bản ghi run trên máy, hoặc của cả team:
  - những gì đã giao;
  - những gì check bắt được trước review: trên dữ liệu thật có 69 kết quả fail (19 check, 42 kiểm UI, 8 so Figma) được ghi lại trong các run sau đó đã kết thúc, tức là đã được sửa cho pass, gồm 28 cặp run × check khác nhau;
  - chi phí của guard: số lần bị chặn theo luật trên mỗi run, và cả ngoài run (giờ được ghi lại), số lần Stop bị giữ.

  Có lọc theo khoảng ngày, xuất markdown để gửi lead, hoặc `--json`.
- **Chế độ team.** `team.share_summaries: true` khiến mỗi run kết thúc ghi một summary không chứa mã nguồn vào `.fe-delivery/summaries/`, để commit; `fe stats --team` đọc chúng.
- **`fe profile suggest`.** Soạn profile từ chính repo: trình quản lý package, các check có thật trong `package.json`, cổng dev, Jira key trong lịch sử git (bỏ qua mã spec như `FR-…`), và glob vùng rủi ro khớp với file có thật. `fe-setup` dùng bản này làm nháp. Trên store-web, các check gợi ý khớp đúng profile thật.
- **Bỏ lớp G11 cho Bash ngoài run.** Lớp này chụp file trước và sau mỗi lệnh Bash ở mức `block`. Không repo nào dùng `block`, lớp này phức tạp nhất, và vòng kiểm 7–9 tìm ra lỗi ở đây nhiều nhất. Mức `block` vẫn chặn comment ngữ cảnh lúc Edit/Write và vẫn giữ run lại khi diff còn comment ngữ cảnh.
- **Bỏ phần đoán script.** Phần đọc `node -e`/`python -c` và script heredoc thêm ở các vòng kiểm trước đã bị bỏ. Đó là cuộc đuổi bắt không có hồi kết. Giới hạn này được ghi rõ; profile đã commit là chốt chặn. `fe profile suggest --write` từ chối ghi vào `.fe-delivery/`, và `--write` của CLI `fe` được tính là ghi.
- **Canary hàng tuần** (`upstream-canary.yml`) với Claude Code và Node mới nhất: chạy `claude plugin validate .` và toàn bộ test, và khi repo có secret `ANTHROPIC_API_KEY` thì chạy một phiên Claude Code thật để kiểm hook vẫn nhận đúng dữ liệu và lời nhắc vẫn tới model. Mở (hay bình luận vào) một issue khi gãy. Spec Kit mới nhất vẫn do `speckit-update.yml` kiểm.
- **Tài liệu:**
  - `docs/QUICKSTART.md`: 10 phút cho người mới;
  - `README.en.md`: tổng quan tiếng Anh;
  - `CONTRIBUTING.md`: luật mới phải dựa vào dữ liệu dùng thật và tính chi phí cho developer; ưu tiên giải pháp cấu trúc; dừng vá heuristic khi lợi ích giảm; cần người bảo trì thứ hai.

- **Luật mới G11 (PreToolUse).** Khi Edit, Write hay MultiEdit thêm comment bị nhắc, edit vẫn đi qua và agent nhận lời nhắc nêu comment nào, cụm nào bị bắt, và cách sửa cho từng loại. Áp dụng ở mọi repo có profile, cả trong lẫn ngoài run.
  - Comment bị nhắc, Anh và Việt:
    - nhắc lại hoặc kể lại code: comment một dòng sát dòng code, mà mọi từ (tối đa 5) đã có trong dòng code đó (`// Page size` trên `pageSize: number;`), hoặc là câu lệnh ngắn mà mọi từ ngoài động từ đã có trong code (`// Show error toast` trên `toast.error(e)`; không tính trên khai báo, hay khi có "only", "when", "before", "so", "chỉ", "khi", "để"…). Sửa: xoá;
    - tham chiếu ticket/spec/Figma/review (`PROJ-12`, `FR-003`, `FR-019a`, `AC04`, `T012`, node Figma, `PR #42`, "See #123", "Design: …", `spec 008`, `§2.1`, `research R3`, `contract §6`, `(D26)`, `decision D26`, `Decision 26`, `ADR 0007`, `CHK012`, `EC-2`, `Story 2`, `Review #4`, `Issue 123`, `prd L529`, `uic L181`, "the PRD"; mã lỗi `ERR-401`, `RUNTIME-001`, `CVE-…` và `prd` viết thường chỉ môi trường production không tính). Sửa: bỏ tham chiếu, ghi chính quy tắc nếu người đọc cần;
    - ai yêu cầu ("per the design", "per review", "following the spec", "to match the mock", "because the design …", "requested by product", "confirmed with BE", "agreed with BE", "PM confirmed", "theo yêu cầu của PM", "cho đúng thiết kế", "chốt với PM"; không tính "design system", "theo design system", và "the spec"/"as specified"/"Requirements:" trong câu nói về chuẩn web hay nền tảng như "According to the spec, fetch rejects…", "Requirements: Node 18+"). Sửa: nói code làm gì;
    - lịch sử thay đổi ("Fixed …", "Added the …", "Now uses …", "previously", "đã thêm", "chỉnh lại"). Sửa: tả code như hiện tại;
    - lý do của một quyết định ("on purpose", "by design", "just in case", "for now", "for backward compatibility", "workaround", "temp fix", "Kept for", "Why we …" ở đầu câu, "do not remove", "cố ý", "lý do là", "Lý do chuyển:", "tạm thời", "tạm ẩn"; "lý do" dùng như danh từ, như "ô nhập lý do", và "which is why …" giải thích kỹ thuật không tính). Sửa: bỏ, hoặc ghi sự thật lâu dài mà code dựa vào;
    - `TODO`/`FIXME`/`NOTE:`, "not handled yet", "will be replaced", "sau này sẽ", "chờ BE". Sửa: làm luôn hoặc báo người dùng;
    - giọng "we" kể quyết định ("we decided", "we need", "let's", "chúng ta").
  - Lý do kỹ thuật ("because the API returns cents", "so that", "to avoid", "ensures", "instead of throwing", "vì", "để tránh", "thay vì") không bị nhắc: đó là sự thật về code, không phải ngữ cảnh.
  - Các dòng `//` (hoặc `#`) liền nhau là một comment, nên comment chia nhiều dòng vẫn bị xét như một câu.
  - Comment mới là bản sửa của comment cũ (sửa bên trong, dính hai comment cũ lại, tách một comment cũ) thì hook so từng từ và xét những câu có từ mới. Đổi "3 items" thành "4 items" trong câu cũ có `Per Figma …` và `PROJ-12` thì bị nhắc, còn thêm dòng `@param` cạnh trích dẫn cũ thì không. Câu cũ xuống dòng sang dòng mở đầu bằng từ viết tắt (`API`, `NFC`) vẫn là một câu. Comment chỉ được ghép với comment cũ khi là mảnh cắt ra (từ 12 ký tự, hoặc trọn các dòng đầu/cuối của đoạn cũ), nối các comment cũ, hoặc giống ít nhất nửa số từ (không tính từ đệm), nên đổi `TODO` này lấy `TODO` khác vẫn bị nhắc. Lời nhắc trích nguyên các câu có chữ mới và dòng bắt đầu chữ mới.
  - Lời nhắc liệt kê đủ 20 comment đầu, phần còn lại theo vị trí `file:dòng`.
  - Hook dựng nội dung file sau edit rồi so toàn bộ comment trước và sau, nên sửa chữ bên trong comment có sẵn cũng bị thấy. `old_string` rỗng được coi là tạo file; `old_string` không khớp nguyên văn thì xét phần text của chính edit, có thử khớp sau khi chuẩn hoá dấu nháy như Claude Code.
  - Không bị xét:
    - directive trần, khớp nguyên dòng (`eslint-disable-next-line <rule>`, `@ts-expect-error`, `prettier-ignore`, magic comment webpack/vite, `@type {…}`, `#region`). Có chữ đi sau thì phần chữ được xét;
    - comment file đã có trước edit hoặc ở commit gốc, tính theo số bản: chép thêm một bản `// (new)` mà file đã có vẫn bị nhắc;
    - lúc Edit, comment mà file khác đã có ở commit gốc (nguyên văn, từ 12 ký tự), coi như đi theo code chuyển chỗ;
    - file khớp `comments.ignore`;
    - file không phải code;
    - artifact của Spec Kit.
  - Scanner hiểu chuỗi, template literal kể cả `${…}`, regex literal, URL (`https://`, `href=//…`, `url(//…)`), dấu nháy đơn trong chữ, JSX `{/* */}`, `<!-- -->`, và CSS trong styled-components/emotion.

    File hỗ trợ:
    - `.ts/.tsx/.js/.jsx/.mjs/.cjs`;
    - `.vue/.svelte/.astro/.html`;
    - `.css/.scss/.sass/.less/.styl/.pcss`;
    - `.mdx`;
    - `#` comment trong `.yml/.yaml/.sh/.graphql/.toml`, có tính heredoc và `"""`;
    - `tsconfig*.json`, `.jsonc`.
- **Mức** (`comments.enforce` trong profile):
  - `warn` là mặc định, kể cả với profile cũ không có khoá này: chỉ nhắc, và report liệt kê;
  - `block` cho team muốn chặn cứng: chặn edit có comment ngữ cảnh, chặn kết thúc run khi diff còn comment ngữ cảnh (T1 và `fe run end` báo `[G11] delete or rewrite the N comment(s) this run added that record context`), Comment nhắc lại code vẫn chỉ được nhắc. Comment viết qua Bash ngoài run không được xét;
  - `off`.
- **Trong run.** Mỗi lần tính diff, hook so comment của từng file đã đổi với bản ở commit gốc (một lệnh `git cat-file --batch`), kể cả comment viết qua Bash.
  - Rename được tách thành xoá + thêm.
  - File đã bẩn lúc bắt đầu run được so với trạng thái lúc đó.
  - Comment chuyển giữa các file thì triệt tiêu nhau; comment chép từ file khác mà file kia vẫn giữ thì tính là mới; comment chỉ dính lại hay tách ra thì không đếm.
  - Path có dấu cách hay tiếng Việt cũng được kiểm.
- **Không tự nới được.**
  - G8 có thêm luật ngoài run:
    - Edit/Write không được làm profile hỏng (JSON sai, sai schema) hay nới `comments`;
    - Bash không được ghi profile hay install manifest (redirect, kể cả `cat <<EOF > …`; `tee`, `cp`/`mv`/`rm`/`ln`, `sed -i`, `git checkout|restore … -- profile`, `--output=`, `sort -o`, `curl -o`, `tar -x`, `bash -c`), kể cả khi đường dẫn có dấu nháy hay `$(pwd)` chen giữa. `git restore --staged` và `git reset -- profile` vẫn được. Edit/Write qua symlink trỏ tới profile hay thư mục `.fe-delivery` được xét như sửa profile. Đọc và `git add`/`git commit`/`git push` vẫn thoải mái. Trước đây ngoài run Bash sửa được profile;
    - agent không tự chạy `fe uninstall` được, trừ `--dry-run`.
  - G8 so với profile trên đĩa, nên thay đổi chưa commit của người dùng không làm agent bị chặn khi sửa khoá khác. Edit có `old_string` không khớp profile, kể cả sau khi chuẩn hoá dấu nháy và CRLF, bị chặn.
  - Khi profile đã track, cấu hình `comments` có hiệu lực khi đã commit; trước đó hook áp mức chặt hơn giữa profile trên đĩa và profile ở `HEAD`. Profile ở `HEAD` được cache theo commit, đọc HEAD từ thư mục git mà không gọi `git`; ghi cache không được (sandbox) thì bỏ qua.
  - Repo đã cài mà profile bị xoá hoặc hỏng: G11 chạy ở mức chặt hơn giữa mặc định và profile ở `HEAD`, hook zone vẫn đóng, G8 chặn tạo lại profile lỏng hơn profile ở `HEAD` (hay mặc định) và chặn Bash ghi profile hay đụng hook zone, và đầu phiên báo profile bị thiếu.
  - **Sửa lỗi G8 có từ trước:** `cat <<EOF > .fe-delivery/profile.json` lọt qua G8 trong run, vì phần dòng sau heredoc bị bỏ khi tách heredoc.
  - Edit/Write vào hook zone bị chặn (G5), kể cả qua symlink; trước đây chỉ Bash bị chặn.
- **PostToolUse của Bash** gộp mọi phản hồi: một lệnh vừa để lại comment ngữ cảnh (mức `block`) vừa đổi nhánh thì vẫn làm mới graph ở nền.
- **Sửa lỗi P1:** câu trả lời dạng text chỉ được đọc ngay sau đúng câu hỏi. Một câu hỏi gate có chứa `"="Approve"` không còn biến "Reject" thành "Approve".
- **Report** có mục `## Comments added`: comment ngữ cảnh lên trước, rồi comment nhắc lại code, kèm cụm bị bắt, rồi tới các comment mới khác. `fe run status --json` có trường `comments` (`added`, `context_count`, `context`, `repeats_count`, `repeats`).
- **Profile:**
  - `comments.enforce` nhận `off`, `warn` hoặc `block`, mặc định `warn`.
  - `comments.ignore` là glob cho code sinh tự động. Template ghi `*.gen.ts`, `**/generated/**`, `**/__generated__/**`.
  - `fe-setup` hỏi cả hai.
- **Hướng dẫn cho agent.** Skill `fe-deliver` có mục "Comments" với bảng ví dụ "thay vì … thì viết …". Đầu phiên và khối `CLAUDE.md` nhắc cùng nội dung.
- **Comment cũ không phải yêu cầu.** Conductor, `fe-intake` và `fe-reviewer` được dặn đánh giá code theo spec, ticket và người dùng, không theo comment. `fe-reviewer` báo comment mới mà người đọc không cần (ngữ cảnh, nhắc lại code, sai so với code), gồm cả loại hook không bắt được, và không báo comment nói bất biến, đơn vị hay sự thật lâu dài.
- **Đầu phiên** nhắc luật comment cho mọi repo đã cài. Repo cài từ bản cũ không được cập nhật khối `CLAUDE.md`, nên dòng nhắc này thay cho khối đó. Khối `CLAUDE.md` cho repo cài mới có thêm hai dòng.
- **Quá trình thiết kế.**
  - Bản đầu chặn theo cụm từ. Kiểm độc lập vòng 1 cho thấy comment kể lể lọt, đổi một chữ là qua, và scanner có nhiều chỗ mù.
  - Bản thứ hai bắt người dùng duyệt từng comment. Vòng 2 và 3 kiểm cơ chế này, và tìm ra nhiều lỗ trong scanner, lớp Bash, G5, G6, G8 và profile.
  - Người dùng chốt hạn chế cách viết thay vì duyệt, rồi chốt tiếp: không chặn cực đoan, hướng agent viết comment smart. Cơ chế duyệt được gỡ, mức mặc định thành `warn`, nhóm "lý do" thu hẹp về lý do của quyết định, thêm bộ dò "nhắc lại code" và lời nhắc cách sửa theo từng loại. Mọi bản vá cho scanner, lớp Bash, G5, G8 và profile được giữ, kèm test.
  - Vòng 4 bị dừng giữa chừng khi đổi thiết kế.
  - Vòng 5 kiểm bản "smart". Kết quả: chính sách đúng ý, nhưng bộ dò lọt comment chia nhiều dòng và comment kể việc, bắt nhầm "instead of", "we" và động từ đầu câu dùng làm tính từ; lời nhắc giấu comment thứ 6 trở đi; G8 chặn nhầm khi người dùng có thay đổi chưa commit, và bỏ qua dấu nháy cong; mức `block` đã commit không giữ khi profile mất; lệnh Bash bị G11 chặn thì không làm mới graph. Tất cả đã sửa, kèm test.
  - Vòng 6 xác nhận 10 lỗi của vòng 5 đã sửa (lỗi profile bị mất sửa một phần), và tìm ra lỗi mới do chính bản sửa: gộp đoạn đổ comment cũ cho agent khi agent xoá dòng code giữa hai comment; `fe` crash khi không ghi được cache trong sandbox; lệnh git có redirect ghi được vào profile; bộ dò kể việc bảo xoá comment có ích; còn bắt nhầm vài mô tả hành vi; CRLF; lời nhắc trích phần chữ cũ; cụm mới lẩn được nếu comment cũ có sẵn chữ đó; thiếu luật cho tham chiếu Spec Kit. Tất cả đã sửa, kèm test, trừ lớp Bash khi thiếu profile (ghi vào giới hạn).
  - Vòng 7 xác nhận các lỗi vòng 6, và tìm ra: ở mức `block`, đổi nhánh sang commit có sẵn đổ comment của đồng đội cho agent; agent "lách" qua comment cũ (đổi số liệu trong câu có trích dẫn, đổi `TODO` này lấy `TODO` khác, cắt `TODO` trần từ comment dài); chép comment ngữ cảnh có sẵn không bị nhắc; G8 ngoài run chặn nhầm lệnh đọc (`2>&1`, `||`, `ls`, `test -f`, `node -e`, `git -c`, `git push`) nhưng lọt `--output=`, `sort -o` và đường dẫn có dấu nháy chen giữa; comment quá dài bị đổ chữ cũ cho agent; report chỉ trích mảnh vụn; thiếu profile thì agent tạo lại được profile lỏng hơn; vài tham chiếu còn lọt và vài câu kỹ thuật bị bắt nhầm. Tất cả đã sửa, kèm test.
  - Vòng 8 xác nhận 7 lỗi vòng 7 đã sửa, lỗi chép comment từ file khác sửa một phần (lúc Edit vẫn chưa nhắc). Vòng này tìm ra:
    - câu có trích dẫn xuống dòng sang dòng mở đầu bằng từ viết tắt (`API`, `NFC`) bị tách đôi, nên đổi số liệu ở dòng sau không bị nhắc;
    - `git commit --amend` trong Bash giấu comment;
    - vài lỗ G8 cần cố ý: `-o` dính liền đường dẫn, `$(pwd)`, `curl -o`, `tar`, script heredoc (phần đọc script sau đó bị bỏ, xem trên), symlink;
    - chặn nhầm `git restore --staged`;
    - chèn code vào giữa đoạn cũ có dòng ngắn bị nhắc;
    - vài cụm còn lọt và vài câu kỹ thuật bị bắt nhầm.

    Tất cả đã sửa, kèm test. Những việc mức `block` còn chặn nhầm (đổi tên định danh trong câu có trích dẫn, chuyển hàm kèm comment ngữ cảnh ngắn) được ghi vào giới hạn.
  - Vòng 9 (kiểm nhanh) xác nhận các bản sửa vòng 8 đứng vững. Vòng này tìm ra:
    - ở mức `block`, chuyển sang commit có sẵn rồi commit trong cùng lệnh giấu comment của agent, và thêm `git merge` không làm gì vào lệnh thì lệnh được bỏ qua (cả lớp Bash này sau đó bị bỏ, xem trên);
    - dòng mới mở đầu bằng từ viết tắt ngay dưới một dòng trích dẫn không có dấu chấm bị ghép vào câu trích dẫn;
    - G8 lọt `curl -so`, `wget -qO`, `ln -s "$(pwd)/.fe-delivery"`, và chặn nhầm `git restore -S`, `git reset -- profile`, script đọc profile rồi ghi ra file khác;
    - vài cụm bộ dò còn lọt hay bắt nhầm.

    Tất cả đã sửa, kèm test.
  - Một phiên Claude Code thật (bản sao store-web, plugin nạp bằng `--plugin-dir`) xác nhận lời nhắc G11 tới được model: model trích nguyên văn lời nhắc khi báo lại.
  - Vòng 10 kiểm phần sửa theo dữ liệu dùng thật, có chạy lại mọi lệnh từng bị chặn và mọi lệnh từng được cho qua trong transcript cũ. Phần lõi đúng. Vòng này tìm ra:
    - `fe run end` có thể vượt timeout 2 phút của Bash;
    - `fe report` hỏng sau khi run kết thúc;
    - `fe profile suggest --write` ghi được vào profile;
    - Stop không còn nhắc kết thúc run;
    - vài dạng `git branch`/`git tag` chỉ liệt kê bị coi là ghi;
    - `fe run end` không chạy lại check vừa fail, và chạy check cả khi run chắc chắn chưa kết thúc được;
    - `fe stats` không đếm lần bị chặn ngoài run;
    - phân loại MCP chỉ xét động từ đầu tên;
    - vài con số trong CHANGELOG sai hoặc nói quá.

    Tất cả đã sửa, kèm test.
  - Vòng 11 xác nhận cả 10 lỗi vòng 10 đã sửa, và chạy lại 47.149 lệnh Bash và MCP thật qua toàn bộ hook PreToolUse: không lệnh nào của subagent bị chặn mới, 1.468 lần chặn cũ giờ cho qua và đều là lệnh đọc. Vòng này tìm ra, và đã sửa kèm test:
    - `pnpm format:check` (và `lint:format`, `check-format`) bị coi là ghi;
    - `fe run end` không chạy lại một check đã pass rồi fail mà không có sửa đổi ở giữa;
    - `mcp__github__pull_request_read` và `weave_get_tool_run_output` bị coi là ghi; giờ từ đầu tiên có nghĩa trong tên công cụ quyết định;
    - G8 chặn ghi vào `.fe-delivery/` của một clone khác dưới `/tmp`;
    - `tmp=$(mktemp) && git diff > "$tmp"` và `cd "$TMPDIR"` bị coi là ghi vào repo.
  - **Sửa ma sát có từ 0.4.3** (vòng 11 tìm ra trong transcript):
    - G5 chặn cả `claude --version`, `claude mcp list` và heredoc có chữ "Claude Code" như thân PR hay commit, hay JSON cho `fe intake save`. Giờ G5 chỉ chặn mở phiên lồng nhau và lệnh đổi plugin, MCP hay config; heredoc là dữ liệu không bị đọc như lệnh.
    - Gỡ hay tắt fe-delivery bằng `claude plugin` vẫn bị chặn, vì đó là tắt guard.
- **Đo trên comment có sẵn** (chỉ đọc; đơn vị là comment sau khi gộp đoạn):
  - portal: 542/4.898 comment bị coi là ngữ cảnh (phần lớn node Figma, `FR-…`/`AC…`, `§…`, ticket `NB-…`, "on purpose", "trước đây"), 2 nhắc lại code;
  - store-web: 456/1.186 ngữ cảnh (phần lớn `spec 00N`, `FR-…`, `contract §…`, `Review #N`), 0 nhắc lại code;
  - backoffice: 1.733/9.198 ngữ cảnh (phần lớn `§…`, `(D…)`, `(new)`, `prd L…`/`uic L…`), 68 nhắc lại code, chủ yếu nhãn trên hằng số, trường và JSX (`// Column widths` trên `COLUMN_WIDTH: 150`).

  Trên mẫu ngẫu nhiên, comment bị nhắc là ngữ cảnh đúng 38/40 (portal), 40/40 (store-web), 45/45 (backoffice). Các trường hợp bắt nhầm tìm thấy đã được sửa, ví dụ "do" tiếng Việt mang nghĩa "bởi", "voucher not used yet", "the reason field", "one row per ticket", `BCP-47`, "fails … instead of overwriting", "so we key by both", "Added items show a badge", `Format: date-time` trên một trường, "lý do" dùng như danh từ, "prd" chỉ môi trường production.
- **Hiệu năng trên bản clone của portal** (mức `warn`, trung vị, tính cả khoảng 35 ms khởi động Node): Edit không comment 57 ms (0.4.3: 38 ms); Edit thêm `TODO` 109 ms (0.4.3: 39 ms), vì phải tra commit gốc; PostToolUse trong run với 50 file đổi 189 ms (0.4.3: 115 ms). Đọc profile ở `HEAD` từ cache mất 0,2 ms thay vì 5,5 ms cho mỗi lần gọi hook. Một dòng 2,7 MB trong file bệnh lý quét mất 22 ms.
- **Giới hạn:** bộ dò là heuristic theo câu chữ, đủ để sửa thói quen của agent, không chặn được agent cố tình lách.
  - Comment ngữ cảnh không có cụm nào trong danh sách thì lọt, phần đó do `fe-reviewer`.
  - Nhãn chia mục ngắn có thể bị nhắc là nhắc lại code.
  - Câu lệnh kể việc dùng từ khác code (`// Close modal` trên `setOpen(false)`) và phần lớn câu kể việc tiếng Việt không bị nhắc.
  - Comment viết qua Bash ngoài run không được xét.
  - Lúc Edit, comment chép từ file khác (từ 12 ký tự) không được nhắc; report của run vẫn đếm.
  - Sửa chính tả trong câu cũ có trích dẫn cũng bị nhắc.
  - Ở mức `block`, đổi tên định danh trích trong câu cũ có trích dẫn, hay chuyển hàm kèm comment ngữ cảnh ngắn sang file khác, bị chặn lúc Edit. Mức nên dùng là `warn`.
  - `git clean -fdx` xoá `.fe-delivery/` ở repo để thư mục này ngoài git (như portal); lỗi này có từ trước.
  - Câu có trích dẫn xuống dòng sang dòng mở đầu bằng một từ viết hoa thường (`// Pages of 20 items`) bị coi là câu mới.
  - Hook chỉ thấy lệnh ghi qua chính câu lệnh: script nội tuyến (`node -e`, `python -c`, heredoc), script chạy từ file, `cd` rồi ghi, đường dẫn ghép từ biến, `tar -xzf x.tgz` hay `unzip x.zip` không nêu đường dẫn thì không thấy. Profile ở `HEAD` là chốt chặn, trừ repo để `.fe-delivery/` ngoài git.
  - `//` trong chữ của JSX bị coi là comment.
  - File lớn hơn 2 MB không được kiểm.
  - Ghi vào hook zone hay xoá profile bằng Bash, với đường dẫn ghép từ biến, chỉ bị sandbox chặn.
- **Test:** 117 test unit (0.4.3: 81), thêm `comments.test.mjs` và `stats.test.mjs`. Test G8 cũ "ngoài run Bash sửa được profile" được đổi theo luật mới, kèm các ca đọc phải qua và ghi phải bị chặn; test subagent chỉ-đọc có thêm các lệnh đọc từng bị chặn nhầm.

## v0.4.3 — 2026-11-23

Dấu độ mới của graph nay giống nhau dù tính trong hay ngoài sandbox của Claude Code.

- **Fingerprint khớp trong và ngoài sandbox.**
  - Sandbox chặn đọc `.env`, `.env.*`, `*.pem` và `*.key`. Vì vậy trong sandbox, `git diff HEAD` báo các file này là đã xoá (`D .env.dev`), còn `git status` bỏ qua chúng. Ngoài sandbox, git thấy chúng bình thường.
  - Hậu quả là cùng một cây làm việc có hai fingerprint. Trên portal, `fe doctor` và `fe graph status` chạy trong sandbox báo graph lệch dù cây sạch và HEAD trùng với dấu.
  - Hai hậu quả khác suy ra từ code, chưa quan sát thật:
    - G10 có thể báo lệch sai. Ở mức `block`, fe-reviewer sẽ bị chặn.
    - Refresh nền và các điểm kiểm có thể refresh qua lại, làm report đếm sai số lần refresh.
- **Fingerprint nay bỏ qua hai loại path:**
  - `.env`, `.env.*`, `*.pem` và `*.key` ở mọi cấp thư mục (`SECRET_GLOBS`).
    - Một test kiểm rằng mọi luật `Read(...)` bị cấm trong `templates/settings.example.json` đều có trong `SECRET_GLOBS`.
    - Template vẫn cho đọc `.env.example`, nhưng file này cũng bị bỏ qua. Như vậy không sao, vì pilothify không đưa nó vào graph.
  - Path mà process không đọc được (EPERM/EACCES) do một luật cấm khác. Đó có thể là:
    - file đang track mà git báo nhầm là đã xoá;
    - file chưa track mà sandbox vẫn cho thấy tên;
    - thư mục không liệt kê được, nếu trong đó có file đang track. Thư mục được gộp thành một mục, nên các file chưa track ở trong cũng được bỏ qua.

    Dấu ghi lại các path này ở trường `unreadable`, và phía kiểm tra ở bên kia sandbox bỏ qua đúng các path đó. `fe graph status` liệt kê chúng ở trường `unreadable_paths`.
    - Dấu không thể mang mục `.` hay một path sai dạng.
    - Mục đúng dạng như `src` vẫn được chấp nhận. Dấu nằm trong vùng mà agent ghi được, nên bản thân dấu vốn đã có thể bị làm giả.
- **Giới hạn còn lại, chỉ khi team tự thêm luật cấm đọc.** Template không gặp các trường hợp này.
  - Lần refresh nền (`graph-refresh.mjs`, chạy ngoài sandbox) không thấy các path bị ẩn. Vì vậy, nếu dưới luật cấm có file chưa track hoặc file đã sửa, thì sau mỗi lần refresh nền, lần kiểm đầu tiên trong sandbox sẽ refresh thêm một lần. Report đếm cả những lần này.
  - G10 vẫn báo lệch như 0.4.2 trong hai trường hợp:
    - file chưa track nằm trong một thư mục mà sandbox không liệt kê được, khi trong thư mục đó không có file đang track nào bị ẩn;
    - file mới hoặc file `git mv` đã stage vào một path bị cấm theo từng file.
  - Có hơn 1.000 mục không đọc được (đếm sau khi gộp theo thư mục), hoặc khoảng 200 KB tham số. Khi đó fingerprint là `null` trong suốt thời gian còn từng ấy path bị ẩn:
    - graph luôn bị coi là lệch;
    - G10 ở mức `block` tiếp tục chặn;
    - `fe graph ensure` không gỡ được.

    Lý do đầy đủ chỉ hiện khi chạy `fe graph status` trong sandbox. Ngoài sandbox, G10 chỉ báo "working tree changed since the last refresh". Dù vậy, đây vẫn là trạng thái báo lệch, không bao giờ âm thầm báo "fresh".
  - Mục thư mục mà một dấu đã ghi vẫn tiếp tục bị bỏ qua sau khi luật cấm được gỡ. Tình trạng này kéo dài cho tới khi có lần refresh ghi dấu mới; `fe run start` luôn làm việc đó.
- **Không còn báo "fresh" nhầm khi lỗi.** Khi git lỗi, hoặc vượt giới hạn trên, fingerprint là `null`. Graph bị coi là lệch, kèm lý do, và `fe graph ensure` in cảnh báo. Ở 0.4.2, nếu git lỗi (ví dụ không đọc được `.git/index`), fingerprint lại ra giá trị của cây sạch.
- **Dấu cũ vẫn dùng được, với một ngoại lệ.** Khi các file trên không có thay đổi, fingerprint giống hệt bản 0.4.2, nên dấu ghi ngoài sandbox trước khi nâng cấp vẫn khớp. Riêng dấu mà 0.4.2 ghi trong sandbox, ở repo có track file `.env*`, sẽ bị coi là lệch một lần. Việc này tốn thêm một lần refresh.
- **Lỗi pilothify dễ đọc hơn.** Khi pilothify lỗi, `fe graph ensure` in dòng nêu lỗi và đường dẫn tới log đầy đủ (`<id>.last-failure.log`, nằm cạnh dấu). Trước đây lệnh in 6 dòng cuối của traceback, nối với nhau bằng `|`.
  - Ứng viên là dòng exception của traceback cuối cùng (đúng với exception sau cùng của một chuỗi, bất kể exception tên gì), và dòng `error:`/`fatal:`. Dòng nào in sau thì thắng. Nhờ vậy traceback debug in trước dòng `error:` cuối không được chọn.
  - Với ExceptionGroup, luôn lấy dòng của group ngoài cùng, kể cả khi sau đó còn dòng `error:`. pilothify hiện không dùng ExceptionGroup.
  - Nếu sau lỗi thật, Python còn in thêm một traceback "Exception ignored in …" lúc tắt (ví dụ một `ResourceWarning` của process pool), thì dòng cuối của traceback đó có thể được chọn. Lỗi thật vẫn có trong log đầy đủ.
  - Đường dẫn chứa chữ "error" không bị nhận nhầm. Traceback bị cắt cụt, không có dòng exception, thì được báo đúng như vậy.
  - Process bị kill thì thông báo ghi `killed by SIGKILL`.
  - pilothify được gọi với `NO_COLOR=1` và `PYTHON_COLORS=0`, nên log và thông báo không có mã màu.
- **Ghi chú về lần dựng graph đầu tiên** (thêm vào `fe-setup`). Số đo trong sandbox, trên portal (pilothify quét 3.440 file):
  - Lần dựng đầu mất 26 s với pilothify 0.1.7, so với 17 s ở bản 0.1.5.
  - Lần `update --full` đầu tiên sau đó mất 22 s, dù cache trúng 100%.
  - Từ lần thứ hai trở đi chỉ mất 11–13 s, kể cả khi đổi nhánh có đổi lockfile.
  - Lý do có thể là: từ pilothify 0.1.7, lần đầu ghi cache AST cho mọi file JS/TS (khoảng 33 MB). Trên máy có phần mềm diệt virus như Microsoft Defender, lần đầu đọc lại các file cache vừa ghi cũng chậm.
- **Test.** Có 81 test unit, thêm 12 test mới.
  - Hai cách ẩn file khỏi git:
    - `chmod 000` một thư mục: git gặp lỗi EACCES và không liệt kê được thư mục. Cách này chạy được trên CI Linux.
    - `sandbox-exec` với profile Seatbelt (chỉ trên macOS): lỗi EPERM, tên file vẫn thấy được. Đây chính là cơ chế sandbox của Claude Code dùng.
  - Các test kiểm `graph status`, đầu phiên và G10 ở mức `block`, theo cả hai chiều: ghi dấu trong sandbox rồi kiểm ngoài, và ngược lại.
  - Đo trên portal bằng Seatbelt: bản 0.4.2 cho `1c022ab5…` ngoài sandbox và `5d71565e…` trong sandbox, bản 0.4.3 cho `1c022ab5…` ở cả hai phía.
  - Một agent độc lập đã kiểm hai vòng, trên bản sao, với Seatbelt và trên cả hai repo thật. Các giới hạn nó tìm ra mà chưa sửa được nêu ở trên.

## v0.4.2 — 2026-11-23

Repo cài mới nhận Spec Kit 1.4.3. Repo đang dùng nâng thẳng từ 1.4.0 lên 1.4.3 bằng `/fe-delivery:speckit-upgrade`.

- **Spec Kit 1.4.3** (PR #2, từ workflow `speckit-update`): `speckit.tested` 1.4.3, range `>=1.4.3 <1.5.0`, cài `specify-cli==1.4.3`; template profile ghi `versions.speckit` 1.4.3. Bản 1.4.3 chủ yếu sửa lỗi. Phần chạm tới fe-delivery: `specify init` hay `integration upgrade` lỗi giữa chừng thì được rollback (#5402), skill sinh ra có `argument-hint` (#5449), và skill của extension được chép kèm resource khai báo (#5383).
- **Thông báo đầu phiên:** repo pin bản cũ hơn 1.4.3 được nhắc chạy `/fe-delivery:speckit-upgrade`; nếu CLI `specify` trên máy chưa lên 1.4.3 thì có thêm dòng báo nằm ngoài range. Đây chỉ là thông báo, không lệnh nào bị chặn.
- **Test:** contract 10/10 với Spec Kit 1.4.3 và pilothify 0.1.7; 69 test unit.

## v0.4.1 — 2026-11-23

Repo cài mới nhận pilothify 0.1.7 và Spec Kit 1.4.2.

- **pilothify 0.1.7:** `fe-setup` cài pilothify từ tag `v0.1.7` (`compat/speckit.json` → `pilothify.tested`, `pilothify.install`). Bản này dùng cache AST cho file JS/TS. Trên repo front-end 3.440 file, rebuild toàn bộ khi cache đã ấm giảm từ 15,5 s xuống 9 s nếu chạy tuần tự như trong sandbox của Claude Code; graph không đổi. Mức tối thiểu vẫn là 0.1.6, nên repo đang dùng 0.1.6 không bị nhắc nâng cấp.
- **Spec Kit 1.4.2** (PR #1, từ workflow `speckit-update`): `speckit.tested` 1.4.2, range `>=1.4.2 <1.5.0`, cài `specify-cli==1.4.2`. Repo đang pin 1.4.0 sẽ thấy hai thông báo ở đầu phiên: Spec Kit đã cài nằm ngoài range, và nên chạy `/fe-delivery:speckit-upgrade`. Đây chỉ là thông báo, không lệnh nào bị chặn.
- **Template profile pin đúng phiên bản mà `fe-setup` cài:** `templates/profile.example.json` vẫn ghi Spec Kit 1.4.0 và pilothify 0.1.6, nên repo vừa setup đã bị nhắc là cũ. Nay template ghi 1.4.2 và 0.1.7. Một test unit mới so template với `compat`, và workflow `speckit-update` nâng luôn `versions.speckit` của template.
- **Workflow `speckit-update` chạy contract với pilothify đang pin:** trước đây workflow cài cứng `v0.1.5`, nên P9–P12 bị skip. Nay cài theo `compat/speckit.json` → `pilothify.tested`.
- **Test:** 69 test unit (thêm 1, đỏ trên 0.4.0); contract 10/10 với Spec Kit 1.4.2 và pilothify 0.1.7.

## v0.4.0 — 2026-11-23

Graph phải được query trước khi đọc code, và phải luôn khớp code. Bản này cần pilothify 0.1.6 (`update --full`, `hook install --no-merge-driver`, sửa lỗi bản tăng dần để lại stub khi import qua barrel). Chạy với 0.1.5 vẫn được, nhưng đầu phiên sẽ nhắc nâng cấp.

- **Query graph trước (A):**
  - `fe intake save` kiểm bước graph: `codebase.queries` không được rỗng; query nào ra exit 4 phải ghi `fallback` grep (trường mới, gồm `tool` và `pattern`); hook phải thấy query đó đã thật sự chạy trong run; và run phải có ít nhất một lần refresh graph thành công. Mỗi query trong intake nay bắt buộc có `question` và `exit_code`.
  - Luật mới G9: trong run, `fe-intake` chưa được dùng `grep`/`rg`/`find`/`git grep`, Grep hay Glob khi run chưa có `pilothify query`/`explain` nào. Matcher của PreToolUse nay gồm cả `Grep|Glob|Agent|Task`. Mọi lần chạy `pilothify query|explain|path|affected` (cả qua MCP) đều được hook ghi lại.
  - Luật mới G10: `fe-reviewer` chỉ bắt đầu khi graph khớp cây làm việc.
  - Report có mục `## Graph`: số lần refresh (full / tăng dần / không đổi / lỗi); số query của intake theo exit 0/3/4; có grep fallback không; số query hook thấy; graph so với cây làm việc; và các cảnh báo.
  - `graph.enforce` trong profile nhận `off`, `warn` hoặc `block`, mặc định `warn` (như `rollout.mode`). Mức `warn` cho đi tiếp, cảnh báo ở console và ghi vào report. Mức `block` thì từ chối `intake save`, chặn `fe classify` khi chưa có intake, và từ chối G9, G10. Mức `off` không refresh và không kiểm.
- **Graph theo code (B):**
  - Dấu độ mới là `{ head, fingerprint }`, gồm cả HEAD lẫn cây làm việc: hash của `git status`, `git diff HEAD` và nội dung file chưa track, bỏ qua `pilothify-out/`. `fe graph ensure` ghi `{ head, fingerprint, mode, at, exit, nodes }` vào dấu của checkout và vào run. Graph thiếu `built_at_commit` (`null`) hoặc chưa có dấu bị coi là lệch; trước đây đầu phiên bỏ qua graph `null`.
  - Vòng đời: `fe run start` dựng lại toàn bộ (`pilothify update --full`). `fe intake save`, `fe classify` (kể cả C3), `fe verify` (nên trước fe-reviewer graph đã có code mới) và `fe run end` gọi `update` khi dấu lệch. Sửa code thì không update.
  - Chờ khoá: trước khi đọc graph, fe chờ `pilothify-out/.rebuild.lock` được nhả (tối đa 100 s, có thông báo). Khoá do process đã chết để lại thì không chờ.
  - P4 (PostToolUse): lệnh git đổi cây làm việc (`checkout|switch|pull|merge|rebase|reset|stash|restore|cherry-pick|revert`) khởi chạy `pilothify update` ở nền (`scripts/graph-refresh.mjs`), và báo cho agent biết.
  - `fe git-hooks install|uninstall|status`: cài git hook của pilothify cho từng clone bằng `pilothify hook install --no-merge-driver`. Hook nối vào hook có sẵn (Husky, `core.hooksPath`), không ghi đè. fe ghi lại việc mình cài, nên chỉ gỡ hook do chính nó cài; `fe uninstall` gỡ luôn. `fe-setup` cài hook trừ khi profile đặt `graph.git_hooks: false`. Đầu phiên và `fe doctor` báo trạng thái hook. `.claude/settings.json` mẫu đặt `env.PILOTHIFY_REBUILD_LOG = pilothify-out/rebuild.log`.
  - Linked worktree: hook của pilothify bỏ qua ở đây, nên các điểm kiểm của fe tự update. Đầu phiên có nhắc.
  - Từ chối ghi là lỗi: pilothify từ chối ghi (guard chống co graph) hoặc thoát mã khác 0 thì `fe graph ensure` thoát mã 1, ghi rõ lý do, và không cập nhật dấu. Trước đây lệnh in "exit N" rồi vẫn coi là xong.
  - `fe graph status [--json]` mới: graph có khớp không, ai đang giữ khoá, trạng thái hook. `fe run status` có thêm trường `graph`.
- **Độ chính xác (C):** `fe graph ensure --full` dựng lại toàn bộ bằng pipeline của `update`, không dùng `extract` (pilothify 0.1.5 không có `--full` nên fe dùng `--force`). Lần dựng đầu tiên của repo vẫn là `extract --code-only`, để docs không thêm cạnh vào blast radius. Bản classification ghi thêm `graph` (`refresh`, `fresh`, `head`).
- **Đo trên bản clone của repo portal** (3.477 file code), pilothify 0.1.6:
  - đổi nhánh giữa phiên rồi `fe run start`: fe chờ lượt rebuild nền của hook, rồi graph khớp HEAD mới trước intake;
  - sau `fe run start`, node và cạnh trùng với bản dựng toàn bộ;
  - component thêm trong task hiện trong `pilothify affected` sau `fe verify`;
  - commit trong lúc hook đang dựng lại: `fe classify` chờ khoá rồi mới đọc graph;
  - trong linked worktree, hook bỏ qua nhưng graph vẫn được update.
- **Test:** 68 test unit, thêm 25 (`graph-lifecycle.test.mjs`). Cả 25 đỏ trên 0.3.1 và xanh trên bản này. pilothify trong test unit là test double ở `tests/fixtures/bin`. Thêm contract P9–P12 với pilothify 0.1.6 thật; chúng skip khi pilothify cũ hơn.
- **Chưa làm:** tự chuyển sang `--full` khi graph còn stub `external` mang tên đường dẫn trong repo. Trên repo portal, ngay cả bản dựng toàn bộ cũng có 18 stub như vậy, và chúng hợp lệ: import file JSON/CSS, hay re-export symbol của thư viện ngoài. Vì vậy dấu hiệu này không phân biệt được sai lệch. pilothify 0.1.6 đã hết sai lệch ở bản tăng dần, và mỗi run vẫn dựng lại toàn bộ lúc bắt đầu.
- **Nâng cấp repo đang dùng 0.3.x:**
  - không cần cài lại, vì mặc định là `warn`;
  - mỗi clone chạy `fe git-hooks install` một lần, ngoài sandbox;
  - muốn log của hook rebuild nằm trong repo thì thêm `"env": {"PILOTHIFY_REBUILD_LOG": "pilothify-out/rebuild.log"}` vào `.claude/settings.json`; `fe doctor` có nhắc;
  - nâng pilothify lên 0.1.6 theo `compat/speckit.json`.

## v0.3.1 — 2026-11-17

- **Làm thẳng trên checkout hiện tại, không ép tách worktree:**
  - `fe-deliver` (bước 1) và `speckit-upgrade` làm ngay trên checkout đang mở, trên nhánh đặt theo `jira.branch_template` (`git switch -c` khi đang ở nhánh mặc định hay nhánh tích hợp), nên dev thấy file thay đổi ngay trong editor của mình;
  - chỉ tạo worktree khi người dùng (hoặc chỉ dẫn của project) yêu cầu; nếu IDE hay app của họ quản lý worktree (Orca, Paseo, …) thì tạo qua app đó; phiên đã chạy sẵn trong một worktree thì ở lại đó, không lồng thêm;
  - đang ở nhánh của việc khác, hoặc có thay đổi chưa commit không thuộc việc này, thì hỏi trước; không tự stash, reset, bỏ hay commit thay đổi của dev;
  - khối `CLAUDE.md` mẫu và ngữ cảnh đầu phiên đổi theo; thông báo của CLI, hook và report nói "checkout" thay cho "worktree" (trường `worktree` trong state và trailer `FE_RUN_STARTED` giữ nguyên tên để tương thích).
- **Repo đã cài bản 0.3.0 trở về trước:** đầu phiên và `fe doctor` nhắc khi `CLAUDE.md` còn dòng "Delivery runs work in a git worktree…", vì dòng đó không còn áp dụng. Plugin không tự sửa `CLAUDE.md`; `fe uninstall` vẫn gỡ được khối đã sửa tay (theo marker).
- **Test:** 43 test unit (thêm 3, `workspace.test.mjs`) và 8 test contract đều pass.

## v0.3.0 — 2026-11-16

Phần lớn thay đổi đến từ lần cài thử trên bản clone của ba repo front-end thật.

- **Chế độ shadow được cưỡng chế (G7):**
  - run shadow khi profile đặt `rollout.mode = "shadow"`, khi người dùng viết `[stop-after:plan]`, hoặc khi chạy `fe run start --stop-after plan`;
  - hook chặn sửa mã nguồn sản phẩm và chặn `speckit-implement`, `speckit-converge`, `speckit-bug-fix`, `speckit-bug-test`;
  - nếu mã nguồn bị đổi qua đường khác thì run không kết thúc được cho tới khi hoàn tác;
  - report ghi trạng thái `PLANNED`.
- **Cấu hình guard cố định theo run (G8):**
  - mỗi run dùng bản profile chụp lúc bắt đầu;
  - khi đang giao việc, không được sửa profile và manifest bằng Edit/Write hay Bash;
  - xoá profile giữa run cũng không tắt được guard;
  - evidence có lệnh khác với profile đã chụp bị từ chối.
- **Sửa lỗi bằng chứng:** check fail trước đây vẫn được tính là bằng chứng, nên run có typecheck đỏ vẫn có thể ra report READY FOR REVIEW. Nay lần chạy mới nhất của mỗi check sau lần sửa cuối phải pass. Tương tự, kiểm tra UI L2 có kết quả `fail` thì run không kết thúc được.
- **Gỡ `--speckit` sạch:**
  - `fe install --speckit-installed-by-setup` ghi lại danh sách file Spec Kit đã tạo;
  - `fe uninstall --speckit` xoá đúng các file đó nếu chưa bị sửa, và giữ file team đã sửa (ví dụ constitution);
  - lệnh gỡ extension nay có `--force`, vì Spec Kit hỏi xác nhận và tự huỷ khi không có TTY.
- **Chỉ nhắc, không can thiệp sâu:**
  - `fe install` và `fe doctor` in một dòng nhắc khi profile, manifest hoặc `.claude/settings.json` bị repo gitignore; plugin không sửa `.gitignore` của consumer ngoài khối của chính nó;
  - đầu phiên và `fe doctor` nhắc khi `.mcp.json` còn dùng endpoint Atlassian v1 đã bị deprecate; plugin không đổi cấu hình MCP.
- **Không cố định Jira site:** profile mẫu bỏ `jira.site`; chỉ cần project key để nhận ra ticket trong prompt, và danh sách được để trống.
- **`rollout.mode` do consumer chọn:** mặc định `full`; `shadow` là lựa chọn khi muốn thử mà không sửa code.
- **`fe-setup`:** đề nghị chạy từng check trên checkout sạch và báo check nào đỏ (consumer tự quyết sửa, thu hẹp hay bỏ); hỏi `rollout.mode`; chỉ hỏi Jira project key; nhắc chứ không ép đổi kết nối Atlassian; ghi chú rằng baseline adherence đọc transcript trên chính máy của từng dev.
- **Test:** 40 test unit (thêm 12) và 8 test contract đều pass.

## v0.2.0 — 2026-11-16

- **Gỡ cài đặt sạch theo manifest:** `fe install` thay cho việc ghi file bằng tay trong `fe-setup`, và ghi từng thay đổi vào `.fe-delivery/install-manifest.json`:
  - file tạo mới;
  - entry thêm vào `.claude/settings.json`;
  - khối có đánh dấu trong `CLAUDE.md` và `.gitignore`;
  - thư mục tạo mới.
- **`fe install` không ghi đè giá trị có sẵn:** chỉ thêm key và rule còn thiếu, và báo xung đột.
- **`fe uninstall [--dry-run]`:**
  - khôi phục y nguyên từng byte những file chưa bị sửa sau khi cài;
  - với file đã bị sửa thì chỉ gỡ phần của fe-delivery;
  - không đụng `src/`, `specs/`, constitution, worktree, branch;
  - safety check bằng `git status` (thoát mã 2 nếu có path ngoài manifest bị đổi);
  - từ chối khi còn run đang mở hoặc có thay đổi chưa commit;
  - tuỳ chọn `--speckit` (chỉ khi `fe-setup` đã cài Spec Kit) và `--machine-state`.
- **Skill `/fe-delivery:fe-uninstall`:** xem trước, hướng dẫn apply, kiểm tra lại, rồi gỡ plugin.
- **`fe-setup`:** không cài git hook của pilothify, vì `fe graph ensure` đã giữ graph mới.
- **Test:** thêm 5 test cài và gỡ, gồm khôi phục byte-identical, giữ chỉnh sửa của team, `src/` không đổi, các trường hợp bị từ chối, và `pilothify-out/`. Tổng 28 test.

## v0.1.0 — 2026-11-16

Bản đầu tiên, dựng theo blueprint v2.

- **Skill:** conductor `fe-deliver` với 5 tier (trivial, small, medium, large, bug); `fe-setup`, `speckit-upgrade`.
  - `fe-setup` không cài git extension của Spec Kit, và khi merge settings thì giữ các hook event mà Spec Kit đã ghi.
- **Agent:** `fe-intake` (chỉ đọc), `fe-verifier`, `fe-reviewer`.
- **Hook:** guard U1, S, G0–G6, SA, P1–P3, T1. PreToolUse fail-closed (`onFailure: block` cùng deny khi guard gặp lỗi).
- **CLI `fe`:**
  - quản lý vòng đời run;
  - lưu intake theo schema;
  - classify kèm floor (glob + blast radius từ graph pilothify, chỉ tính cạnh EXTRACTED);
  - câu hỏi gate;
  - `verify` (evidence có trailer);
  - claim L2/L3;
  - report tất định.
- **Test:**
  - 23 test unit và đầu-cuối cho hook;
  - contract pilothify P1–P8, chạy với 0.1.5;
  - contract Spec Kit K0–K9 và K11, 7/7 pass với 1.4.0.
- **Kiểm thật trong Claude Code 2.1.322:**
  - Edit khi chưa có run bị G0 chặn;
  - run được đăng ký và evidence được ghi từ output Bash thật;
  - gọi `speckit-plan` khi chưa có `spec.md` bị G1 chặn.
- **CI:** test unit trên Node 18/20/22; workflow `speckit-update` chạy hằng tuần và đã kiểm E1.
