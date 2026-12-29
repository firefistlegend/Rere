import { newMeeting } from '@rere/core';
import { useSyncExternalStore } from 'react';
import { Resampler } from './resample.ts';
import { api, commit, plain, theClock, toast } from './state.ts';

/** File đang đọc dở, theo cuộc họp: phần đã xong từ 0 đến 1. */
let reading: ReadonlyMap<string, { name: string; done: number }> = new Map();
const listeners = new Set<() => void>();

function report(meetingId: string, state: { name: string; done: number } | null): void {
  const next = new Map(reading);
  if (state) next.set(meetingId, state);
  else next.delete(meetingId);
  reading = next;
  for (const listener of listeners) listener();
}

export function useReading(meetingId: string): { name: string; done: number } | null {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => reading,
  );
  return all.get(meetingId) ?? null;
}

const RATE = 16_000;
const WRITE_FRAMES = RATE * 8;
const UNREADABLE = 'App không đọc được định dạng âm thanh của file này. Xuất lại thành m4a, mp3 hoặc wav rồi thử lại.';

/** Tạo cuộc họp mới từ một file ghi âm, ví dụ file ghi bằng điện thoại. Trả về mã cuộc họp ngay, file được đọc tiếp ở phía sau. */
export async function meetingFromFile(file: File): Promise<string> {
  const id = await commit(newMeeting(theClock(), { title: baseName(file.name) }));
  void readInto(id, file);
  return id;
}

/** Đưa một file ghi âm vào cuộc họp. */
export async function readInto(meetingId: string, file: File): Promise<void> {
  if (reading.has(meetingId)) {
    toast('Đang đọc một file khác, chờ xong rồi thêm tiếp', 'loi');
    return;
  }
  report(meetingId, { name: file.name, done: 0 });
  let id: string | null = null;
  try {
    // Thư viện đọc file chỉ nạp khi cần.
    const { ALL_FORMATS, AudioSampleSink, BlobSource, Input } = await import('mediabunny');
    using input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track || !(await track.canDecode())) throw new Error(UNREADABLE);
    const seconds = await track.computeDuration();
    const startedAt = Math.round(file.lastModified - seconds * 1000);
    id = await api.recordBegin(meetingId, { source: 'file', title: file.name, startedAt });

    let resampler: Resampler | null = null;
    let batch = new Int16Array(WRITE_FRAMES);
    let filled = 0;
    const flush = async () => {
      if (filled > 0) await api.recordWrite(id!, new Uint8Array(batch.buffer, 0, filled * 2));
      batch = new Int16Array(WRITE_FRAMES);
      filled = 0;
    };
    const write = async (samples: Float32Array) => {
      for (const sample of samples) {
        batch[filled] = Math.max(-1, Math.min(1, sample)) * 32_767;
        filled += 1;
        if (filled === WRITE_FRAMES) await flush();
      }
    };
    for await (const sample of new AudioSampleSink(track).samples()) {
      resampler ??= new Resampler(sample.sampleRate, RATE);
      const mono = new Float32Array(sample.numberOfFrames);
      const plane = new Float32Array(sample.numberOfFrames);
      for (let channel = 0; channel < sample.numberOfChannels; channel += 1) {
        sample.copyTo(plane, { planeIndex: channel, format: 'f32-planar' });
        for (let index = 0; index < mono.length; index += 1) mono[index]! += plane[index]! / sample.numberOfChannels;
      }
      const at = sample.timestamp;
      sample.close();
      await write(resampler.push(mono));
      report(meetingId, { name: file.name, done: seconds > 0 ? Math.min(1, at / seconds) : 0 });
    }
    if (resampler) await write(resampler.end());
    await flush();
    await api.recordEnd(id);
  } catch (error) {
    // File hỏng giữa chừng: giữ phần đã đọc được, báo rõ là thiếu.
    if (id) await api.recordEnd(id).catch(() => {});
    toast(id ? `Chỉ đọc được một phần của “${file.name}”: ${plain(error)}` : `“${file.name}”: ${plain(error)}`, 'loi');
  } finally {
    report(meetingId, null);
  }
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}
