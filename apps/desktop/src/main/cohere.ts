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

/** Một đoạn vừa nghe. `sure` cho biết model chắc tới đâu, từ 0 đến 1, với từng chữ của `text` (tách theo dấu cách). */
export interface Heard {
  text: string;
  sure: number[];
}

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
  async hear(samples: Float32Array): Promise<Heard | null> {
    const { data, frames } = melSpectrogram(samples);
    const heard = await this.encoder.run({ mel: new ort.Tensor('float32', data, [1, BANDS, frames]) });
    const end = this.pieces.indexOf(END);
    const size = CACHE.reduce((product, side) => product * side, 1);
    let keys: ort.Tensor = new ort.Tensor('float32', new Float32Array(size), CACHE);
    let values: ort.Tensor = new ort.Tensor('float32', new Float32Array(size), CACHE);
    let next = PROMPT.map((piece) => this.pieces.indexOf(piece));
    let offset = 0;
    const said: Piece[] = [];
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
      if (piece.id === end) return this.spell(said);
      said.push(piece);
      next = [piece.id];
    }
    return null;
  }

  /** Ghép các mảnh thành chữ. Ký tự hiếm được model tách thành từng byte dạng `<0xE1>`. */
  private spell(said: readonly Piece[]): Heard {
    const words: { bytes: Buffer[]; sure: number }[] = [];
    for (const { id, chance } of said) {
      const piece = this.pieces[id] ?? '';
      if (piece.startsWith('<|')) continue;
      const byte = /^<0x([0-9A-F]{2})>$/i.exec(piece);
      const parts = byte ? [Buffer.from(byte[1]!, 'hex')] : piece.split('▁').map((part) => Buffer.from(part));
      parts.forEach((part, index) => {
        if (index > 0 || words.length === 0) words.push({ bytes: [], sure: 1 });
        const word = words.at(-1)!;
        word.bytes.push(part);
        // Dấu câu đặt chỗ nào không nói lên chữ nghe đúng hay sai.
        if (byte || /[\p{L}\p{N}]/u.test(part.toString('utf8'))) word.sure = Math.min(word.sure, chance);
      });
    }
    const spelled = words.map(({ bytes, sure }) => ({ word: Buffer.concat(bytes).toString('utf8').trim(), sure })).filter(({ word }) => word);
    return { text: spelled.map(({ word }) => word).join(' '), sure: spelled.map(({ sure }) => sure) };
  }
}

interface Piece {
  id: number;
  chance: number;
}

/** Mảnh chữ có điểm cao nhất ở vị trí cuối, và xác suất của nó. */
function likeliest(logits: Float32Array, size: number): Piece {
  const start = logits.length - size;
  let id = 0;
  for (let index = 1; index < size; index += 1) if (logits[start + index]! > logits[start + id]!) id = index;
  const top = logits[start + id]!;
  let total = 0;
  for (let index = 0; index < size; index += 1) total += Math.exp(logits[start + index]! - top);
  return { id, chance: 1 / total };
}
