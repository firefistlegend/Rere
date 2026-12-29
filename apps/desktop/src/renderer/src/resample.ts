/** Độ dài nửa cửa sổ lọc, tính bằng số mẫu ở tần số thấp hơn. */
const HALF = 12;
/** Chừa một khoảng để bộ lọc dốc xuống kịp trước tần số giới hạn. */
const PASS = 0.92;

/**
 * Đổi tần số lấy mẫu theo từng mẩu nối tiếp nhau. Lọc bỏ phần cao hơn tần số giới hạn trước, vì nếu chỉ
 * lấy thưa mẫu thì tiếng rít cao sẽ gập xuống đè lên giọng nói.
 */
export class Resampler {
  private readonly kernels: Float32Array[] = [];
  private readonly radius: number;
  private readonly up: number;
  private readonly down: number;
  private held: Float32Array;
  /** Mẫu ra tiếp theo nằm ở `at / up` trong `held`. */
  private at: number;

  constructor(from: number, to: number) {
    const common = gcd(from, to);
    this.up = to / common;
    this.down = from / common;
    const cutoff = Math.min(1, to / from) * PASS;
    this.radius = from === to ? 0 : Math.ceil(HALF / Math.min(1, to / from));
    this.held = new Float32Array(this.radius);
    this.at = this.radius * this.up;
    if (from === to) return;
    for (let phase = 0; phase < this.up; phase += 1) {
      const kernel = new Float32Array(this.radius * 2 + 1);
      let sum = 0;
      for (let tap = 0; tap < kernel.length; tap += 1) {
        const x = tap - this.radius - phase / this.up;
        const window = Math.abs(x) >= this.radius ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / this.radius);
        kernel[tap] = (x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x)) * window;
        sum += kernel[tap]!;
      }
      for (let tap = 0; tap < kernel.length; tap += 1) kernel[tap]! /= sum;
      this.kernels.push(kernel);
    }
  }

  push(input: Float32Array): Float32Array {
    if (this.radius === 0) return input;
    const held = new Float32Array(this.held.length + input.length);
    held.set(this.held);
    held.set(input, this.held.length);
    const out: number[] = [];
    let base = Math.floor(this.at / this.up);
    while (base + this.radius < held.length) {
      const kernel = this.kernels[this.at % this.up]!;
      let value = 0;
      for (let tap = 0; tap < kernel.length; tap += 1) value += kernel[tap]! * held[base - this.radius + tap]!;
      out.push(value);
      this.at += this.down;
      base = Math.floor(this.at / this.up);
    }
    const drop = Math.min(held.length, Math.max(0, base - this.radius));
    this.held = held.slice(drop);
    this.at -= drop * this.up;
    return Float32Array.from(out);
  }

  /** Phần đuôi còn nằm trong bộ lọc. */
  end(): Float32Array {
    return this.push(new Float32Array(this.radius));
  }
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
