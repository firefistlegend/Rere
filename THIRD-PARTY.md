# Thành phần bên thứ ba

App gồm hoặc có thể tải các thành phần sau. Tất cả đều cho phép dùng và phân phối miễn phí, kể cả trong thương mại, với điều kiện giữ thông báo bản quyền.

| Thành phần | Việc | Giấy phép |
|---|---|---|
| [Electron](https://github.com/electron/electron) | Khung app, gồm Chromium và Node.js | MIT; danh sách của Chromium nằm trong `LICENSES.chromium.html` đi kèm app |
| [React](https://github.com/facebook/react) | Giao diện | MIT |
| [node-llama-cpp](https://github.com/withcatai/node-llama-cpp), [llama.cpp](https://github.com/ggml-org/llama.cpp) | Chạy model trên máy | MIT |
| [better-sqlite3-multiple-ciphers](https://github.com/m4heshd/better-sqlite3-multiple-ciphers) | Kho dữ liệu mã hóa | MIT |
| [docx](https://github.com/dolanmiu/docx) | Lưu file Word | MIT |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Chạy bộ chép lời trên máy | Apache 2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Đi kèm sherpa-onnx, và chạy lượt chép kỹ | MIT |
| [VietASR Zipformer](https://github.com/zzasdf/VietASR), bản int8 của [k2-fsa](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) | Model chép lời tiếng Việt, đi kèm app | Apache 2.0 |
| [TinyASR](https://github.com/dkaraush/tinyasr), bản `c2e03f2` | Chép lời trong lúc họp (đang thử): thư viện và model tiếng Việt, đi kèm app. Mức lọc tiếng nói trong file model đã được đổi, xem `apps/desktop/scripts/tzf.ts`. Model được huấn luyện chủ yếu trên [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (CC BY 3.0) | Apache 2.0 |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Phân biệt tiếng nói với tiếng ồn cho TinyASR, đi kèm app | MIT |
| [napi-rs](https://github.com/napi-rs/napi-rs) | Nối TinyASR với app | MIT |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | Đọc file ghi âm m4a, mp3, wav… | MPL 2.0, dùng nguyên bản; mã nguồn ở link bên trái |
| [Be Vietnam Pro](https://github.com/bettergui/BeVietnamPro) | Phông chữ | SIL OFL 1.1 |

Các model sau không đi kèm app. App tải về khi người dùng chọn:

| Model | Nguồn gốc | Giấy phép |
|---|---|---|
| Gemma 4 E2B, Gemma 4 E4B | Google | [Apache 2.0](https://ai.google.dev/gemma/docs/gemma_4_license) |
| Qwen3.5 4B | Alibaba Cloud | [Apache 2.0](https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE) |
| Cohere Transcribe 2.0 Nano (chép kỹ), bản int8 của [k2-fsa](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) | Cohere Labs | [Apache 2.0](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) |

Đoạn họp mẫu dùng khi kiểm thử (`apps/desktop/test/am-thanh`) là giọng máy đọc, tạo bằng [Piper](https://github.com/OHF-Voice/piper1-gpl) với giọng `vi_VN-vais1000-medium`; dữ liệu giọng [VAIS-1000](https://ieee-dataport.org/documents/vais-1000-vietnamese-speech-synthesis-corpus) theo CC BY 4.0. Đoạn này không nằm trong app.

Giấy phép đầy đủ của từng thư viện nằm trong thư mục của thư viện đó trong `node_modules`.
