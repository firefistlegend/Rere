import { RATE } from './wav.ts';

/**
 * Đổi âm thanh thành ảnh phổ mel, đúng cách model Cohere Transcribe được dạy (kiểu NeMo).
 * Kết quả đã so với thư viện kaldi-native-fbank mà sherpa-onnx dùng; xem test/unit/mel.test.ts.
 */
export const BANDS = 128;
const HOP = RATE / 100;
const WINDOW = 400;
const SIZE = 512;
const BINS = SIZE / 2 + 1;
const PREEMPHASIS = 0.97;
const GUARD = 2 ** -24;

const hann = Float64Array.from({ length: SIZE }, (_, index) => {
  const at = index - (SIZE - WINDOW) / 2;
  return at < 0 || at >= WINDOW ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * at) / (WINDOW - 1));
});
const cos = Float64Array.from({ length: SIZE / 2 }, (_, index) => Math.cos((2 * Math.PI * index) / SIZE));
const sin = Float64Array.from({ length: SIZE / 2 }, (_, index) => -Math.sin((2 * Math.PI * index) / SIZE));
const reversed = Uint16Array.from({ length: SIZE }, (_, index) => {
  let out = 0;
  for (let bit = 1; bit < SIZE; bit <<= 1) out = (out << 1) | (index & bit ? 1 : 0);
  return out;
});
const filters = buildFilters();

/** Ảnh phổ theo thứ tự [dải mel][khung 10 ms], đã chuẩn hóa từng dải. */
export function melSpectrogram(samples: Float32Array): { data: Float32Array; frames: number } {
  const frames = Math.floor(samples.length / HOP);
  const data = new Float32Array(BANDS * frames);
  const real = new Float64Array(SIZE);
  const imaginary = new Float64Array(SIZE);
  const power = new Float64Array(BINS);
  for (let frame = 0; frame < frames; frame += 1) {
    const start = frame * HOP - SIZE / 2;
    for (let index = 0; index < SIZE; index += 1) {
      const at = start + index;
      const value = at < 0 || at >= samples.length ? 0 : samples[at]! - (at > 0 ? PREEMPHASIS * samples[at - 1]! : 0);
      real[reversed[index]!] = value * hann[index]!;
    }
    imaginary.fill(0);
    transform(real, imaginary);
    for (let bin = 0; bin < BINS; bin += 1) power[bin] = real[bin]! ** 2 + imaginary[bin]! ** 2;
    for (let band = 0; band < BANDS; band += 1) {
      const { from, weights } = filters[band]!;
      let sum = 0;
      for (let index = 0; index < weights.length; index += 1) sum += weights[index]! * power[from + index]!;
      data[band * frames + frame] = Math.log(sum + GUARD);
    }
  }
  for (let band = 0; band < BANDS; band += 1) normalize(data.subarray(band * frames, (band + 1) * frames));
  return { data, frames };
}

function normalize(row: Float32Array): void {
  let sum = 0;
  for (const value of row) sum += value;
  const mean = sum / row.length;
  let spread = 0;
  for (const value of row) spread += (value - mean) ** 2;
  const deviation = Math.sqrt(spread / Math.max(1, row.length - 1)) + 1e-5;
  for (let index = 0; index < row.length; index += 1) row[index] = (row[index]! - mean) / deviation;
}

/** Biến đổi Fourier nhanh tại chỗ; đầu vào đã được xếp theo thứ tự đảo bit. */
function transform(real: Float64Array, imaginary: Float64Array): void {
  for (let half = 1; half < SIZE; half *= 2) {
    const stride = SIZE / (half * 2);
    for (let start = 0; start < SIZE; start += half * 2) {
      for (let index = 0; index < half; index += 1) {
        const a = start + index;
        const b = a + half;
        const wr = cos[index * stride]!;
        const wi = sin[index * stride]!;
        const re = real[b]! * wr - imaginary[b]! * wi;
        const im = real[b]! * wi + imaginary[b]! * wr;
        real[b] = real[a]! - re;
        imaginary[b] = imaginary[a]! - im;
        real[a]! += re;
        imaginary[a]! += im;
      }
    }
  }
}

/** Bộ lọc tam giác theo thang mel của Slaney, như librosa. */
function buildFilters(): { from: number; weights: Float64Array }[] {
  const step = Math.log(6.4) / 27;
  const toHz = (mel: number) => (mel < 15 ? (mel * 200) / 3 : 1000 * Math.exp(step * (mel - 15)));
  const top = 15 + Math.log(RATE / 2 / 1000) / step;
  const edge = (index: number) => toHz((top * index) / (BANDS + 1));
  return Array.from({ length: BANDS }, (_, band) => {
    const [left, center, right] = [edge(band), edge(band + 1), edge(band + 2)];
    const weights = Array.from({ length: BINS }, (_, bin) => {
      const hz = (bin * RATE) / SIZE;
      return (Math.max(0, Math.min((hz - left) / (center - left), (right - hz) / (right - center))) * 2) / (right - left);
    });
    const from = Math.max(0, weights.findIndex((weight) => weight > 0));
    return { from, weights: Float64Array.from(weights.slice(from, weights.findLastIndex((weight) => weight > 0) + 1)) };
  });
}
