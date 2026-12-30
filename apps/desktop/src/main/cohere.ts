import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ort from 'onnxruntime-node';
import { BANDS, melSpectrogram } from './mel.ts';

/** Kích thước bộ nhớ của phần giải mã: 4 tầng, 4 đầu, tối đa 1024 mảnh chữ, mỗi mảnh 128 số. */
const CACHE = [4, 1, 4, 1024, 128];
const PROMPT = ['▁', '<|startofcontext|>', '<|startoftranscript|>', '<|pnc|>', '<|verbatim|>', '<|vi|>'];
const END = '<|endoftext|>';
/** Người nói nhanh mấy cũng không quá chừng này mảnh chữ mỗi giây. Vượt là model đang lặp vô nghĩa. */
const PIECES_PER_SECOND = 12;

/** Chép lời bằng Cohere Transcribe 2.0 Nano: chữ có dấu câu, viết hoa, số và từ tiếng Anh. Mỗi lần nghe một đoạn dưới 35 giây. */
export class Cohere {
  private constructor(
    private readonly encoder: ort.InferenceSession,
    private readonly decoder: ort.InferenceSession,
    private readonly pieces: readonly string[],
  ) {}

  static async open(dir: string, threads: number): Promise<Cohere> {
    const options: ort.InferenceSession.SessionOptions = { intraOpNumThreads: threads, logSeverityLevel: 3 };
    const pieces: string[] = [];
    for (const line of readFileSync(join(dir, 'tokens.txt'), 'utf8').split('\n')) {
      const space = line.lastIndexOf(' ');
      if (space > 0) pieces[Number(line.slice(space + 1))] = line.slice(0, space);
    }
    const encoder = await ort.InferenceSession.create(join(dir, 'encoder.onnx'), options);
    const decoder = await ort.InferenceSession.create(join(dir, 'decoder.onnx'), options);
    return new Cohere(encoder, decoder, pieces);
  }

  /** Trả về null khi model không tự dừng được, tức là đang bịa hoặc lặp chữ. */
  async hear(samples: Float32Array): Promise<string | null> {
    const { data, frames } = melSpectrogram(samples);
    const heard = await this.encoder.run({ mel: new ort.Tensor('float32', data, [1, BANDS, frames]) });
    const end = this.pieces.indexOf(END);
    const size = CACHE.reduce((product, side) => product * side, 1);
    let keys: ort.Tensor = new ort.Tensor('float32', new Float32Array(size), CACHE);
    let values: ort.Tensor = new ort.Tensor('float32', new Float32Array(size), CACHE);
    let next = PROMPT.map((piece) => this.pieces.indexOf(piece));
    let offset = 0;
    const said: number[] = [];
    const most = Math.max(32, Math.floor((frames / 100) * PIECES_PER_SECOND));
    while (said.length < most) {
      const out = await this.decoder.run({
        tokens: new ort.Tensor('int64', BigInt64Array.from(next, BigInt), [1, next.length]),
        in_n_layer_self_k_cache: keys,
        in_n_layer_self_v_cache: values,
        n_layer_cross_k: heard.n_layer_cross_k!,
        n_layer_cross_v: heard.n_layer_cross_v!,
        offset: new ort.Tensor('int64', [BigInt(offset)], []),
      });
      keys = out.out_n_layer_self_k_cache!;
      values = out.out_n_layer_self_v_cache!;
      offset += next.length;
      const piece = likeliest(out.logits!.data as Float32Array, this.pieces.length);
      if (piece === end) return this.spell(said);
      said.push(piece);
      next = [piece];
    }
    return null;
  }

  /** Ghép các mảnh thành chữ. Ký tự hiếm được model tách thành từng byte dạng `<0xE1>`. */
  private spell(said: readonly number[]): string {
    const parts = said.map((id) => {
      const piece = this.pieces[id] ?? '';
      const byte = /^<0x([0-9A-F]{2})>$/i.exec(piece);
      return byte ? Buffer.from(byte[1]!, 'hex') : Buffer.from(piece.startsWith('<|') ? '' : piece);
    });
    return Buffer.concat(parts).toString('utf8').replaceAll('▁', ' ').replace(/\s+/g, ' ').trim();
  }
}

/** Mảnh chữ có điểm cao nhất ở vị trí cuối. */
function likeliest(logits: Float32Array, size: number): number {
  const start = logits.length - size;
  let best = 0;
  for (let index = 1; index < size; index += 1) if (logits[start + index]! > logits[start + best]!) best = index;
  return best;
}
