# Đo việc xếp dòng ghi chú và chép lời

Bộ đo cho biết app hiểu đúng bao nhiêu dòng gõ (đúng loại, đúng mục liên quan, đúng người) và bộ chép lời nghe sai bao nhiêu chữ.

## Kết quả

Đo trên 46 dòng của `mau-kiem-tra.json`, chỉ dùng CPU:

| Model | Đúng loại (cần 90%) | Đúng mục (cần 85%) | Đúng người (cần 95%) | Gắn nhầm mục | Để "Cần xếp" | Thời gian giữa | 90% trong |
|---|---|---|---|---|---|---|---|
| Gemma 4 E2B | 87% (40/46) | 80% (33/41) | 100% (16/16) | 7 | 1 | 2,5 giây | 2,9 giây |
| Gemma 4 E4B | 93% (43/46) | 93% (38/41) | 100% (16/16) | 3 | 0 | 4,7 giây | 6,4 giây |
| Qwen3.5 4B | 93% (43/46) | 98% (40/41) | 100% (16/16) | 1 | 1 | 6,1 giây | 10,0 giây |
| Chỉ quy tắc | 67% (31/46) | 46% (19/41) | 94% (15/16) | 4 | 21 | tức thì | tức thì |

Gemma 4 E2B chưa đạt mức cần. Hai model còn lại đạt về độ đúng nhưng trên máy đo này chưa đạt mức "90% số dòng trong 5 giây".

Máy đo: 4 luồng Xeon đời mới, 15 GB RAM, không có GPU. Chip này có AMX, tập lệnh tăng tốc AI mà laptop thường không có, nên máy khác có thể chậm hơn. Độ đúng đã gồm quy tắc của app, không phải riêng model: câu hỏi rõ ràng và dòng có ký hiệu tắt được xếp bằng quy tắc.

## Tốc độ trên các loại máy

Gemma 4 E2B trên 16 dòng của `mau-soan-loi-nhac.json`, đo ngày 29/12/2026 trên máy ảo của GitHub:

| Máy | Đọc (token/giây) | Viết (token/giây) | Thời gian giữa | 90% trong |
|---|---|---|---|---|
| Windows, AMD EPYC 7763, 2 nhân, CPU | 160 | 16 | 2,4 đến 2,6 giây | 3,2 đến 3,5 giây |
| macOS Intel, i7-8700B, 4 luồng, CPU | 22 đến 41 | 2,5 đến 3,4 | 7,8 đến 9,9 giây | 12,4 đến 12,6 giây |
| macOS Apple M1 ảo hóa, 7 GB RAM, Metal | 120 | 1,9 | 17,8 giây | 28,6 giây |

Độ đúng giống nhau trên cả ba máy (94%, 100%, 100%), nên khác biệt chỉ là tốc độ. Máy M1 ở đây là máy ảo với GPU ảo và ít RAM hơn mức model cần, nên không đại diện cho Mac thật. Hai model lớn hơn chưa được đo trên các máy này.

Đo máy của bạn:

```bash
npm run toc-do -w @rere/evals -- duong/dan/day/du/model.gguf
```

## Đọc kết quả thế nào

Cả hai bộ câu đều là mẫu tự soạn, không phải ghi chú họp thật:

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

## Đo bộ chép lời

Tỉ lệ chữ sai của VietASR Zipformer, đo qua đúng bộ cắt câu của app, trên 80 câu tiếng Việt của bộ [FLEURS](https://huggingface.co/datasets/google/fleurs) (2.494 chữ, 18 phút):

| Điều kiện | Chữ sai | Tốc độ, 2 luồng CPU |
|---|---|---|
| Nói gần micro | 11,4% | nhanh gấp 64 lần thời gian nói |
| Giả lập ngồi xa: thêm tiếng vọng và tiếng ồn lớn | 24,8% | nhanh gấp 67 lần |

FLEURS là giọng đọc, không phải họp thật. Phần "ngồi xa" là giả lập bằng công thức, không phải thu trong phòng. Hai số này chỉ cho biết mức tốt nhất có thể chờ đợi.

Đo trên bản ghi của nhóm: đặt từng cặp `hop-1.wav` (16 kHz, một kênh, 16 bit) và `hop-1.txt` (chép tay) vào `evals/private/ghi-am`, rồi chạy:

```bash
npm run chep-loi -w @rere/desktop
```

```bash
npm run chep-loi -w @rere/evals -- evals/private/ghi-am --show
```

Lệnh đầu tải bộ chép lời 60 MB, chỉ cần chạy một lần. Đổi file từ điện thoại sang đúng khuôn: `ffmpeg -i hop.m4a -ar 16000 -ac 1 -c:a pcm_s16le hop-1.wav`.

## Đo trên ghi chú thật

Repo này công khai. Đặt ghi chú thật trong `evals/private/`, thư mục này đã được chặn khỏi git, rồi chạy:

```bash
npm run eval -- --model duong/dan/model.gguf --data evals/private/ghi-chu.json --show
```

File có cùng khuôn với `mau-kiem-tra.json`. Mỗi dòng ghi `kind` (loại đúng), `item` (nội dung mục đúng, `moi` nếu là mục mới, `null` nếu không xét) và `who` (người nói hoặc người được giao, nếu có).
