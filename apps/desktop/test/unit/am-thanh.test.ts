import { mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readSamples, wavBytes, WavWriter } from '../../src/main/wav.ts';
import { Resampler } from '../../src/renderer/src/resample.ts';

const temp = mkdtempSync(join(tmpdir(), 'rere-am-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const tone = (hz: number, rate: number, seconds: number) => Float32Array.from({ length: rate * seconds }, (_, index) => 0.5 * Math.sin((2 * Math.PI * hz * index) / rate));
const loudness = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

describe('Đổi tần số lấy mẫu', () => {
  /** Đưa vào từng mẩu lẻ, như lúc đọc file thật. */
  const run = (input: Float32Array, rate: number, piece = 1000) => {
    const resampler = new Resampler(rate, 16_000);
    const out: number[] = [];
    for (let at = 0; at < input.length; at += piece) out.push(...resampler.push(input.subarray(at, at + piece)));
    out.push(...resampler.end());
    return Float32Array.from(out);
  };

  it.each([48_000, 44_100, 32_000, 24_000, 8000])('từ %i Hz: giữ nguyên giọng nói và độ dài', (rate) => {
    const out = run(tone(1000, rate, 2), rate);
    expect(Math.abs(out.length - 32_000)).toBeLessThanOrEqual(2);
    const wanted = tone(1000, 16_000, 2);
    const difference = out.subarray(200, 31_000).map((value, index) => value - wanted[index + 200]!);
    expect(loudness(difference)).toBeLessThan(0.01);
  });

  it('bỏ tiếng rít cao thay vì để nó gập xuống giọng nói', () => {
    expect(loudness(run(tone(11_000, 48_000, 1), 48_000).subarray(200, 15_800))).toBeLessThan(0.005);
  });

  it('cắt mẩu to hay nhỏ đều ra cùng kết quả', () => {
    const input = tone(700, 44_100, 1);
    expect(run(input, 44_100, 7)).toEqual(run(input, 44_100, 5000));
  });
});

describe('Ghi WAV thẳng xuống đĩa', () => {
  it('file luôn hợp lệ dù chưa đóng, và đọc lại đúng từng mẫu', () => {
    const path = join(temp, 'a.wav');
    const writer = new WavWriter(path);
    const pcm = Int16Array.from({ length: 16_000 }, (_, index) => index - 8000);
    writer.append(new Uint8Array(pcm.buffer, 0, 10_000));
    writer.append(new Uint8Array(pcm.buffer, 10_000));
    // Chưa gọi close(): giống lúc app bị tắt đột ngột.
    const file = readFileSync(path);
    expect(file.subarray(0, 4).toString()).toBe('RIFF');
    expect(file.readUInt32LE(4)).toBe(file.length - 8);
    expect(file.readUInt32LE(40)).toBe(32_000);
    expect(file.readUInt32LE(24)).toBe(16_000);
    expect(writer.ms).toBe(1000);
    expect(wavBytes(path)).toBe(32_000);
    expect(readSamples(openSync(path, 'r'), 2000, 4)).toEqual(Float32Array.of((1000 - 8000) / 32_768, (1001 - 8000) / 32_768));
    writer.close();
  });
});
