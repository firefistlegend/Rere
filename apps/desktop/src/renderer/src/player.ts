import type { Clip } from '@rere/core';
import { useSyncExternalStore } from 'react';
import { audioUrl } from '../../shared/api.ts';
import { toast } from './state.ts';

/** Cả app chỉ phát một đoạn mỗi lúc. */
const audio = new Audio();
let playing: { key: string; endMs: number | null } | null = null;
const listeners = new Set<() => void>();

const keyOf = (clip: Clip) => `${clip.recordingId}:${clip.startMs}`;

function set(next: typeof playing): void {
  playing = next;
  for (const listener of listeners) listener();
}

audio.addEventListener('timeupdate', () => {
  if (playing?.endMs != null && audio.currentTime * 1000 >= playing.endMs) stopPlaying();
});
audio.addEventListener('ended', () => set(null));
audio.addEventListener('error', () => {
  if (!playing) return;
  set(null);
  toast('Không phát được đoạn này. File âm thanh có thể đã bị xóa.', 'loi');
});

export function stopPlaying(): void {
  audio.pause();
  set(null);
}

export function togglePlaying(meetingId: string, clip: Clip): void {
  if (playing?.key === keyOf(clip)) {
    stopPlaying();
    return;
  }
  // Nạp lại mỗi lần, vì bản đang ghi dài thêm liên tục.
  audio.src = `${audioUrl(meetingId, clip.recordingId)}#t=${clip.startMs / 1000}`;
  set({ key: keyOf(clip), endMs: clip.endMs });
  audio.play().catch(() => {});
}

export function usePlaying(clip: Clip | null): boolean {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => playing?.key ?? null,
  );
  return !!clip && current === keyOf(clip);
}
