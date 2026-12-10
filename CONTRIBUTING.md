# Đóng góp cho fe-delivery

fe-delivery chỉ có giá trị khi developer muốn dùng nó. Luật nào gây ma sát mà không mang lại gì, developer sẽ lách qua bằng `[no-run]`, và mọi giá trị khác mất theo. Các quy tắc dưới đây có để tránh lặp lại sai lầm của bản 0.5.0: thêm luật và vá heuristic theo kịch bản giả lập, trong khi dữ liệu dùng thật cho thấy hơn 1.000 lần chặn nhầm.

## Trước khi thêm hay sửa một luật

1. **Đọc dữ liệu dùng thật.**
   - `fe stats --all` cho biết số lần bị chặn theo từng luật, trong run và ngoài run, và số lần Stop bị giữ.
   - `~/.fe-delivery/hook/<repo>/runs/*/events.jsonl` cho biết lý do từng lần bị chặn.
   - Transcript phiên của repo consumer cho biết lệnh nào đã bị chặn.
2. **Tính chi phí cho developer.**
   - Chặn nhầm và việc vặt đẩy sang model là lỗi, nặng ngang với bỏ lọt.
   - Luật mới phải nói rõ nó chặn gì, chặn nhầm bao nhiêu trên dữ liệu thật, và cái giá đó có đáng không.
3. **Ưu tiên giải pháp cấu trúc hơn heuristic.**
   - Ví dụ giải pháp cấu trúc: chụp profile lúc bắt đầu run, dùng profile đã commit làm chốt, để công cụ tự làm một bước thay vì nhắc model.
   - Regex đoán ý định là giải pháp cuối cùng.
   - Khi vòng kiểm chỉ còn tìm ra ca biên của một heuristic, dừng lại và ghi giới hạn vào README, đừng vá tiếp.
4. **Không xoá luật an toàn chỉ vì ít khi chạy.** Một luật chặn hiếm có thể là vì agent đã tuân theo. Bỏ luật khi nó không ai dùng, hoặc chi phí rõ ràng lớn hơn lợi ích.

## Khi sửa

- **Test:** mỗi hành vi mới có test trong `tests/unit/`. `npm run check`, `npm test` và `claude plugin validate .` phải xanh.
- **Kiểm độc lập:** trước khi coi là xong, để một agent hay một người khác kiểm. Đưa cho họ mô tả lỗi và chỗ diff, không đưa kết luận của bạn. Kịch bản kiểm phải có cả dữ liệu dùng thật, không chỉ ca giả lập.
- **Tài liệu:** cập nhật README (tiếng Việt), `README.en.md` nếu đổi hành vi chính, và `CHANGELOG.md`, kể cả giới hạn còn lại.

## Phát hành

Theo thứ tự:
1. Tạo nhánh từ `main`.
2. Push và chờ CI xanh.
3. Merge.
4. Tạo tag `fe-delivery--vX.Y.Z` (`claude plugin tag --push`).
5. Mở PR lên marketplace.

Không bao giờ tự merge PR do `speckit-update` mở. `upstream-canary` chỉ mở issue khi có gì gãy (và đóng khi xanh lại), không sửa code.

## Người bảo trì

Plugin cần ít nhất hai người bảo trì hiểu hook và Spec Kit, để không phụ thuộc vào một người. Người mới nên bắt đầu từ:
- `scripts/rules/pre.mjs` (các luật trước khi agent dùng công cụ);
- `scripts/lib/bash-writes.mjs` (cách nhận ra lệnh ghi);
- `scripts/lib/stats.mjs` (đo giá trị và ma sát);
- `scripts/lib/comment-scan.mjs` (tìm comment trong file), `comment-detect.mjs` (bộ dò G11), `comments.mjs` (comment mới của một edit hay một run).

Đợt thử với đồng đội ([docs/PILOT.md](docs/PILOT.md)) là cách nhanh nhất để có người bảo trì thứ hai.
