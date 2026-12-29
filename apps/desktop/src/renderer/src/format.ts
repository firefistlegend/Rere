import type { Handling, NoteKind, Status } from '@rere/core';

export const STATUS_LABEL: Record<Status, string> = { mo: 'Mở', cho_chot: 'Chờ chốt', da_chot: 'Đã chốt' };
export const HANDLING_LABEL: Record<Handling, string> = { next_step: 'Có next step', chua_giai_quyet: 'Chưa giải quyết' };
export const KIND_LABEL: Record<NoteKind, string> = {
  cau_hoi: 'Câu hỏi',
  van_de: 'Vấn đề',
  cau_tra_loi: 'Câu trả lời',
  next_step: 'Next step',
  de_nghi_chot: 'Đề nghị chốt',
  ghi_chu: 'Ghi chú',
};

export function minutesLeft(ms: number): string {
  const minutes = Math.ceil(Math.abs(ms) / 60_000);
  if (ms < 0) return `quá ${minutes} phút`;
  return ms < 60_000 ? 'còn dưới 1 phút' : `còn ${minutes} phút`;
}

export function clockText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function dayText(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const names = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return `${names[date.getDay()]} ${pad(date.getDate())}/${pad(date.getMonth() + 1)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const BACKUP_AFTER_DAYS = 7;

/** Số cuộc họp đã xong mà chưa có trong bản sao lưu nào. Chỉ khác 0 khi cuộc cũ nhất đã chờ quá một tuần, để app không nhắc sau mỗi buổi họp. */
export function unsavedMeetings(endedAt: readonly (number | null)[], backupAt: number | null, now: number): number {
  const waiting = endedAt.filter((at): at is number => at !== null && at > (backupAt ?? 0));
  return waiting.some((at) => now - at >= BACKUP_AFTER_DAYS * 86_400_000) ? waiting.length : 0;
}

export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
