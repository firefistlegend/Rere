import type { Recording } from '@rere/core';
import { useSyncExternalStore } from 'react';
import type { RecordStatus } from '../../shared/api.ts';
import { api, plain, toast } from './state.ts';

export interface Sound {
  /** null là micro mặc định của máy. */
  micId: string | null;
  /** Thu cả âm thanh của máy, dùng khi họp online. */
  system: boolean;
}

interface Session extends Sound {
  id: string;
  meetingId: string;
  startedAt: number;
  frames: number;
  streams: MediaStream[];
  context: AudioContext;
  /** Các mẩu được ghi lần lượt, mẩu sau chờ mẩu trước. */
  tail: Promise<unknown>;
  quietSince: number;
}

export interface RecorderView {
  meetingId: string | null;
  opening: boolean;
  /** Độ to của nửa giây vừa rồi, 0 đến 1. */
  level: number;
  /** Đã lâu không nghe thấy tiếng gì: có thể micro bị tắt hoặc chọn nhầm. */
  quiet: boolean;
}

const RATE = 16_000;
const SILENCE = 0.004;
const QUIET_MS = 12_000;
/** Máy ngủ hoặc bị treo thì âm thanh hụt so với giờ thật. Hụt quá mức này thì sang bản ghi mới để giờ không lệch. */
const GAP_MS = 4000;

let session: Session | null = null;
let restarting = false;
let view: RecorderView = { meetingId: null, opening: false, level: 0, quiet: false };
const listeners = new Set<() => void>();

function show(next: Partial<RecorderView>): void {
  view = { ...view, ...next };
  for (const listener of listeners) listener();
}

export function useRecorder(): RecorderView {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => view,
  );
}

export async function microphones(): Promise<{ id: string; name: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'audioinput' && device.deviceId !== 'default' && device.deviceId !== 'communications')
    .map((device, index) => ({ id: device.deviceId, name: device.label || `Micro ${index + 1}` }));
}

/** Bắt đầu ghi. Trả về false khi không ghi được; lý do đã hiện cho người dùng. */
export async function startRecording(meetingId: string, sound: Sound): Promise<boolean> {
  if (session || view.opening) return false;
  show({ opening: true });
  const streams: MediaStream[] = [];
  try {
    // Xin âm thanh của máy trước: trình duyệt chỉ cho xin ngay sau một lần bấm.
    if (sound.system) {
      const system = await systemSound();
      if (system) streams.push(system);
      else toast('Chưa thu được âm thanh của máy, nên chỉ ghi được micro. Trên macOS, bật Rere trong Quyền riêng tư và bảo mật, mục ghi âm thanh hệ thống.', 'loi');
    }
    const denied = await api.recordAllow();
    if (denied) throw new Error(denied);
    streams.push(await microphone(sound, streams.length > 0));
    await open(meetingId, sound, streams);
    return true;
  } catch (error) {
    for (const stream of streams) stopStream(stream);
    toast(reason(error), 'loi');
    return false;
  } finally {
    show({ opening: false });
  }
}

export async function stopRecording(): Promise<void> {
  const ending = session;
  if (!ending) return;
  session = null;
  show({ meetingId: null, level: 0, quiet: false });
  await ending.context.close().catch(() => {});
  for (const stream of ending.streams) stopStream(stream);
  await ending.tail.catch(() => {});
  await api.recordEnd(ending.id);
}

api.onRecordStop(() => void stopRecording());
// Bản ghi bị dừng từ phần nền, ví dụ khi cuộc họp bị xóa.
api.onRecordStatus((status: RecordStatus) => {
  if (session && !restarting && status.live?.id !== session.id && session.frames > 0) void stopRecording();
});

async function open(meetingId: string, sound: Sound, streams: MediaStream[]): Promise<void> {
  // Không phát ra loa, nên không phụ thuộc máy có loa hay tai nghe nào.
  const context = new AudioContext({ sampleRate: RATE, sinkId: { type: 'none' } } as AudioContextOptions);
  try {
    await context.audioWorklet.addModule(new URL('thu-am.js', document.baseURI));
    const node = new AudioWorkletNode(context, 'thu-am', { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    for (const stream of streams) context.createMediaStreamSource(stream).connect(node);
    node.connect(context.destination);
    const source: Recording['source'] = streams.length > 1 ? 'mic_may' : 'mic';
    const startedAt = Date.now();
    const id = await api.recordBegin(meetingId, { source, title: 'Ghi âm', startedAt });
    const mine: Session = { ...sound, id, meetingId, startedAt, frames: 0, streams, context, tail: Promise.resolve(), quietSince: startedAt };
    session = mine;
    node.port.onmessage = ({ data }: MessageEvent<{ pcm: ArrayBuffer; peak: number }>) => receive(mine, data.pcm, data.peak);
    for (const track of streams.at(-1)!.getAudioTracks()) {
      track.onended = () => void restart(mine, 'Micro vừa bị ngắt. Đang ghi tiếp bằng micro mặc định của máy.');
    }
    if (streams.length > 1) {
      for (const track of streams[0]!.getAudioTracks()) {
        track.onended = () => session === mine && toast('Không còn thu được âm thanh của máy, chỉ còn ghi micro. Bấm Dừng ghi rồi Ghi âm lại để thu tiếp.', 'loi');
      }
    }
    show({ meetingId, quiet: false });
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

function receive(mine: Session, pcm: ArrayBuffer, peak: number): void {
  if (session !== mine) return;
  mine.frames += pcm.byteLength / 2;
  mine.tail = mine.tail.then(() => api.recordWrite(mine.id, new Uint8Array(pcm)));
  mine.tail.catch((error: unknown) => {
    if (session !== mine) return;
    toast(plain(error), 'loi');
    void stopRecording();
  });
  const now = Date.now();
  if (peak > SILENCE) mine.quietSince = now;
  show({ level: peak, quiet: now - mine.quietSince > QUIET_MS });
  if (now - mine.startedAt - (mine.frames / RATE) * 1000 > GAP_MS) void restart(mine, null);
}

/** Khép bản ghi đang chạy và mở ngay bản mới cho cùng cuộc họp. */
async function restart(mine: Session, message: string | null): Promise<void> {
  if (session !== mine || restarting) return;
  restarting = true;
  try {
    const micLost = message !== null;
    const system = mine.streams.length > 1 ? mine.streams[0]! : null;
    const mic = micLost ? null : mine.streams.at(-1)!;
    session = null;
    await mine.context.close().catch(() => {});
    if (micLost) stopStream(mine.streams.at(-1)!);
    await mine.tail.catch(() => {});
    await api.recordEnd(mine.id);
    const sound = { micId: micLost ? null : mine.micId, system: mine.system };
    const next = mic ?? (await microphone(sound, !!system));
    await open(mine.meetingId, sound, system ? [system, next] : [next]);
    if (message) toast(message, 'loi');
  } catch (error) {
    for (const stream of mine.streams) stopStream(stream);
    show({ meetingId: null, level: 0, quiet: false });
    toast(`Đã dừng ghi âm: ${reason(error)}`, 'loi');
  } finally {
    restarting = false;
  }
}

function microphone(sound: Sound, withSystem: boolean): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(sound.micId ? { deviceId: { exact: sound.micId } } : {}),
      channelCount: 1,
      // Họp online thì micro nghe lại tiếng loa, phải khử. Họp tại phòng thì để nguyên, vì bộ lọc hay cắt mất người ngồi xa.
      echoCancellation: withSystem,
      noiseSuppression: false,
      autoGainControl: true,
    },
  });
}

/** Âm thanh đang phát ra loa của máy, hoặc null khi hệ điều hành không cho. */
async function systemSound(): Promise<MediaStream | null> {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    for (const track of stream.getVideoTracks()) {
      track.stop();
      stream.removeTrack(track);
    }
    // macOS chưa cho quyền thì vẫn trả về một đường tiếng, nhưng đã chết sẵn.
    if (stream.getAudioTracks().some((track) => track.readyState === 'live')) return stream;
    stopStream(stream);
    return null;
  } catch {
    return null;
  }
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

function reason(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Không tìm thấy micro nào. Cắm micro hoặc tai nghe có micro rồi bấm Ghi âm lại.';
  if (name === 'NotAllowedError') return 'Máy đang chặn Rere dùng micro. Bật quyền micro cho ứng dụng máy tính trong phần Quyền riêng tư của hệ điều hành.';
  if (name === 'NotReadableError') return 'Micro đang bị ứng dụng khác giữ. Đóng ứng dụng đó hoặc chọn micro khác.';
  return plain(error);
}
