# Bắt đầu trong 10 phút

Dành cho developer FE lần đầu dùng `fe-delivery` trong một repo. Cần: Claude Code, Node ≥ 18, git, và `uv` để cài Spec Kit và pilothify.

## 1. Cài plugin (1 phút)

```text
/plugin marketplace add thangnd96/piloth
/plugin install fe-delivery@piloth-marketplace
```

## 2. Cài vào repo (5 phút)

Mở repo FE trong Claude Code và gõ:

```text
/fe-delivery:fe-setup
```

Setup làm lần lượt:
1. Kiểm công cụ: Spec Kit, pilothify, git.
2. Soạn profile bằng `fe profile suggest`: lấy check từ `package.json`, cổng dev từ script `dev`, Jira key từ lịch sử git, glob vùng rủi ro khớp với file có thật. Bạn chỉ cần duyệt và trả lời vài câu:
   - `rollout.mode`: `full` để làm thật, hay `shadow` để chỉ lập plan khi mới thử;
   - `comments.enforce`: để `warn` (mặc định) là đủ;
   - `team.share_summaries`: bật nếu team muốn `fe stats --team`.
3. Cài file vào repo và ghi manifest để gỡ sạch về sau.
4. Dựng graph pilothify, và cài git hook nếu bạn đồng ý.

Cuối cùng, commit profile, manifest và các file đã merge.

## 3. Giao việc đầu tiên (3 phút để bắt đầu)

Gõ yêu cầu như bình thường, kèm Jira key hoặc Figma URL:

```text
NB-1234: thêm nút "Tải lại" vào thẻ kết quả kiểm tra
```

Plugin tự làm:
- **intake:** đọc Jira/Figma và code liên quan qua graph;
- **phân loại:** tier theo cỡ việc, cờ vùng rủi ro;
- **Spec Kit:** spec, plan, tasks, tương xứng với tier;
- **hỏi duyệt:** chỉ ở các gate, bạn chọn Approve hoặc Reject;
- **code và kiểm:** check của profile, kiểm UI khi có thay đổi giao diện;
- **report:** trạng thái, bằng chứng, những gì còn thiếu.

Việc nhỏ không cần quy trình thì thêm `[no-run]` vào prompt.

## 4. Xem giá trị (1 phút)

```text
node "<plugin>/scripts/fe.mjs" stats
```

Bạn thấy số việc đã giao, lỗi bắt được trước review, và chi phí của guard. Bản markdown gửi thẳng cho lead được.

## Khi bị hook chặn

Đọc lý do trong thông báo: nó nói cần làm gì. Nếu bạn thấy bị chặn nhầm, ghi lại lệnh và lý do rồi báo người bảo trì. Chặn nhầm được coi là lỗi cần sửa, không phải để bạn chịu.
