import { expect, it } from 'vitest';
import { melSpectrogram } from '../../src/main/mel.ts';

/** Giá trị mẫu lấy từ kaldi-native-fbank 1.24.0 (OnlineNemoFbank, 128 dải), thư viện mà sherpa-onnx dùng cho model này. */
const BANDS = [0, 1, 10, 40, 64, 90, 127];
const FRAMES = [0, 1, 25, 50, 75, 99];
const EXPECTED = [
  [3.896, 1.6707, -0.3934, -0.4741, -0.473, 2.2041],
  [3.7889, 1.5999, -0.4437, -0.4862, -0.4875, 2.1859],
  [2.4787, 2.7044, -0.5041, -0.6312, -0.6369, 1.3525],
  [0.4937, 1.2295, -0.3383, -0.0172, -0.9202, 1.1467],
  [0.1188, 0.1847, -0.9986, -0.9416, 2.2428, 0.3149],
  [0.3831, -0.431, -0.0193, -0.6404, 1.9819, 0.5142],
  [0.4004, -0.3624, -0.4697, 2.285, -0.4697, 0.1897],
];

it('ảnh phổ mel khớp với thư viện gốc', () => {
  const sound = Float32Array.from({ length: 16_000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * (200 + i / 16) * i) / 16_000) + 0.05 * Math.sin(i * i * 0.001));
  const { data, frames } = melSpectrogram(sound);
  expect(frames).toBe(100);
  BANDS.forEach((band, row) => FRAMES.forEach((frame, column) => expect(data[band * frames + frame]).toBeCloseTo(EXPECTED[row]![column]!, 2)));
});

it('đoạn im lặng hoàn toàn không sinh ra số hỏng', () => {
  expect(melSpectrogram(new Float32Array(8000)).data.every(Number.isFinite)).toBe(true);
});
