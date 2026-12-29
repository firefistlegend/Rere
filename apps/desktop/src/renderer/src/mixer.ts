export const RATE = 16_000;
/** Mỗi mẩu ghi xuống đĩa dài nửa giây. */
export const CHUNK = RATE / 2;
/** Lệch ít hơn chừng này so với mốc giờ thì coi như liền mạch, vì mốc giờ của hệ điều hành hay rung vài mili giây. */
const SLACK = RATE / 10;

export interface Mixed {
  pcm: Int16Array<ArrayBuffer>;
  /** Độ to nhất trong mẩu, 0 đến 1. */
  peak: number;
}

const samplesAt = (ms: number) => Math.round((ms * RATE) / 1000);

/**
 * Trộn một hay nhiều đường tiếng thành một, theo mốc giờ của từng đường: đường nào hụt thì chỗ hụt là khoảng lặng,
 * các câu sau vẫn đúng giờ. Mọi đường đều là 16 kHz, một kênh; mốc giờ tính bằng mili giây từ lúc bắt đầu ghi.
 */
export class Mixer {
  private buffer = new Float32Array(RATE * 4);
  /** Vị trí của mẫu đầu tiên trong `buffer`. */
  private base = 0;
  /** Mỗi đường đã có tiếng tới đâu. */
  private readonly heads: number[];

  constructor(sources: number) {
    this.heads = Array.from({ length: sources }, () => 0);
  }

  /** Đã đưa ra được bao nhiêu mili giây. */
  get takenMs(): number {
    return (this.base * 1000) / RATE;
  }

  /** Đường này đang chậm bao nhiêu so với mốc giờ `ms`. */
  behindMs(source: number, ms: number): number {
    return ms - (this.heads[source]! * 1000) / RATE;
  }

  push(source: number, samples: Float32Array, atMs: number): void {
    const head = this.heads[source]!;
    const drift = samplesAt(atMs) - head;
    const start = Math.max(Math.abs(drift) > SLACK ? head + drift : head, 0);
    // Phần nằm trước `head` đã có tiếng rồi, hoặc đã được ghi là khoảng lặng.
    const skip = Math.max(0, head - start);
    this.reserve(start + samples.length);
    for (let index = skip; index < samples.length; index += 1) this.buffer[start + index - this.base]! += samples[index]!;
    this.heads[source] = Math.max(head, start + samples.length);
  }

  /** Đường này không gửi gì: coi như im lặng tới mốc giờ `ms`. */
  silence(source: number, ms: number): void {
    this.heads[source] = Math.max(this.heads[source]!, samplesAt(ms));
    this.reserve(this.heads[source]!);
  }

  /** Các mẩu mà mọi đường đều đã có đủ tiếng. */
  take(): Mixed[] {
    const chunks: Mixed[] = [];
    while (Math.min(...this.heads) - this.base >= CHUNK) chunks.push(this.cut(CHUNK));
    return chunks;
  }

  /** Dừng ghi: lấy nốt phần còn lại. */
  end(): Mixed[] {
    const last = Math.max(...this.heads);
    this.heads.fill(last);
    const chunks = this.take();
    return last > this.base ? [...chunks, this.cut(last - this.base)] : chunks;
  }

  private cut(length: number): Mixed {
    const pcm = new Int16Array(length);
    let peak = 0;
    for (let index = 0; index < length; index += 1) {
      const value = Math.max(-1, Math.min(1, this.buffer[index]!));
      peak = Math.max(peak, Math.abs(value));
      pcm[index] = Math.round(value * 32_767);
    }
    this.buffer.copyWithin(0, length);
    this.buffer.fill(0, this.buffer.length - length);
    this.base += length;
    return { pcm, peak };
  }

  private reserve(end: number): void {
    if (end - this.base <= this.buffer.length) return;
    const larger = new Float32Array(Math.max(end - this.base, this.buffer.length * 2));
    larger.set(this.buffer);
    this.buffer = larger;
  }
}
