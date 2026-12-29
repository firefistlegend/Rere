# Đo việc xếp dòng ghi chú

Bộ đo cho biết app hiểu đúng bao nhiêu dòng gõ: đúng loại, đúng mục liên quan, đúng người.

## Kết quả

Đo trên 46 dòng của `mau-kiem-tra.json`, chỉ dùng CPU:

| Model | Đúng loại (cần 90%) | Đúng mục (cần 85%) | Đúng người (cần 95%) | Gắn nhầm mục | Để "Cần xếp" | Thời gian giữa | 90% trong |
|---|---|---|---|---|---|---|---|
| Gemma 4 E2B | 87% (40/46) | 80% (33/41) | 100% (16/16) | 7 | 1 | 2,5 giây | 2,9 giây |
| Gemma 4 E4B | 93% (43/46) | 93% (38/41) | 100% (16/16) | 3 | 0 | 4,7 giây | 6,4 giây |
| Qwen3.5 4B | 93% (43/46) | 98% (40/41) | 100% (16/16) | 1 | 1 | 6,1 giây | 10,0 giây |
| Chỉ quy tắc | 67% (31/46) | 46% (19/41) | 94% (15/16) | 4 | 21 | tức thì | tức thì |

Gemma 4 E2B chưa đạt mức cần. Hai model còn lại đạt về độ đúng nhưng trên máy đo này chưa đạt mức "90% số dòng trong 5 giây".

Máy đo: 4 nhân Xeon 2,1 GHz, 15 GB RAM, không có GPU. Máy có GPU hoặc chip Apple sẽ có thời gian khác. Con số này đã gồm quy tắc của app, không phải riêng model: câu hỏi rõ ràng và dòng có ký hiệu tắt được xếp bằng quy tắc.

**Đọc kết quả thế nào.** Cả hai bộ câu đều là mẫu tự soạn, không phải ghi chú họp thật:

- `mau-soan-loi-nhac.json` (16 dòng) dùng để chỉnh lời nhắc và quy tắc.
- `mau-kiem-tra.json` (46 dòng) để riêng, không dùng khi viết lời nhắc. Có một lần kết quả trên bộ này ảnh hưởng đến code: một quy tắc sửa loại dòng bị bỏ vì làm Gemma 4 E2B tụt từ 87% xuống 78%.

Bộ 46 dòng nhỏ, nên chênh nhau 1 đến 2 dòng giữa hai model chưa nói lên điều gì. Trước khi tin vào các mức trong spec cần đo lại trên 200 dòng ghi chú thật.

## Chạy

```bash
npm run eval -- --rules
```

```bash
npm run eval -- --model duong/dan/model.gguf --show
```

`--show` in các dòng xếp sai, `--cpu` tắt GPU. App lưu model đã tải trong thư mục `models` của dữ liệu app: `%APPDATA%\Rere\models` trên Windows, `~/Library/Application Support/Rere/models` trên macOS.

## Đo trên ghi chú thật

Repo này công khai. Đặt ghi chú thật trong `evals/private/`, thư mục này đã được chặn khỏi git, rồi chạy:

```bash
npm run eval -- --model duong/dan/model.gguf --data evals/private/ghi-chu.json --show
```

File có cùng khuôn với `mau-kiem-tra.json`. Mỗi dòng ghi `kind` (loại đúng), `item` (nội dung mục đúng, `moi` nếu là mục mới, `null` nếu không xét) và `who` (người nói hoặc người được giao, nếu có).
