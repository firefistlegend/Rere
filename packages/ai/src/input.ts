import type { ItemView, LineFacts, MeetingDoc, Person, Status } from '@rere/core';
import { boardOf, byAt, get, list, readLine } from '@rere/core';

export interface InputItem {
  id: string;
  topicId: string | null;
  text: string;
  status: Status;
  lastAnswer: string | null;
}

/** Những gì cần biết để xếp một dòng vừa gõ. */
export interface ClassifyInput {
  line: string;
  facts: LineFacts;
  topics: { id: string; title: string }[];
  /** Mọi mục, kể cả mục đã chốt: mục đã chốt không được chọn làm đích. */
  items: InputItem[];
  people: Person[];
  currentTopicId: string | null;
  /** Mục đang được chọn trên màn hình lúc gõ. */
  focusItemId: string | null;
  /** Vài dòng gõ ngay trước đó, cũ trước mới sau. */
  recent: string[];
}

export function inputFor(doc: MeetingDoc, noteId: string, today: Date): ClassifyInput | null {
  const note = get(doc, 'note', noteId);
  if (!note) return null;
  const people = list(doc, 'person');
  const board = boardOf(doc);
  const facts = readLine(note.text, people, today);
  // Câu nhận từ bản ghi âm đã có loại do người dùng xác nhận, chỉ còn phải tìm mục liên quan.
  if (note.segmentId && note.status === 'pending') facts.kind ??= note.kind;
  const item = (view: ItemView): InputItem => ({
    id: view.item.id,
    topicId: view.item.topicId,
    text: view.item.text,
    status: view.status,
    lastAnswer: view.answers.at(-1)?.text ?? null,
  });
  return {
    line: note.text,
    facts,
    topics: board.topics.map(({ topic }) => ({ id: topic.id, title: topic.title })),
    items: board.all.filter((view) => view.item.noteId !== noteId).map(item),
    people,
    currentTopicId: note.topicId,
    focusItemId: note.focusItemId,
    recent: list(doc, 'note')
      .filter((other) => other.at < note.at)
      .sort(byAt)
      .slice(-3)
      .map((other) => other.text),
  };
}

export function openItems(input: ClassifyInput): InputItem[] {
  return input.items.filter((item) => item.status !== 'da_chot');
}
