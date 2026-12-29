import { describe, expect, it } from 'vitest';
import { Cutter, sentences } from '../../src/main/cut.ts';

const RATE = 16_000;
/** Tiếng nói giả: âm 200 Hz to nhỏ theo nhịp. `level` bằng 0 là khoảng lặng. */
const sound = (...parts: [seconds: number, level: number][]) =>
  Float32Array.from(parts.flatMap(([seconds, level]) => Array.from({ length: seconds * RATE }, (_, index) => level * Math.sin((2 * Math.PI * 200 * index) / RATE) + 0.0005 * Math.sin(index * 1.7))));
const run = (input: Float32Array, piece = 5000) => {
  const cutter = new Cutter();
  const chunks = [];
  for (let at = 0; at < input.length; at += piece) chunks.push(...cutter.push(input.subarray(at, at + piece)));
  return [...chunks, ...cutter.end()];
};

describe('Cắt âm thanh trước khi chép lời', () => {
  it('cắt ở quãng nghỉ rõ, không phải chờ đủ 14 giây', () => {
    const chunks = run(sound([3, 0.3], [1, 0], [4, 0.3], [1, 0], [3, 0.3]));
    expect(chunks.map((chunk) => Math.round(chunk.startMs / 100) / 10)).toEqual([0, 3.4, 8.4]);
  });

  it('không bỏ mất mẫu âm thanh nào, kể cả người nói rất nhỏ ở xa', () => {
    const input = sound([4, 0.3], [6, 0.004], [20, 0.2], [2, 0], [5, 0.01]);
    const chunks = run(input);
    expect(chunks.reduce((sum, chunk) => sum + chunk.samples.length, 0)).toBe(input.length);
    let next = 0;
    for (const chunk of chunks) {
      expect(chunk.startMs).toBe(next);
      next += chunk.samples.length / 16;
      expect(chunk.samples.length / RATE).toBeLessThanOrEqual(14);
    }
  });

  it('nói liên tục thì cắt ở chỗ yên nhất', () => {
    const [first] = run(sound([9, 0.3], [0.3, 0.02], [9, 0.3]));
    expect(first!.samples.length / RATE).toBeGreaterThan(8.9);
    expect(first!.samples.length / RATE).toBeLessThan(9.4);
  });

  it('đưa vào từng mẩu to nhỏ khác nhau vẫn cắt như nhau', () => {
    const input = sound([5, 0.3], [1, 0], [16, 0.2]);
    expect(run(input, 333)).toEqual(run(input, 100_000));
  });

  it('micro tắt hẳn thì không có gì để nghe', () => expect(run(new Float32Array(RATE * 30))).toEqual([]));

  it('nghe tiếp từ giữa file thì giờ vẫn đúng', () => {
    const cutter = new Cutter(60_000);
    cutter.push(sound([2, 0.3]));
    expect(cutter.end()[0]!.startMs).toBe(60_000);
  });
});

describe('Chia lời thoại thành câu', () => {
  it('ghép mảnh thành chữ và tách ở quãng nghỉ', () => {
    expect(sentences({ startMs: 10_000 }, [' CH', 'ỐT', ' NHÉ', ' CÒN', ' KHO'], [0.2, 0.3, 0.5, 1.7, 2.0])).toEqual([
      { startMs: 10_200, endMs: 10_900, text: 'CHỐT NHÉ' },
      { startMs: 11_700, endMs: 12_400, text: 'CÒN KHO' },
    ]);
  });

  it('câu quá dài thì tách ở chỗ ngập ngừng lâu nhất', () => {
    const times = Array.from({ length: 40 }, (_, index) => index * 0.25 + (index >= 18 ? 0.3 : 0));
    const parts = sentences({ startMs: 0 }, times.map((_, index) => ` w${index}`), times);
    expect(parts.map((part) => part.text.split(' ').length)).toEqual([18, 22]);
  });

  it('chữ đầu bị báo giờ quá sớm thì vẫn đi liền câu của nó', () => {
    expect(sentences({ startMs: 0 }, [' CHUYẾN', ' ĐI', ' DÀI'], [0, 1.6, 1.8])).toEqual([{ startMs: 1300, endMs: 2200, text: 'CHUYẾN ĐI DÀI' }]);
  });

  it('không nghe ra chữ nào thì không có câu nào', () => expect(sentences({ startMs: 0 }, [], [])).toEqual([]));
});
