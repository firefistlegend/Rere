import type { Mixed } from './mixer.ts';
import { Mixer, RATE } from './mixer.ts';
import { Resampler } from './resample.ts';

/** Có trong Chromium nhưng chưa vào bộ kiểu chuẩn của TypeScript. */
declare const MediaStreamTrackProcessor: new (options: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<AudioData> };

/** Hàng chờ chừng 10 giây: màn hình có khựng một lúc thì tiếng vẫn nằm đó chờ, không rơi. */
const QUEUE = 1000;
const TICK_MS = 250;
/** Một đường không gửi gì quá chừng này thì coi là đang im lặng, để các đường khác không phải chờ. */
const LATE_MS = 1000;
/** Hụt quá mức này là máy vừa ngủ hoặc bị treo. */
const GAP_MS = 4000;
const GAP_TICKS = 8;

export interface Capture {
  /** Dừng thu và đưa nốt phần tiếng còn lại. */
  stop(): void;
}

/**
 * Đọc thẳng từng mẩu tiếng từ micro và từ âm thanh của máy. Không đi qua AudioContext: trên macOS, đồng hồ của
 * AudioContext không gắn loa chạy chậm hơn giờ thật và làm rơi tới một nửa số tiếng.
 */
export function capture(streams: readonly MediaStream[], onChunk: (chunk: Mixed) => void, onGap: () => void): Capture {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;
  const mixer = new Mixer(streams.length);
  /** Đã bao lâu từng đường không gửi gì. Đếm theo nhịp, không theo giờ, nên lúc màn hình khựng không bị tính oan. */
  const starved = streams.map(() => 0);
  let behindTicks = 0;
  let stopped = false;

  const flush = () => mixer.take().forEach(onChunk);
  const gap = () => {
    if (stopped) return;
    finish();
    onGap();
  };
  const readers = streams.map((stream, source) => {
    const reader = new MediaStreamTrackProcessor({ track: stream.getAudioTracks()[0]!, maxBufferSize: QUEUE }).readable.getReader();
    void read(source, reader).catch(() => {});
    return reader;
  });

  async function read(source: number, reader: ReadableStreamDefaultReader<AudioData>): Promise<void> {
    let resampler: Resampler | null = null;
    let rate = 0;
    let origin = 0;
    for (;;) {
      const { value: data, done } = await reader.read();
      if (done || stopped) {
        data?.close();
        return;
      }
      if (!resampler || data.sampleRate !== rate) {
        // Mốc giờ của hệ điều hành chỉ dùng để tính khoảng cách; điểm bắt đầu lấy theo lúc mẩu đầu tiên tới nơi.
        if (!resampler) origin = elapsed() - (data.numberOfFrames / data.sampleRate) * 1000 - data.timestamp / 1000;
        rate = data.sampleRate;
        resampler = new Resampler(rate, RATE);
      }
      const atMs = Math.max(0, origin + data.timestamp / 1000);
      const samples = resampler.push(mono(data));
      data.close();
      starved[source] = 0;
      if (mixer.behindMs(source, atMs) > GAP_MS) return gap();
      mixer.push(source, samples, atMs);
      flush();
    }
  }

  const timer = setInterval(() => {
    const now = elapsed();
    behindTicks = now - mixer.takenMs > GAP_MS ? behindTicks + 1 : 0;
    if (behindTicks >= GAP_TICKS) return gap();
    streams.forEach((_, source) => {
      starved[source]! += TICK_MS;
      if (starved[source]! > LATE_MS && mixer.behindMs(source, now - LATE_MS) < GAP_MS) mixer.silence(source, now - LATE_MS);
    });
    flush();
  }, TICK_MS);

  function finish(): void {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    for (const reader of readers) void reader.cancel().catch(() => {});
    mixer.end().forEach(onChunk);
  }

  return { stop: finish };
}

function mono(data: AudioData): Float32Array {
  const sum = new Float32Array(data.numberOfFrames);
  data.copyTo(sum, { planeIndex: 0, format: 'f32-planar' });
  if (data.numberOfChannels === 1) return sum;
  const plane = new Float32Array(data.numberOfFrames);
  for (let channel = 1; channel < data.numberOfChannels; channel += 1) {
    data.copyTo(plane, { planeIndex: channel, format: 'f32-planar' });
    for (let index = 0; index < sum.length; index += 1) sum[index]! += plane[index]!;
  }
  for (let index = 0; index < sum.length; index += 1) sum[index]! /= data.numberOfChannels;
  return sum;
}
