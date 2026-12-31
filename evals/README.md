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

App chép hai lượt. **Chép nhanh** (VietASR Zipformer, đi kèm app) chạy ngay trong lúc họp. **Chép kỹ** (Cohere Transcribe 2.0 Nano, tùy chọn) nghe lại sau khi ghi xong. Tỉ lệ chữ sai, đo qua đúng bộ cắt câu của app, trên 80 câu tiếng Việt của bộ [FLEURS](https://huggingface.co/datasets/google/fleurs) (18 phút, 2.539 chữ):

| Điều kiện | Chép nhanh | Chép kỹ |
|---|---|---|
| Nói gần micro | 8,5% | 6,0% |
| Giả lập ngồi xa: thêm tiếng vọng và tiếng ồn lớn | 23,1% | 18,6% |
| Tốc độ, 2 luồng CPU, máy đang chạy hai phép đo cùng lúc | nhanh gấp 24 đến 41 lần thời gian nói | nhanh gấp 5 đến 8 lần |

Số trước đây ghi ở trang này (11,4% và 24,8%) cao hơn vì tính cả cách viết số là lỗi: "25" so với "hai mươi lăm". Giờ số được đổi ra cách đọc trước khi chấm, xem `doc-so.ts`.

FLEURS là giọng đọc, không phải họp thật. Phần "ngồi xa" là giả lập bằng công thức, không phải thu trong phòng.

**Nói tự nhiên.** 400 câu lấy ngẫu nhiên từ [VietMed](https://huggingface.co/datasets/leduckhai/VietMed) (giấy phép MIT): gọi điện, khám bệnh, talkshow, podcast, giọng ba miền, 42 phút. Mỗi câu nghe riêng, bỏ tiếng đệm "à", "ờ", "ạ" trước khi chấm vì bản chép tay không ghi chúng.

| Loại | Chép nhanh | Chép kỹ |
|---|---|---|
| Gọi điện | 8,8% | 7,4% |
| Khám, tư vấn | 14,5% | 13,2% |
| Giới thiệu, chẩn đoán | 6,5% | 6,4% |
| Talkshow | 15,6% | 15,2% |
| Podcast | 8,7% | 8,2% |
| **Tất cả** | **11,1%** | **10,4%** |

Với tiếng Việt nói thường, chép kỹ chỉ hơn một chút. Lợi ích lớn nằm ở từ nước ngoài, xem bảng dưới. Bản chép tay của VietMed cũng có lỗi, nên các số này cao hơn mức sai thật. Cả hai bộ đều chưa có cảnh nhiều người nói chen nhau trong một phòng họp.

**Ghép hai bản.** Hai model sai ở những chỗ khác nhau. Khi hai bản khác nhau ở một cụm tối đa 2 chữ và model chép kỹ chắc dưới 80%, app lấy chữ của bản chép nhanh (`settle` trong `align.ts`). Nhờ vậy lỗi trên 400 câu giảm từ 10,7% còn 10,4%, trên 34 câu nhiều từ nước ngoài giảm từ 8,5% còn 8,0%. Luật được chọn sau khi thử nhiều mức trên chính các câu này, nên mức giảm trên bản ghi khác có thể nhỏ hơn.

### Chọn model

Từng model chạy một mình, chưa ghép. "Gần micro" và "ngồi xa" là 30 câu của FLEURS (935 chữ), phần "ngồi xa" ở đây giả lập nhẹ hơn bảng trên. "Nói tự nhiên" là 40 câu trong 400 câu VietMed (845 chữ). Cột từ nước ngoài đếm trên 34 câu FLEURS khác có nhiều tên riêng và từ tiếng Anh (116 từ).

| Model | Gần micro | Ngồi xa | Nói tự nhiên | Đúng từ nước ngoài | Tốc độ | Giấy phép |
|---|---|---|---|---|---|---|
| VietASR Zipformer int8 (chép nhanh) | 6,8% | 12,6% | 11,8% | 16% | 38 lần | Apache 2.0 |
| Cohere Transcribe 2.0 Nano int8 (chép kỹ) | 6,6% | 10,4% | 10,9% | 53% | 6 đến 11 lần | Apache 2.0 |
| Zipformer-30M của hynt | 7,3% | 12,2% | chưa đo | chưa đo | 45 lần | CC BY-NC-ND, không dùng cho công việc được |
| Qwen3-ASR 0.6B int8 | 11,3% | 30,4% | 18,1% | 41% | 2 đến 3 lần | Apache 2.0 |
| Whisper large-v3-turbo int8 | 9,9% | 23,6% | 56,7% | chưa đo | 2 lần | MIT |

Whisper sai nhiều ở phần nói tự nhiên vì gặp đoạn ngắn thì nó bịa hẳn câu khác, ví dụ "Hãy subscribe cho kênh Ghiền Mì Gõ".

Không đo Gipformer và VietNote-Zipformer: cả hai được công bố là tốt cho tiếng Việt, nhưng giấy phép của model cấm dùng cho mục đích thương mại.

Ghép các đoạn ngắn thành đoạn 28 giây trước khi chép kỹ không giúp đúng hơn (13,4% so với 13,1% trên 6 phút), nên app giữ nguyên bộ cắt câu.

### Thử TinyASR

[TinyASR](https://github.com/dkaraush/tinyasr) (Apache 2.0) đang được thử thay VietASR ở lượt chép nhanh. Model 41 MB, tự viết hoa, chấm câu và cho giờ từng chữ. Tỉ lệ chữ sai, đo qua đúng mã của app:

| Điều kiện | VietASR | TinyASR | VietASR rồi chép kỹ | TinyASR rồi chép kỹ |
|---|---|---|---|---|
| Nói gần micro (18 phút FLEURS) | 8,5% | 6,9% | 6,0% | 5,9% |
| Giả lập ngồi xa (18 phút FLEURS) | 23,1% | 22,8% | 18,6% | 20,7% |

Ở phần ngồi xa, chép kỹ sau TinyASR có số xấu hơn vì TinyASR để trống những đoạn không nghe rõ, và app không chép kỹ đoạn trống. Các đoạn đó khi chép kỹ ra toàn câu vô nghĩa ("Xem hết sức phát triển của xe buýt khi người đứng ở con sông…"), chỉ đúng lác đác vài chữ, nên để trống vẫn hơn.

Chạy một mình trên các bộ khác, cùng cách chấm:

| Bộ thử | VietASR | TinyASR |
|---|---|---|
| Nói tự nhiên, 400 câu VietMed | 11,1% | 13,3% |
| Như trên, không tính chữ thừa thiếu ở hai đầu clip | 6,7% | 6,4% |
| 34 câu nhiều từ nước ngoài | 14,5% | 12,1% |
| Đúng từ nước ngoài (116 từ) | 16% | 29% |

Clip của VietMed bị cắt ngang câu, nên TinyASR hay sai ở chữ đầu và chữ cuối. Bản ghi họp dài thì ít gặp chuyện này. Hai dòng cuối và dòng "không tính hai đầu" đo với mức lọc tiếng nói gốc.

**Mức lọc tiếng nói.** TinyASR chỉ nghe chỗ mà bộ lọc cho là có tiếng người. Hạ mức từ 0,5 xuống 0,15 thì phần ngồi xa giảm từ 24,1% còn 22,8%, phần nói gần đổi từ 6,7% thành 6,9%. Ba loại tiếng ồn không có người nói vẫn không sinh ra chữ nào.

**Tốc độ**, 2 luồng: nhanh gấp 16 lần thời gian nói trên máy đo, gấp 14 lần nếu CPU chỉ có AVX2, gấp 4 lần với CPU rất cũ. VietASR nhanh hơn, 38 đến 57 lần.

**Báo trước tên riêng và từ trong agenda** cho TinyASR giúp quá ít (đúng 29% lên 32% từ nước ngoài). Báo mạnh hơn thì đúng 40% nhưng các chữ khác sai nhiều hơn, nên app không dùng.

Đo trên bản ghi của nhóm: đặt từng cặp `hop-1.wav` (16 kHz, một kênh, 16 bit) và `hop-1.txt` (chép tay) vào `evals/private/ghi-am`, rồi chạy:

```bash
npm run chep-loi -w @rere/desktop
```

```bash
npm run tinyasr -w @rere/desktop
```

```bash
npm run chep-loi -w @rere/evals -- evals/private/ghi-am --ky --show
```

Hai lệnh đầu lấy VietASR (60 MB) và TinyASR (39 MB, cần có Rust để biên dịch), chỉ cần chạy một lần. Lệnh cuối đo TinyASR; thêm `--viet` để đo VietASR. `--ky` đo thêm lượt chép kỹ, dùng model app đã tải khi bật Chép kỹ trong Cài đặt; bỏ đi nếu chưa bật. Đổi file từ điện thoại sang đúng khuôn: `ffmpeg -i hop.m4a -ar 16000 -ac 1 -c:a pcm_s16le hop-1.wav`.

## Đo trên ghi chú thật

Repo này công khai. Đặt ghi chú thật trong `evals/private/`, thư mục này đã được chặn khỏi git, rồi chạy:

```bash
npm run eval -- --model duong/dan/model.gguf --data evals/private/ghi-chu.json --show
```

File có cùng khuôn với `mau-kiem-tra.json`. Mỗi dòng ghi `kind` (loại đúng), `item` (nội dung mục đúng, `moi` nếu là mục mới, `null` nếu không xét) và `who` (người nói hoặc người được giao, nếu có).
