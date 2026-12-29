import { describe, expect, it } from 'vitest';
import type { Mixed } from '../../src/renderer/src/mixer.ts';
import { Mixer, RATE } from '../../src/renderer/src/mixer.ts';

const flat = (ms: number, level: number) => new Float32Array((ms * RATE) / 1000).fill(level);
const levels = (chunks: Mixed[]) => {
  const all = chunks.flatMap((chunk) => [...chunk.pcm]);
  /** Độ to ở giữa mỗi 100 ms, làm tròn một chữ số. */
  return Array.from({ length: Math.round(all.length / 1600) }, (_, index) => Math.round((all[index * 1600 + 800]! / 32_767) * 10) / 10);
};

describe('Trộn tiếng theo mốc giờ', () => {
  it('một micro, mốc giờ rung vài mili giây: ra liền mạch, không thêm bớt mẫu nào', () => {
    const mixer = new Mixer(1);
    const chunks: Mixed[] = [];
    for (let index = 0; index < 200; index += 1) {
      mixer.push(0, flat(10, 0.5), index * 10 + (index % 3) * 8);
      chunks.push(...mixer.take());
    }
    chunks.push(...mixer.end());
    const all = chunks.flatMap((chunk) => [...chunk.pcm]);
    expect(all.length).toBe(RATE * 2);
    expect(new Set(all).size).toBe(1);
  });

  it('hai đường được cộng vào nhau đúng chỗ', () => {
    const mixer = new Mixer(2);
    mixer.push(0, flat(1000, 0.2), 0);
    expect(mixer.take()).toEqual([]);
    mixer.push(1, flat(500, 0.3), 500);
    expect(levels(mixer.end())).toEqual([0.2, 0.2, 0.2, 0.2, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5]);
  });

  it('hụt tiếng giữa chừng thì chỗ hụt là khoảng lặng, phần sau vẫn đúng giờ', () => {
    const mixer = new Mixer(1);
    mixer.push(0, flat(300, 0.5), 0);
    mixer.push(0, flat(300, 0.5), 600);
    expect(levels(mixer.end())).toEqual([0.5, 0.5, 0.5, 0, 0, 0, 0.5, 0.5, 0.5]);
  });

  it('máy không phát gì thì không bắt micro phải chờ', () => {
    const mixer = new Mixer(2);
    mixer.push(0, flat(2000, 0.5), 0);
    mixer.silence(1, 1000);
    expect(levels(mixer.take())).toHaveLength(10);
    // Máy phát tiếng trở lại: phần rơi vào chỗ đã ghi thì bỏ, phần còn lại vào đúng chỗ.
    mixer.push(1, flat(600, 0.3), 800);
    expect(levels(mixer.end())).toEqual([0.8, 0.8, 0.8, 0.8, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  });

  it('to quá thì chặn ở mức cao nhất, không bị lật dấu', () => {
    const mixer = new Mixer(2);
    mixer.push(0, flat(500, 0.9), 0);
    mixer.push(1, flat(500, 0.9), 0);
    const [chunk] = mixer.take();
    expect(chunk!.peak).toBe(1);
    expect(Math.min(...chunk!.pcm)).toBe(32_767);
  });

  it('dừng ghi thì không mất phần đuôi', () => {
    const mixer = new Mixer(1);
    mixer.push(0, flat(730, 0.5), 0);
    const chunks = [...mixer.take(), ...mixer.end()];
    expect(chunks.reduce((sum, chunk) => sum + chunk.pcm.length, 0)).toBe(0.73 * RATE);
    expect(mixer.end()).toEqual([]);
  });

  it('ghi dài không phình bộ nhớ', () => {
    const mixer = new Mixer(1);
    for (let index = 0; index < 6000; index += 1) {
      mixer.push(0, flat(10, 0.1), index * 10);
      mixer.take();
    }
    expect((mixer as unknown as { buffer: Float32Array }).buffer.length).toBe(RATE * 4);
    expect(mixer.takenMs).toBe(60_000);
  });
});
