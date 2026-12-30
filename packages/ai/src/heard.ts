import type { MeetingDoc, NoteKind, Segment } from '@rere/core';
import { findDue, fold, get, keywords, list, readTask, saidIn, segmentsOf, stampMs } from '@rere/core';

/** Một câu nghe được mà có vẻ là ý chính, nhưng chưa thấy trong ghi chú. */
export interface Heard {
  segment: Segment;
  text: string;
  kind: Extract<NoteKind, 'cau_hoi' | 'van_de' | 'next_step' | 'de_nghi_chot'>;
}

// Các mẫu dưới đây so trên chữ đã bỏ dấu. Lời nói không có dấu câu nên chặt hơn mẫu dành cho dòng gõ.
const DECIDE = /\b(?:chot|thong nhat|quyet dinh|quyet (?:la|luon|phuong an)|dong y (?:la|voi|phuong an)|da duyet|duoc duyet)\b/;
const NOT_DECIDED = /\b(?:chua|khong|ko|dung|khi nao|bao gio|lam sao|neu|co nen|can) (?:\S+ ){0,2}(?:chot|thong nhat|quyet)\b|\b(?:chot|thong nhat|quyet dinh|quyet)(?: \S+){0,6} (?:chua|khong|sao|gi|nao|may|bao nhieu)$/;
const ASK =
  /\b(?:bao nhieu|khi nao|bao gio|luc nao|the nao|tai sao|vi sao|ai (?:se|la nguoi|lam|duyet|phu trach|chiu|lo)|(?:ngay|ben|cai|phuong an|kho|nguoi) nao|co (?:nen|can|phai|kip|the|du)(?: \S+){1,14} (?:khong|chua))\b|\b(?:khong|chua|the nao|ra sao|la gi)(?: (?:nhi|vay|a|ha|anh|chi|em|moi nguoi))?$/;
const TROUBLE =
  /\b(?:van de la|bi (?:cham|tre|loi|ket|vuong|hong|huy|thieu)|dang (?:thieu|cham|tre|loi|ket|vuong)|rui ro|khong kip|khong du|chua co|chua xong|chua du|het hang|qua tai|vuot ngan sach|vuot muc|lo la|lo ngai|kho khan|tre hen|nghi viec)\b/;
const DO =
  'gui|lam|chuan bi|kiem tra|goi|lien he|hoi|cap nhat|soan|viet|dat|mua|tim|sua|review|bao|nop|hoan thanh|tong hop|xac nhan|trao doi|hen|gap|test|deploy|theo doi|ra soat|bo sung|xin|trinh|lay|chay|thiet ke|tuyen|ky|thue|in|dang|phu trach|lo';
const ASSIGN = new RegExp(`\\b(?:anh|chi|em|ban|co|chu|team|ben|phong)(?: \\S+){0,3} (?:se|phai|can|nho|giup|phu trach|lo|ho tro)(?: \\S+){0,2} (?:${DO})\\b|\\b(?:nho|giao cho|nho giup)(?: \\S+){1,4} (?:${DO})\\b`);

/** Đoán một câu nói thuộc loại ý chính nào; null khi chỉ là lời trao đổi thường. */
export function kindOfSpeech(text: string, people: readonly { id: string; name: string; order: number }[], today: Date): Heard['kind'] | null {
  if (keywords(text).length < 3) return null;
  // Lượt chép kỹ có viết dấu câu. Các mẫu so trên chữ trơn, riêng dấu hỏi cuối câu thì đã đủ rõ.
  const said = fold(text).replace(/[.,;:!?…"“”]+(?=\s|$)/g, '');
  if (DECIDE.test(said) && !NOT_DECIDED.test(said)) return 'de_nghi_chot';
  if (ASK.test(said) || /\?["”]?$/.test(text)) return 'cau_hoi';
  const task = readTask(text, [...people], today);
  if (ASSIGN.test(said) || ((task.ownerId || findDue(text, today)) && new RegExp(`\\b(?:${DO})\\b`).test(said))) return 'next_step';
  if (TROUBLE.test(said)) return 'van_de';
  return null;
}

/** Dòng gõ trong lúc câu này được nói, hoặc ngay sau đó, thì nhiều khả năng ghi lại chính câu này. */
const NOTE_LAG_MS = 90_000;

/**
 * Các câu nghe thấy nhưng chưa ghi, theo thứ tự được nói. Danh sách được tính lại mỗi lần:
 * vừa gõ bù điều đã nói thì câu đó tự biến khỏi danh sách.
 */
export function unrecorded(doc: MeetingDoc, today: Date): Heard[] {
  const people = list(doc, 'person');
  const notes = list(doc, 'note').map((note) => ({ words: new Set(keywords(note.text)), at: stampMs(note.at) }));
  const questions = list(doc, 'item').map((item) => ({ words: new Set(keywords(item.text)), at: null }));
  const settled = [...list(doc, 'answer'), ...list(doc, 'nextStep')].map((entry) => ({ words: new Set(keywords(entry.text)), at: null }));

  const found: Heard[] = [];
  for (const segment of segmentsOf(doc)) {
    if (segment.review) continue;
    const text = saidIn(doc, segment);
    const kind = kindOfSpeech(text, people, today);
    if (!kind) continue;
    const words = new Set(keywords(text));
    const recording = get(doc, 'recording', segment.recordingId)!;
    const from = recording.source === 'file' ? null : recording.startedAt + segment.startMs;
    // Câu hỏi trong agenda không phải là câu trả lời: nghe thấy quyết định thì vẫn phải nhắc dù câu hỏi đã có sẵn.
    const known = kind === 'cau_hoi' || kind === 'van_de' ? [...notes, ...questions] : [...notes, ...settled];
    if (known.some((entry) => covers(entry, words, from))) continue;
    if (found.some((entry) => entry.kind === kind && share(new Set(keywords(entry.text)), words) >= 0.8)) continue;
    found.push({ segment, text, kind });
  }
  return found;
}

function covers(entry: { words: Set<string>; at: number | null }, words: Set<string>, saidAt: number | null): boolean {
  const near = entry.at !== null && saidAt !== null && entry.at >= saidAt - 5_000 && entry.at <= saidAt + NOTE_LAG_MS;
  return share(entry.words, words) >= (near ? 0.5 : 0.7);
}

/** Phần từ khóa chung, tính trên câu ngắn hơn. Câu quá ngắn thì phải trùng ít nhất hai từ. */
function share(a: Set<string>, b: Set<string>): number {
  let both = 0;
  for (const word of a) if (b.has(word)) both += 1;
  return both < 2 ? 0 : both / Math.min(a.size, b.size);
}
