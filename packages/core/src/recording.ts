import { setMeeting } from './actions.ts';
import { stampMs } from './clock.ts';
import { isoDate } from './dates.ts';
import type { Editor, MeetingDoc } from './doc.ts';
import { get, list, meetingOf } from './doc.ts';
import type { Note, NoteKind, Recording, Segment } from './model.ts';
import { tidySpeech } from './speech.ts';
import { squash } from './text.ts';

/** Một đoạn âm thanh để nghe lại. */
export interface Clip {
  recordingId: string;
  startMs: number;
  /** null thì phát tới hết hoặc tới khi người dùng dừng. */
  endMs: number | null;
}

export function segmentsOf(doc: MeetingDoc, recordingId?: string): Segment[] {
  const started = new Map(list(doc, 'recording').map((entry) => [entry.id, entry.startedAt]));
  return list(doc, 'segment')
    .filter((segment) => started.has(segment.recordingId) && (!recordingId || segment.recordingId === recordingId))
    .sort((a, b) => started.get(a.recordingId)! - started.get(b.recordingId)! || a.startMs - b.startMs);
}

/** Chữ của một câu, viết hoa tên theo danh sách người dự hiện tại: người dự có thể được thêm sau khi đã chép lời. */
export function saidIn(doc: MeetingDoc, segment: Segment): string {
  return tidySpeech(segment.text, list(doc, 'person'));
}

export function recordingsOf(doc: MeetingDoc): Recording[] {
  return list(doc, 'recording').sort((a, b) => a.startedAt - b.startedAt);
}

export function addRecording(ed: Editor, fields: Pick<Recording, 'source' | 'title' | 'startedAt' | 'fileKey'>, id?: string): string {
  const meeting = meetingOf(ed.doc);
  // Cuộc họp chưa đặt giờ thì lấy giờ của file, người dùng sửa lại được.
  if (fields.source === 'file' && !meeting.scheduledFor && !meeting.startedAt) {
    const date = new Date(fields.startedAt);
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    setMeeting(ed, { scheduledFor: `${isoDate(date)}T${time}` });
  }
  return ed.create('recording', { ...fields, durationMs: null, heardAt: null }, id);
}

/** Thêm một câu vừa chép lời. Chỉ bản ghi trực tiếp mới biết câu đó được nói ở topic nào. */
export function addSegment(ed: Editor, fields: Pick<Segment, 'recordingId' | 'startMs' | 'endMs' | 'text'>): string {
  const live = get(ed.doc, 'recording', fields.recordingId)?.durationMs === null;
  const meeting = meetingOf(ed.doc);
  return ed.create('segment', { ...fields, topicId: live && !meeting.endedAt ? meeting.currentTopicId : null, review: null });
}

/**
 * Nhận một câu nghe được thành dòng ghi chú, với loại mà người dùng đã thấy lúc bấm nhận. Sau đó app chỉ còn
 * tìm mục liên quan, như với mọi dòng gõ tay, và cũng không bao giờ tự chốt mục nào.
 */
export function acceptSegment(ed: Editor, segmentId: string, text: string, kind: NoteKind | null = null): string | null {
  const segment = get(ed.doc, 'segment', segmentId);
  const clean = squash(text);
  if (!segment || !clean) return null;
  ed.set('segment', segmentId, { review: 'nhan' });
  return ed.create('note', {
    text: clean,
    topicId: segment.topicId ?? meetingOf(ed.doc).currentTopicId,
    at: ed.clock.now(),
    status: 'pending',
    by: null,
    kind,
    itemId: null,
    focusItemId: null,
    segmentId,
  });
}

export function dismissSegment(ed: Editor, segmentId: string): void {
  ed.set('segment', segmentId, { review: 'bo' });
}

/** Trả một câu đã bỏ về danh sách chờ xem. */
export function restoreSegment(ed: Editor, segmentId: string): void {
  ed.set('segment', segmentId, { review: null });
}

/** Người ta nói xong rồi mới gõ, nên đoạn nghe lại bắt đầu trước lúc gõ một quãng. */
const BEFORE_NOTE_MS = 25_000;
const AFTER_NOTE_MS = 5_000;
const AROUND_SEGMENT_MS = 700;

/** Đoạn âm thanh ứng với một dòng ghi chú, hoặc null khi lúc đó không ghi âm. */
export function clipOfNote(doc: MeetingDoc, note: Note): Clip | null {
  if (note.segmentId) {
    const segment = get(doc, 'segment', note.segmentId);
    return segment && clipOfSegment(doc, segment);
  }
  const at = stampMs(note.at);
  for (const entry of list(doc, 'recording')) {
    if (entry.source === 'file' || !entry.fileKey) continue;
    const offset = at - entry.startedAt;
    if (offset < 0 || (entry.durationMs !== null && offset > entry.durationMs + BEFORE_NOTE_MS)) continue;
    return { recordingId: entry.id, startMs: Math.max(0, offset - BEFORE_NOTE_MS), endMs: offset + AFTER_NOTE_MS };
  }
  return null;
}

export function clipOfSegment(doc: MeetingDoc, segment: Segment): Clip | null {
  if (!get(doc, 'recording', segment.recordingId)?.fileKey) return null;
  return { recordingId: segment.recordingId, startMs: Math.max(0, segment.startMs - AROUND_SEGMENT_MS), endMs: segment.endMs + AROUND_SEGMENT_MS };
}
