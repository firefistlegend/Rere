import { findDue } from './dates.ts';
import type { NoteKind, Person } from './model.ts';
import { fold, squash } from './text.ts';

/** Những gì đọc được chắc chắn từ dòng gõ, chưa cần AI. */
export interface LineFacts {
  /** Ký hiệu người dùng gõ. Có ký hiệu thì ký hiệu luôn thắng AI. */
  symbol: '?' | '=' | '>' | null;
  kind: NoteKind | null;
  /** Nội dung đã bỏ ký hiệu, tên người nói và cụm hạn. */
  text: string;
  speakerId: string | null;
  ownerId: string | null;
  due: string | null;
  /** Tên có dạng người nói hoặc người phụ trách nhưng chưa có trong danh sách. */
  unknownName: string | null;
}

const PREFIX_KIND: Record<'?' | '=' | '>', NoteKind> = { '?': 'cau_hoi', '=': 'cau_tra_loi', '>': 'next_step' };
const NAME = '[\\p{Lu}][\\p{L}]*(?:\\s+[\\p{Lu}][\\p{L}]*){0,3}';
// Từ hay đứng trước dấu hai chấm mà không phải tên người.
const NOT_NAME = new Set(
  'luu y|ghi chu|note|link|vd|vi du|ket luan|van de|cau hoi|tra loi|chot|quyet dinh|next step|todo|rui ro|output|outcome|context|muc tieu|ngan sach|kho|deadline|han'.split('|'),
);

export function readLine(raw: string, people: readonly Person[], today: Date): LineFacts {
  let text = squash(raw);
  const facts: LineFacts = { symbol: null, kind: null, text, speakerId: null, ownerId: null, due: null, unknownName: null };

  const first = text.charAt(0);
  if (first === '?' || first === '=' || first === '>') {
    facts.symbol = first;
    facts.kind = PREFIX_KIND[first];
    text = text.slice(1).trimStart();
  }

  const tag = readTag(text, people);
  if (tag) {
    if (tag.person) {
      if (facts.kind === 'next_step' || facts.kind === null) facts.ownerId = tag.person.id;
      if (facts.kind !== 'next_step') facts.speakerId = tag.person.id;
    } else facts.unknownName = tag.name;
    text = squash(text.slice(0, tag.start) + ' ' + text.slice(tag.end)).replace(/^[:,]\s*/, '');
  }

  const speaker = readSpeaker(text, people);
  if (speaker) {
    if (speaker.person) {
      if (facts.kind === 'next_step') facts.ownerId ??= speaker.person.id;
      else facts.speakerId ??= speaker.person.id;
      text = text.slice(speaker.end).trimStart();
    } else facts.unknownName ??= speaker.name;
  }

  if (facts.kind === 'next_step') {
    const due = findDue(text, today);
    if (due) {
      facts.due = due.due;
      text = squash(text.slice(0, due.start) + ' ' + text.slice(due.end)).replace(/[\s,;.-]+$/u, '');
    }
  }
  facts.text = text;
  return facts;
}

/** Với dòng được xếp là next step mà không có ký hiệu: đọc thêm người phụ trách đứng đầu câu và hạn. */
export function readTask(text: string, people: readonly Person[], today: Date): { text: string; ownerId: string | null; due: string | null } {
  let body = text;
  let ownerId: string | null = null;
  const lead = matchPerson(body, people);
  if (lead) {
    ownerId = lead.person.id;
    body = body.slice(lead.end).replace(/^\s*(?:sẽ|phải|cần|nhớ|giúp|phụ trách|lo)?\s+/iu, '').trim();
  }
  const due = findDue(body, today);
  if (due) body = squash(body.slice(0, due.start) + ' ' + body.slice(due.end)).replace(/[\s,;.-]+$/u, '');
  return { text: body || text, ownerId, due: due?.due ?? null };
}

function readTag(text: string, people: readonly Person[]) {
  const at = text.search(/(?<![\p{L}\p{N}.])@\p{L}/u);
  if (at < 0) return null;
  const rest = text.slice(at + 1);
  const known = matchPerson(rest, people);
  if (known) return { person: known.person, name: known.person.name, start: at, end: at + 1 + known.end };
  const name = /^[\p{L}\p{N}_]+/u.exec(rest)?.[0] ?? '';
  return { person: null, name, start: at, end: at + 1 + name.length };
}

function readSpeaker(text: string, people: readonly Person[]) {
  const colon = /^([^:：]{1,30})[:：]\s*/u.exec(text);
  if (!colon) return null;
  const name = squash(colon[1] ?? '');
  const person = findPerson(name, people);
  if (person) return { person, name, end: colon[0].length };
  if (new RegExp(`^${NAME}$`, 'u').test(name) && !NOT_NAME.has(fold(name))) return { person: null, name, end: 0 };
  return null;
}

/** Người có tên đứng đầu câu. Tên dài được thử trước để "Minh Anh" không bị hiểu là "Minh". */
const TITLE = /^(?:anh|chị|em|bạn|cô|chú|bác|ông|bà|thầy|sếp)\s+/iu;

/** Người có tên ở đầu câu, kể cả khi gọi kèm "anh", "chị". Có người tên Anh thì "Anh Minh" vẫn hiểu là Minh. */
function matchPerson(text: string, people: readonly Person[]): { person: Person; end: number } | null {
  const plain = matchName(text, people);
  const title = TITLE.exec(text)?.[0].length ?? 0;
  const called = title > 0 ? matchName(text.slice(title), people) : null;
  if (called && title + called.end > (plain?.end ?? 0)) return { person: called.person, end: title + called.end };
  return plain;
}

function matchName(text: string, people: readonly Person[]): { person: Person; end: number } | null {
  const folded = fold(text);
  if (folded.length !== text.length) return null;
  const names = [...new Set(people.flatMap((person) => [fold(person.name), lastName(person)]))]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (!folded.startsWith(name) || /[\p{L}\p{N}]/u.test(text.charAt(name.length))) continue;
    const person = findPerson(name, people);
    if (person) return { person, end: name.length };
  }
  return null;
}

/** So tên bỏ dấu, chấp nhận gọi bằng tên cuối nếu chỉ có một người như vậy. */
export function findPerson(name: string, people: readonly Person[]): Person | null {
  const wanted = fold(squash(name));
  if (!wanted) return null;
  const exact = people.filter((person) => fold(person.name) === wanted);
  if (exact.length === 1) return exact[0]!;
  const byLast = people.filter((person) => lastName(person) === wanted);
  return exact.length === 0 && byLast.length === 1 ? byLast[0]! : null;
}

function lastName(person: Person): string {
  return fold(person.name).split(' ').at(-1) ?? '';
}
