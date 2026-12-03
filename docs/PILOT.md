# Thử fe-delivery với một đồng đội

Mục tiêu: có dữ liệu dùng thật ngoài máy của người bảo trì, và tìm người bảo trì thứ hai. Một đợt thử kéo dài 1–2 tuần.

## Chuẩn bị (30 phút, người bảo trì làm cùng đồng đội)

1. Đồng đội cài plugin và chạy `/fe-delivery:fe-setup` trên repo của mình (xem [QUICKSTART.md](QUICKSTART.md)). Nếu repo đã có profile đã commit thì chỉ cần cài plugin.
2. Bật `team.share_summaries: true` trong profile, nếu `.fe-delivery/` nằm trong git, để `fe stats --team` gộp được dữ liệu của cả hai người.
3. Nếu repo có test UI (Playwright, Storybook test runner), đặt `checks.ui_smoke` để kiểm UI tự chạy khi kết thúc run.
4. Chạy `fe stats` một lần để có mốc ban đầu.

## Trong đợt thử

- Giao việc như bình thường, kèm Jira key hay Figma URL. Việc quá nhỏ thì thêm `[no-run]`.
- Mỗi lần bị hook chặn mà thấy vô lý: chép lại lệnh và lý do vào một ghi chú chung. Chặn nhầm là lỗi của plugin.
- Không sửa profile để lách luật. Thấy luật sai thì báo.

## Cuối mỗi tuần (15 phút)

Chạy `fe stats --since <ngày bắt đầu>` (hoặc `--team`) và xem bốn con số:

| Chỉ số | Mục tiêu | Không đạt thì |
|---|---|---|
| Số lần bị chặn mỗi run | dưới 1 | xem luật nào chặn nhiều nhất và sửa luật đó |
| Số lần Stop bị giữ mỗi run | dưới 1,5 | xem điều kiện nào thiếu nhiều nhất; với L2, cân nhắc `checks.ui_smoke` |
| Comment ngữ cảnh còn lại trong diff lúc kết thúc | 0 | xem lời nhắc G11 có rõ không |
| Thời gian chờ người duyệt (giai đoạn "waiting on people") | ngắn so với tổng | gom câu hỏi gate, hoặc đổi người duyệt |

Thêm hai câu hỏi cho đồng đội, trả lời ngắn:
1. Việc nào fe-delivery làm bạn nhanh hơn hay yên tâm hơn?
2. Việc nào nó làm bạn chậm đi mà không đáng?

## Kết thúc đợt thử

- Tổng hợp số liệu và câu trả lời vào một issue của repo fe-delivery.
- Sửa những chỗ ma sát lớn nhất trước khi thêm bất kỳ luật mới nào (xem [CONTRIBUTING.md](../CONTRIBUTING.md)).
- Nếu đồng đội muốn tiếp tục, mời họ làm người bảo trì thứ hai: bắt đầu từ một lỗi ma sát họ đã gặp.
