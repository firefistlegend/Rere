import { RATE } from './wav.ts';

/** Một đoạn âm thanh đưa cho model nghe trong một lần. */
export interface Chunk {
  startMs: number;
  samples: Float32Array;
}

export interface Said {
  startMs: number;
  endMs: number;
  text: string;
}

const FRAME = RATE / 50;
const seconds = (value: number) => value * 50;
/** Có một quãng nghỉ rõ sau chừng này thì cắt luôn, để lời thoại hiện ra sớm. */
const EARLY = seconds(3);
const PAUSE = seconds(0.8);
/** Quãng nghỉ phải nhỏ hơn chừng này phần năng lượng của lúc nói to nhất trong đoạn. */
const PAUSE_LEVEL = 0.06;
/** Không có quãng nghỉ rõ thì cắt ở chỗ yên nhất giữa hai mốc này. */
const FROM = seconds(6);
const TO = seconds(14);
const SMOOTH = 12;
/** Hoàn toàn im lặng, ví dụ micro bị tắt: khỏi phải nghe. */
const DEAD_SILENCE = 1e-9;

/**
 * Cắt âm thanh thành từng đoạn vừa sức model. Mọi mẫu âm thanh đều nằm trong đúng một đoạn: không tự quyết định
 * chỗ nào là "không có tiếng nói", vì người ngồi xa micro nói nhỏ sẽ bị bỏ mất.
 */
export class Cutter {
  private samples: Float32Array[] = [];
  private pending = new Float32Array(0);
  private energy: number[] = [];
  private startFrame: number;
  private loudest = 0;
  private quietFrames = 0;

  constructor(startMs = 0) {
    this.startFrame = Math.round((startMs / 1000) * 50);
  }

  push(input: Float32Array): Chunk[] {
    const joined = new Float32Array(this.pending.length + input.length);
    joined.set(this.pending);
    joined.set(input, this.pending.length);
    const chunks: Chunk[] = [];
    let at = 0;
    for (; at + FRAME <= joined.length; at += FRAME) {
      const cut = this.frame(joined.slice(at, at + FRAME));
      if (cut !== null) chunks.push(...this.take(cut));
    }
    this.pending = joined.slice(at);
    return chunks;
  }

  end(): Chunk[] {
    if (this.pending.length > 0) {
      const last = new Float32Array(FRAME);
      last.set(this.pending);
      this.pending = new Float32Array(0);
      this.samples.push(last);
      this.energy.push(power(last));
    }
    return this.take(this.samples.length);
  }

  /** Nhận một khung 20 ms. Trả về vị trí cần cắt, nếu đã tới lúc. */
  private frame(samples: Float32Array): number | null {
    this.samples.push(samples);
    this.energy.push(power(samples));
    const count = this.energy.length;
    this.loudest = Math.max(this.loudest, mean(this.energy, count - SMOOTH * 2, count));
    const quiet = this.energy[count - 1]! < this.loudest * PAUSE_LEVEL;
    this.quietFrames = quiet ? this.quietFrames + 1 : 0;
    if (count >= EARLY && this.quietFrames >= PAUSE) return count - Math.floor(PAUSE / 2);
    if (count < TO) return null;
    let best = FROM;
    let lowest = Infinity;
    for (let index = FROM; index < TO; index += 1) {
      const level = mean(this.energy, index - SMOOTH, index + SMOOTH + 1);
      if (level < lowest) {
        lowest = level;
        best = index;
      }
    }
    return best;
  }

  private take(cut: number): Chunk[] {
    const frames = this.samples.splice(0, cut);
    const energy = this.energy.splice(0, cut);
    const startMs = this.startFrame * 20;
    this.startFrame += frames.length;
    this.quietFrames = 0;
    this.loudest = 0;
    for (let index = 1; index <= this.energy.length; index += 1) this.loudest = Math.max(this.loudest, mean(this.energy, index - SMOOTH * 2, index));
    if (energy.every((level) => level < DEAD_SILENCE)) return [];
    const samples = new Float32Array(frames.length * FRAME);
    frames.forEach((frame, index) => samples.set(frame, index * FRAME));
    return [{ startMs, samples }];
  }
}

function power(samples: Float32Array): number {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return sum / samples.length;
}

function mean(values: readonly number[], from: number, to: number): number {
  const start = Math.max(0, from);
  const end = Math.min(values.length, to);
  let sum = 0;
  for (let index = start; index < end; index += 1) sum += values[index]!;
  return end > start ? sum / (end - start) : 0;
}

/** Khoảng cách giữa hai chữ, tính bằng giây, đủ để coi là hai câu. */
const SENTENCE_GAP = 1.1;
/** Câu dài hơn chừng này chữ thì tách thêm ở chỗ ngập ngừng lâu nhất. */
const LONG = 28;
const LONG_GAP = 0.45;
const SHORTEST = 7;
/** Model báo lúc bắt đầu của từng chữ; chữ cuối được tính kéo dài thêm chừng này. */
const LAST_WORD = 0.4;
const USUAL_GAP = 0.3;

/** Chia kết quả của một đoạn thành từng câu, theo quãng nghỉ giữa các chữ. */
export function sentences(chunk: Pick<Chunk, 'startMs'>, tokens: readonly string[], timestamps: readonly number[]): Said[] {
  const words: { text: string; at: number }[] = [];
  tokens.forEach((token, index) => {
    if (words.length === 0 || /^[\s▁]/u.test(token)) words.push({ text: token.replace(/^[\s▁]+/u, ''), at: timestamps[index] ?? 0 });
    else words.at(-1)!.text += token;
  });
  // Model hay báo chữ đầu tiên ngay từ lúc đoạn còn đang lặng, cách xa chữ thứ hai dù hai chữ đọc liền nhau.
  if (words.length > 1 && words[1]!.at - words[0]!.at > LONG_GAP) words[0]!.at = words[1]!.at - USUAL_GAP;
  const gap = (index: number) => words[index]!.at - words[index - 1]!.at;
  const split = (from: number, to: number): [number, number][] => {
    let best = -1;
    for (let index = from + 1; index < to; index += 1) {
      const sentence = gap(index) >= SENTENCE_GAP;
      const breath = to - from > LONG && gap(index) >= LONG_GAP && index - from >= SHORTEST && to - index >= SHORTEST;
      if ((sentence || breath) && (best < 0 || gap(index) > gap(best))) best = index;
    }
    return best < 0 ? [[from, to]] : [...split(from, best), ...split(best, to)];
  };
  if (words.length === 0) return [];
  return split(0, words.length).map(([from, to]) => ({
    startMs: chunk.startMs + Math.round(words[from]!.at * 1000),
    endMs: chunk.startMs + Math.round((words[to - 1]!.at + LAST_WORD) * 1000),
    text: words.slice(from, to).map((word) => word.text).filter(Boolean).join(' '),
  }));
}
