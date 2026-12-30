/** Model mã nguồn mở app có thể tải. Mã sha256 và dung lượng lấy từ Docker Hub, kiểm lại sau khi tải. */
export interface ModelInfo {
  id: string;
  name: string;
  /** Repo và tầng dữ liệu trên Docker Hub (danh mục model của Docker). */
  repo: string;
  sha256: string;
  bytes: number;
  license: string;
  licenseUrl: string;
  /** Một câu để người dùng chọn. */
  note: string;
  /** RAM tối thiểu của máy, tính bằng GB. */
  minRamGb: number;
}

const GEMMA = { license: 'Apache 2.0', licenseUrl: 'https://ai.google.dev/gemma/docs/gemma_4_license' };

/** Hai bản cuối là bản app gợi ý theo RAM; xem kết quả đo trong evals/README.md. Bản lượng tử hóa Q4_K_M, do Unsloth nén từ bản gốc và Docker lưu trên Docker Hub. */
export const MODELS: readonly ModelInfo[] = [
  {
    id: 'qwen-3.5-4b',
    name: 'Qwen3.5 4B',
    note: 'Xếp đúng nhất trong bộ thử, nhưng chậm nếu máy không có GPU',
    repo: 'ai/qwen3.5',
    sha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
    bytes: 2_740_937_888,
    license: 'Apache 2.0',
    licenseUrl: 'https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE',
    minRamGb: 8,
  },
  {
    id: 'gemma-4-e2b',
    name: 'Gemma 4 E2B',
    repo: 'ai/gemma4',
    sha256: '740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8',
    bytes: 3_106_738_272,
    ...GEMMA,
    note: 'Nhanh và nhẹ, nhưng xếp nhầm mục nhiều hơn',
    minRamGb: 8,
  },
  {
    id: 'gemma-4-e4b',
    name: 'Gemma 4 E4B',
    repo: 'ai/gemma4',
    sha256: '85a896a047553e842f25297ee5b031d64ff30147d9c4af17b1e4b394cd1fab87',
    bytes: 4_977_171_584,
    ...GEMMA,
    note: 'Xếp đúng hơn, mỗi dòng chờ lâu hơn vài giây',
    minRamGb: 16,
  },
];

/** Model hợp với máy, hoặc null khi máy quá ít RAM để chạy AI. Máy 16 GB thường báo hơi dưới 16. */
export function recommendModel(ramGb: number): ModelInfo | null {
  return MODELS.findLast((model) => ramGb + 1 >= model.minRamGb) ?? null;
}

/**
 * Model cho lượt chép kỹ: nghe lại bản ghi sau cuộc họp. Bản int8 do k2-fsa đổi từ bản gốc của Cohere Labs.
 * Kết quả đo so với bộ chép lời đi kèm app nằm trong evals/README.md.
 */
export const FINE_SPEECH = {
  name: 'Cohere Transcribe 2.0 Nano',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-cohere-transcribe-2.0-nano-int8.tar.bz2',
  sha256: '9ebcb7a6e2717f685111d515e39e872bc54e9c2bd45c2b16a52e8b619b9cafb3',
  bytes: 515_904_224,
  /** Dung lượng sau khi giải nén. */
  diskBytes: 954_701_982,
  license: 'Apache 2.0',
  licenseUrl: 'https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano',
  minRamGb: 8,
} as const;
