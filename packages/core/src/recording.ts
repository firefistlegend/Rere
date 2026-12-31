import { setMeeting } from './actions.ts';
import { stampMs } from './clock.ts';
import { isoDate } from './dates.ts';
import type { Editor, MeetingDoc } from './doc.ts';
import { get, list, meetingOf } from './doc.ts';
import type { Note, NoteKind, Recording, Segment } from './model.ts';
import { tidySpeech } from './speech.ts';
import { keywords, squash } from './text.ts';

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
  return segment.fine || segment.written ? segment.text : tidySpeech(segment.text, list(doc, 'person'));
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
export function addSegment(ed: Editor, fields: Pick<Segment, 'recordingId' | 'startMs' | 'endMs' | 'text' | 'written'>): string {
  const live = get(ed.doc, 'recording', fields.recordingId)?.durationMs === null;
  const meeting = meetingOf(ed.doc);
  return ed.create('segment', { ...fields, topicId: live && !meeting.endedAt ? meeting.currentTopicId : null, review: null });
}

type Span = Pick<Segment, 'startMs' | 'endMs' | 'text'>;

/** Phần câu nằm ở mỗi bên phải dài hơn chừng này thì mới đáng tách. */
const PART_MS = 500;

/** Tách một câu tại một thời điểm, coi như các chữ được nói đều nhau. Mốc nằm sát đầu, sát cuối hoặc ngoài câu thì giữ nguyên. */
export function splitAt({ startMs, endMs, text }: Span, atMs: number): Span[] {
  const words = text.split(/\s+/).filter(Boolean);
  const each = (endMs - startMs) / words.length;
  const count = Math.round((atMs - startMs) / each);
  if (atMs - startMs < PART_MS || endMs - atMs < PART_MS || count < 1 || count >= words.length) return [{ startMs, endMs, text }];
  return [
    { startMs, endMs: atMs, text: words.slice(0, count).join(' ') },
    { startMs: atMs, endMs, text: words.slice(count).join(' ') },
  ];
}

const DECISION_WORDS = ['chốt', 'duyệt', 'thống', 'nhất'];

/** Những từ riêng của cuộc họp: tên người dự và chữ trong context, outcome, agenda. Dùng để chọn giữa hai cách nghe gần giống nhau. */
export function termsOf(doc: MeetingDoc): string[] {
  const { title, context, outcome } = meetingOf(doc);
  const lines = [title, context, outcome, ...list(doc, 'person').map((person) => person.name), ...list(doc, 'topic').flatMap((topic) => [topic.title, topic.output]), ...list(doc, 'item').map((item) => item.text)];
  const terms = lines.flatMap((line) => (line ?? '').normalize('NFC').toLocaleLowerCase('vi').match(/[\p{L}\p{N}]+/gu) ?? []);
  return [...new Set([...DECISION_WORDS, ...terms.filter((term) => term.length > 1 && keywords(term).length > 0)])];
}

/**
 * Thay lời thoại trong quãng `fromMs` tới `toMs` bằng bản chép kỹ. Câu cũ trùng giờ nhất với câu mới thì được sửa tại chỗ,
 * nên vẫn nhớ topic và việc người dùng đã nhận hay đã bỏ. Ghi chú đã nhận từ trước giữ nguyên chữ, chỉ dời link nghe lại
 * khi câu cũ của nó được gộp vào câu khác.
 */
export function refineSegments(ed: Editor, recordingId: string, fromMs: number, toMs: number, said: readonly Pick<Segment, 'startMs' | 'endMs' | 'text'>[]): void {
  if (said.length === 0) return;
  const middle = (part: Pick<Segment, 'startMs' | 'endMs'>) => (part.startMs + part.endMs) / 2;
  // Bản chép nhanh có thể có câu vắt qua mép quãng này. Tách ra để phần nằm ngoài vẫn còn chữ.
  for (const edge of [fromMs, toMs]) {
    for (const segment of segmentsOf(ed.doc, recordingId)) {
      const parts = segment.fine ? [] : splitAt(segment, edge);
      if (parts.length < 2) continue;
      const [main, rest] = parts[0]!.text.length >= parts[1]!.text.length ? parts : parts.toReversed();
      const { recordingId: owner, topicId, review, written } = segment;
      ed.set('segment', segment.id, main!);
      ed.create('segment', { ...rest!, recordingId: owner, topicId, review, ...(written && { written }) });
    }
  }
  const old = segmentsOf(ed.doc, recordingId).filter((segment) => !segment.fine && middle(segment) >= fromMs && middle(segment) < toMs);
  const shared = (a: Pick<Segment, 'startMs' | 'endMs'>, b: Pick<Segment, 'startMs' | 'endMs'>) => Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
  const pairs = said.flatMap((next, index) => old.map((segment) => ({ index, segment, ms: shared(next, segment) }))).filter(({ ms }) => ms > 0);
  const taken = new Map<number, Segment>();
  const used = new Set<string>();
  for (const { index, segment } of pairs.sort((a, b) => b.ms - a.ms)) {
    if (taken.has(index) || used.has(segment.id)) continue;
    taken.set(index, segment);
    used.add(segment.id);
  }
  const nearest = <T extends Pick<Segment, 'startMs' | 'endMs'>>(rows: readonly T[], to: Pick<Segment, 'startMs' | 'endMs'>) =>
    rows.reduce<T | null>((best, row) => (!best || Math.abs(middle(row) - middle(to)) < Math.abs(middle(best) - middle(to)) ? row : best), null);
  const fresh = said.map(({ startMs, endMs, text }, index) => {
    const segment = taken.get(index);
    const fields = { startMs, endMs, text, fine: true };
    if (segment) ed.set('segment', segment.id, fields);
    const id = segment?.id ?? ed.create('segment', { ...fields, recordingId, topicId: nearest(old, { startMs, endMs })?.topicId ?? null, review: null });
    return { id, startMs, endMs };
  });
  for (const segment of old) {
    if (used.has(segment.id)) continue;
    if (segment.review === 'nhan') {
      const home = nearest(fresh, segment)!.id;
      ed.set('segment', home, { review: 'nhan' });
      for (const note of list(ed.doc, 'note')) if (note.segmentId === segment.id) ed.set('note', note.id, { segmentId: home });
    }
    ed.remove('segment', segment.id);
  }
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
