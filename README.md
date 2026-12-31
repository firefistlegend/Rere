# Rere

App họp cho máy tính: ghi âm, chép lời tiếng Việt, và giữ mọi câu hỏi và vấn đề trước mắt cho đến khi có câu trả lời được chốt, có next step, hoặc được ghi rõ là chưa giải quyết. Bấm Kết thúc là có bản nháp recap.

Miễn phí hoàn toàn: không cần tài khoản, không có máy chủ, không gọi AI trả phí. Bộ chép lời và AI xếp ghi chú đều là model mã nguồn mở chạy ngay trên máy.

![Màn hình trong buổi họp](docs/man-hinh-hop.png)

## App làm được gì

**Trước buổi họp**
- Ghi context và outcome bắt buộc. Thiếu outcome thì chưa bắt đầu họp được.
- Dán cả agenda một lần: mỗi dòng là một topic, dòng thụt vào là một mục cần chốt.
- Lưu sẵn link và file theo buổi họp hoặc theo topic, bấm một lần là mở.
- App chỉ ra topic chưa có output và file không còn mở được.

**Trong buổi họp**
- Gõ rồi Enter. App tự xếp dòng đó là câu hỏi, vấn đề, câu trả lời (của ai, cho mục nào), next step hay ghi chú.
- Dòng app không chắc nằm ở nhóm "Cần xếp", không bị gắn bừa.
- Chỉ người chủ trì chốt được một mục, kèm danh sách người đồng ý. AI không bao giờ tự chốt.
- App nhắc mục chưa xử lý khi chuyển topic, khi quá giờ topic, khi còn 10 phút và khi kết thúc.
- Thanh nổi nằm trên slide toàn màn hình, vẫn gõ và mở tài liệu được. Phím tắt: `Ctrl/Cmd + Shift + Space`.

**Ghi âm**
- Bấm **Ghi âm** trong buổi họp để thu micro, hoặc thu cả âm thanh của máy khi họp online (Zoom, Teams, Meet). Lần đầu app nhắc xin phép mọi người.
- Đã có file ghi âm từ điện thoại thì bấm **Mở file ghi âm** ở màn hình chính, hoặc thêm vào cuộc họp có sẵn.
- App chép lời tiếng Việt ngay trong lúc ghi, không gửi âm thanh đi đâu.
- **Chép kỹ** (tùy chọn, bật trong Cài đặt): ghi xong thì app nghe lại bằng model lớn hơn rồi thay chữ, đúng hơn nhiều ở từ tiếng Anh và tên nước ngoài, hơn một chút ở tiếng Việt thường.
- **Nghe thấy, chưa ghi**: app liệt kê các quyết định, câu hỏi, vấn đề và việc được giao đã nói ra mà chưa có trong ghi chú. Nghe lại đúng đoạn đó, rồi bấm Ghi vào hoặc Bỏ. App không tự ghi và không tự chốt.

**Sau buổi họp**
- Recap sửa được từng dòng, copy vào chat hoặc email, lưu Word hoặc PDF.
- Tạo buổi tiếp theo với mọi mục chưa chốt và next step chưa xong.

![Đối chiếu lời thoại với ghi chú](docs/man-hinh-ghi-am.png)

### Ký hiệu gõ tắt

| Gõ | Nghĩa |
|---|---|
| `? có tính phí kho không` | Câu hỏi mới |
| `= 300 triệu` | Trả lời mục đang chọn |
| `> @Minh gửi báo giá trước thứ 6` | Next step, người phụ trách và hạn |
| `Lan: 300 triệu, gồm quảng cáo` | Lan nói câu này |

## Cài đặt

Vào tab [Actions](https://github.com/firefistlegend/Rere/actions), mở lần chạy mới nhất có dấu xanh, tải bộ cài ở mục Artifacts (cần đăng nhập GitHub). Khi gắn thẻ `v0.1.0`, bộ cài sẽ nằm ở mục Releases và ai cũng tải được.

Bộ cài chưa được ký bằng chứng thư trả phí nên máy sẽ cảnh báo ở lần mở đầu tiên:

- **Windows**: ở màn hình "Windows protected your PC", bấm **More info** rồi **Run anyway**.
- **macOS**: mở app một lần cho máy báo chặn, vào **System Settings > Privacy & Security**, bấm **Open Anyway**. Khi máy hỏi quyền dùng Keychain, chọn **Always Allow**: đó là nơi giữ khóa mã hóa dữ liệu. Sau mỗi lần cập nhật, máy có thể hỏi lại.

## Ghi âm và chép lời: giới hạn cần biết

- **Lời thoại có lỗi.** Trên mẫu gọi điện, khám bệnh, talkshow và podcast, bản chép nhanh sai khoảng 11% số chữ; giả lập người ngồi xa trong phòng ồn thì sai khoảng 23%. Chưa đo cảnh nhiều người nói chen nhau, có thể sai nhiều hơn. Luôn nghe lại trước khi ghi một con số hay một cái tên. Số liệu đầy đủ ở [evals/README.md](evals/README.md).
- **Bản này đang thử bộ chép nhanh mới, TinyASR.** Nó tự viết hoa, chấm câu và đúng hơn VietASR (bộ cũ) khi nói gần micro. Chỗ không nghe rõ thì để trống thay vì đoán. Đổi lại bộ cũ ở Cài đặt, mục Chép lời trong lúc họp. TinyASR không chạy được trên máy nào thì app tự dùng VietASR và báo trong Cài đặt. Các con số ở trên và ở dưới là của VietASR; so sánh hai bộ ở [evals/README.md](evals/README.md#thử-tinyasr).
- **Bản chép nhanh gần như không viết đúng từ tiếng Anh** (16% trên mẫu thử). Họp hay dùng tiếng Anh thì nên bật **Chép kỹ** trong Cài đặt: đúng khoảng một nửa số từ nước ngoài. Với tiếng Việt thường thì chỉ hơn một chút: sai khoảng 10% khi nói chuyện, 19% khi ngồi xa. Cần tải 516 MB, máy từ 8 GB RAM, và khoảng 7 đến 15 phút cho mỗi giờ ghi. Trên Mac cần macOS 13.4 trở lên. Model này có khi bỏ dấu chấm cuối câu.
- **Không biết ai đang nói.** App chỉ nhận ra người khi tên họ được nói trong câu.
- **"Nghe thấy, chưa ghi" dựa vào quy tắc**, bắt các cách nói quen như "chốt là", "gửi trước thứ sáu", "đang thiếu". Ý nói vòng vo có thể bị bỏ sót; toàn bộ lời thoại vẫn xem lại được.
- **Thu âm thanh của máy** mới được thử trên Linux, chưa được thử trên Windows và macOS. macOS cần bản 14.2 trở lên và sẽ hỏi quyền. Hãy ghi thử một phút trước buổi họp quan trọng.
- Mỗi giờ ghi tốn khoảng 115 MB. App chưa tự xóa bản ghi cũ; xóa từng bản ở mục Ghi âm của cuộc họp, vẫn giữ được lời thoại.
- App bị tắt đột ngột thì phần đã ghi vẫn còn, mở lại là app chép lời nốt.

## AI trên máy

App dùng được ngay bằng ký hiệu tắt và quy tắc. Để app tự hiểu câu gõ tự nhiên, vào **Cài đặt** và tải một model. Tải xong thì không cần mạng nữa.

| Model | Tải về | RAM máy | Đúng loại | Đúng mục | Đúng người | Thời gian mỗi dòng trên máy đo |
|---|---|---|---|---|---|---|
| Gemma 4 E2B | 3,1 GB | từ 8 GB | 87% | 80% | 100% | 2,5 giây |
| Gemma 4 E4B | 5,0 GB | từ 16 GB | 93% | 93% | 100% | 4,7 giây |
| Qwen3.5 4B | 2,7 GB | từ 8 GB | 93% | 98% | 100% | 6,1 giây |
| Không dùng AI | 0 | máy nào cũng được | 67% | 46% | 94% | tức thì |

App gợi ý Gemma 4 E4B cho máy 16 GB và Gemma 4 E2B cho máy 8 GB. Máy dưới 8 GB nên dùng ký hiệu tắt. Bản E2B chưa đạt mức mong muốn (loại 90%, mục 85%), nên hãy để ý nhãn app gắn cho từng dòng.

**Tốc độ tùy máy rất nhiều.** Với Gemma 4 E2B, máy Windows AMD 2 nhân mất khoảng 2,5 giây mỗi dòng, còn máy ảo macOS Intel mất 8 đến 10 giây. Dòng nào quá 10 giây thì app đưa vào "Cần xếp". App chưa được thử trên máy Mac thật. Nếu nhiều dòng rơi vào "Cần xếp", hãy đổi sang model nhẹ hơn hoặc tắt AI và dùng ký hiệu tắt.

Độ đúng ở trên là kết quả trên bộ câu tự soạn, không phải ghi chú họp thật, nên chỉ dùng để so các model với nhau. Cách đo và cách thử trên ghi chú của nhóm: [evals/README.md](evals/README.md).

## Dữ liệu nằm ở đâu

- Mọi thứ nằm trên máy. App chỉ dùng mạng khi bạn bấm tải model.
- Ghi chú và recap được mã hóa trên đĩa, khóa do Keychain (macOS) hoặc DPAPI (Windows) giữ. File đính kèm và âm thanh nằm trong kho của app và **không** mã hóa. Xóa cuộc họp là xóa luôn âm thanh.
- Khóa gắn với tài khoản trên máy đó. Cài lại hệ điều hành là mất khóa, nên hãy dùng **Cài đặt > Sao lưu ra thư mục** trước. App nhắc khi có cuộc họp quá một tuần chưa được sao lưu. Bản sao lưu không mã hóa.

## Chưa có

- App điện thoại và đồng bộ với máy tính thuộc giai đoạn sau. Trong lúc chờ, ghi bằng app ghi âm có sẵn của điện thoại rồi mở file trên máy tính.
- Phân biệt giọng từng người.
- App chưa tự cập nhật; bản mới cần tải và cài lại.

## Dành cho người phát triển

Cần Node.js 22.12 trở lên, Git, và [Rust](https://rustup.rs) để biên dịch TinyASR trong lần chạy đầu.

```bash
npm install
npm run dev
```

| Lệnh | Việc |
|---|---|
| `npm test` | Kiểm thử phần lõi, AI và kho dữ liệu |
| `npm run typecheck` | Kiểm tra kiểu |
| `npm run build && npm run test:app` | Chạy app thật qua một cuộc họp trọn vẹn |
| `npm run build && npm run test:ghi-am` | Ghi âm bằng micro giả, chép lời, đối chiếu, khôi phục khi app bị tắt |
| `npm run build && npm run test:tieng-may` | Thu tiếng phát ra loa của máy, cần máy có thiết bị âm thanh |
| `npm run build && npm run test:ai` | Như trên với AI thật, tải 3,1 GB |
| `npm run build && npm run test:chep-ky` | Lượt chép kỹ với model thật, tải 516 MB |
| `npm run dist` | Đóng gói cho hệ điều hành đang dùng |

| Thư mục | Nội dung |
|---|---|
| `packages/core` | Dữ liệu cuộc họp, trạng thái mục, quy tắc nhắc, recap. Không phụ thuộc giao diện |
| `packages/ai` | Xếp dòng bằng quy tắc và model, tải model, tìm ý nghe thấy mà chưa ghi |
| `apps/desktop` | App Electron cho Windows và macOS |
| `evals` | Bộ câu mẫu và công cụ đo AI |

Linux chỉ dùng để phát triển. AI trong app không chạy trên Linux, vì Electron ở đó thay bộ cấp bộ nhớ của hệ thống và không cho cấp vùng nhớ cỡ GB; `npm run eval` chạy bằng Node nên không bị.

Giấy phép của các thành phần bên thứ ba: [THIRD-PARTY.md](THIRD-PARTY.md).
