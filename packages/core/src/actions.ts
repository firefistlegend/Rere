import type { AgendaTopic } from './agenda.ts';
import type { MeetingDoc } from './doc.ts';
import { byAt, byOrder, Editor, emptyDoc, get, list, meetingOf } from './doc.ts';
import type { Clock } from './clock.ts';
import type { Attachment, ItemKind, Meeting, NoteKind } from './model.ts';
import { dueLabel } from './dates.ts';
import { findPerson, readLine, readTask } from './shorthand.ts';
import { boardOf, viewItem } from './status.ts';
import { squash, upperFirst } from './text.ts';

export function newMeeting(clock: Clock, fields: Partial<Omit<Meeting, 'id'>> = {}, newId?: () => string): Editor {
  const id = (newId ?? (() => crypto.randomUUID()))();
  const ed = new Editor(emptyDoc(id), clock, newId);
  ed.create(
    'meeting',
    {
      kind: 'meeting',
      title: '',
      context: '',
      outcome: '',
      plannedMinutes: null,
      scheduledFor: null,
      hostId: null,
      previousId: null,
      createdAt: Date.now(),
      startedAt: null,
      endedAt: null,
      currentTopicId: null,
      topicSince: null,
      tenMinuteReminderAt: null,
      recapNote: '',
      ...fields,
    },
    id,
  );
  return ed;
}

export function setMeeting(ed: Editor, fields: Partial<Omit<Meeting, 'id'>>): void {
  ed.set('meeting', ed.doc.id, fields);
}

// Trước buổi họp

export function addPerson(ed: Editor, name: string): string | null {
  const clean = squash(name);
  if (!clean) return null;
  const known = list(ed.doc, 'person').find((person) => person.name.toLocaleLowerCase('vi') === clean.toLocaleLowerCase('vi'));
  if (known) return known.id;
  const id = ed.create('person', { name: clean, order: nextOrder(list(ed.doc, 'person')) });
  if (!meetingOf(ed.doc).hostId) setMeeting(ed, { hostId: id });
  return id;
}

export function removePerson(ed: Editor, id: string): void {
  ed.remove('person', id);
  if (meetingOf(ed.doc).hostId === id) {
    setMeeting(ed, { hostId: list(ed.doc, 'person').sort(byOrder)[0]?.id ?? null });
  }
}

export function addTopic(ed: Editor, topic: AgendaTopic, order = nextOrder(list(ed.doc, 'topic'))): string {
  const id = ed.create('topic', {
    title: topic.title,
    output: topic.output,
    minutes: topic.minutes,
    order,
    startedAt: null,
    spentMs: 0,
  });
  for (const text of topic.items) addItem(ed, { topicId: id, text, kind: 'point', source: 'agenda' });
  return id;
}

export function addAgenda(ed: Editor, topics: readonly AgendaTopic[]): void {
  for (const topic of topics) addTopic(ed, topic);
}

export function removeTopic(ed: Editor, id: string): void {
  for (const item of list(ed.doc, 'item')) if (item.topicId === id) removeItem(ed, item.id);
  for (const file of list(ed.doc, 'attachment')) if (file.topicId === id) ed.set('attachment', file.id, { topicId: null });
  if (meetingOf(ed.doc).currentTopicId === id) setMeeting(ed, { currentTopicId: null, topicSince: null });
  ed.remove('topic', id);
}

/** Đổi chỗ một dòng lên hoặc xuống trong nhóm của nó. */
export function move(ed: Editor, entity: 'topic' | 'item', id: string, step: -1 | 1): void {
  const self = get(ed.doc, entity, id);
  if (!self) return;
  const siblings = (
    entity === 'topic'
      ? list(ed.doc, 'topic')
      : list(ed.doc, 'item').filter((item) => item.topicId === (self as { topicId: string | null }).topicId)
  ).sort(byOrder);
  const other = siblings[siblings.findIndex((entry) => entry.id === id) + step];
  if (!other) return;
  ed.set(entity, id, { order: other.order });
  ed.set(entity, other.id, { order: self.order });
}

export function addItem(
  ed: Editor,
  fields: { topicId: string | null; text: string; kind: ItemKind; source: 'agenda' | 'note' | 'carry'; noteId?: string; carriedNote?: string },
): string {
  return ed.create('item', {
    topicId: fields.topicId,
    text: squash(fields.text),
    kind: fields.kind,
    source: fields.source,
    noteId: fields.noteId ?? null,
    order: nextOrder(list(ed.doc, 'item')),
    at: ed.clock.now(),
    unresolvedAt: null,
    unresolvedReason: '',
    carriedNote: fields.carriedNote ?? '',
  });
}

/** Xóa một mục. Ghi chú gốc của các dòng liên quan được giữ và quay về nhóm "Cần xếp". */
export function removeItem(ed: Editor, id: string): void {
  dropItem(ed, id, null);
}

export function addAttachment(ed: Editor, fields: Omit<Attachment, 'id' | 'order' | 'deleted'>): string {
  return ed.create('attachment', { ...fields, order: nextOrder(list(ed.doc, 'attachment')) });
}

export type MissingField = 'title' | 'outcome';

/** Những ô còn thiếu khiến cuộc họp chưa bắt đầu được. */
export function missingToStart(doc: MeetingDoc): MissingField[] {
  const meeting = meetingOf(doc);
  const missing: MissingField[] = [];
  if (!meeting.title.trim()) missing.push('title');
  if (!meeting.outcome.trim()) missing.push('outcome');
  return missing;
}

// Trong buổi họp

export function startMeeting(ed: Editor, now: number): void {
  if (missingToStart(ed.doc).length > 0) throw new Error('Cuộc họp còn thiếu tên hoặc outcome');
  if (meetingOf(ed.doc).startedAt) return;
  // Topic có output mà không có mục con thì chính output là mục cần chốt.
  for (const topic of list(ed.doc, 'topic')) {
    const hasItems = list(ed.doc, 'item').some((item) => item.topicId === topic.id);
    if (topic.output.trim() && !hasItems) {
      addItem(ed, { topicId: topic.id, text: topic.output, kind: 'output', source: 'agenda' });
    }
  }
  setMeeting(ed, { startedAt: now });
  const first = list(ed.doc, 'topic').sort(byOrder)[0];
  if (first) goToTopic(ed, first.id, now);
}

export function goToTopic(ed: Editor, topicId: string | null, now: number): void {
  const meeting = meetingOf(ed.doc);
  if (meeting.currentTopicId === topicId) return;
  leaveTopic(ed, now);
  const topic = get(ed.doc, 'topic', topicId);
  if (topic && !topic.startedAt) ed.set('topic', topic.id, { startedAt: now });
  setMeeting(ed, { currentTopicId: topicId, topicSince: topicId ? now : null });
}

function leaveTopic(ed: Editor, now: number): void {
  const { currentTopicId, topicSince } = meetingOf(ed.doc);
  const topic = get(ed.doc, 'topic', currentTopicId);
  if (topic && topicSince) ed.set('topic', topic.id, { spentMs: topic.spentMs + Math.max(0, now - topicSince) });
}

/** Ghi lại dòng vừa gõ, đúng từng chữ. Việc phân loại diễn ra sau, nên không bao giờ làm chậm thao tác gõ. */
export function addNote(ed: Editor, text: string, focusItemId: string | null = null): string {
  return ed.create('note', {
    text,
    topicId: meetingOf(ed.doc).currentTopicId,
    at: ed.clock.now(),
    status: 'pending',
    by: null,
    kind: null,
    itemId: null,
    focusItemId,
  });
}

export interface Classification {
  kind: NoteKind;
  /** Mục liên quan: id của mục, 'moi' để tạo mục mới, 'khong_chac' khi không đủ chắc. */
  itemId: string | 'moi' | 'khong_chac';
  /** null là nhóm Phát sinh. */
  topicId: string | null;
  speakerId: string | null;
  ownerId: string | null;
  due: string | null;
}

export type Sorter = 'shorthand' | 'rule' | 'ai' | 'user';

/**
 * Áp kết quả phân loại cho một ghi chú. Gọi lại với kết quả khác thì những gì ghi chú này
 * từng tạo ra được gỡ đi trước. Không có nhánh nào ở đây chốt mục: chỉ `closeItem` làm việc đó.
 */
export function sortNote(ed: Editor, noteId: string, result: Classification, by: Sorter, today: Date): boolean {
  const note = get(ed.doc, 'note', noteId);
  if (!note) return false;
  const people = list(ed.doc, 'person');
  const facts = readLine(note.text, people, today);
  const target = get(ed.doc, 'item', result.itemId);
  const own = list(ed.doc, 'item').find((item) => item.noteId === noteId);

  const unsure = () => {
    undoNote(ed, noteId, null);
    ed.set('note', noteId, { status: 'unsure', by, kind: result.kind, itemId: null });
    return false;
  };
  const needsItem = result.kind === 'cau_tra_loi' || result.kind === 'de_nghi_chot';
  if (result.itemId === 'khong_chac') return unsure();
  if (needsItem && (!target || target.id === own?.id)) return unsure();
  // Mục đã chốt chỉ mở lại khi người dùng chủ động, không phải vì AI hay quy tắc đoán.
  if (target && (by === 'ai' || by === 'rule') && result.kind !== 'next_step' && viewItem(ed.doc, target).status === 'da_chot') {
    return unsure();
  }

  undoNote(ed, noteId, target?.id ?? null);
  const topicId = result.topicId && get(ed.doc, 'topic', result.topicId) ? result.topicId : null;
  let itemId = target?.id ?? null;
  // Mốc của câu trả lời và next step là mốc gõ dòng, trừ khi người dùng xếp lại sau đó.
  const at = by === 'user' ? ed.clock.now() : note.at;

  switch (result.kind) {
    case 'cau_hoi':
    case 'van_de':
      itemId ??= addItem(ed, {
        topicId,
        text: upperFirst(result.kind === 'cau_hoi' && !/[?.!…]$/u.test(facts.text) ? `${facts.text}?` : facts.text),
        kind: result.kind === 'cau_hoi' ? 'question' : 'issue',
        source: 'note',
        noteId,
      });
      break;
    case 'cau_tra_loi':
      ed.create('answer', { itemId: itemId!, text: facts.text, personId: result.speakerId, noteId, at, rejectedAt: null });
      break;
    case 'de_nghi_chot': {
      const said = facts.text.replace(/^(?:ok|oke|okay|vậy|thế|rồi)?[\s,]*(?:chốt|thống nhất|đồng ý|duyệt|quyết)(?:\s+(?:là|phương án|luôn|nhé|nha|rồi|vậy))*[\s,:]*/iu, '');
      if (said && viewItem(ed.doc, target!).answers.length === 0) {
        ed.create('answer', { itemId: itemId!, text: said, personId: result.speakerId, noteId, at, rejectedAt: null });
      }
      break;
    }
    case 'next_step': {
      const task = readTask(facts.text, people, today);
      ed.create('nextStep', {
        itemId,
        topicId: itemId ? null : topicId,
        text: task.text,
        ownerId: result.ownerId ?? facts.ownerId ?? task.ownerId,
        due: result.due ?? facts.due ?? task.due,
        done: false,
        noteId,
        at,
      });
      break;
    }
    case 'ghi_chu':
      break;
  }
  ed.set('note', noteId, { status: 'sorted', by, kind: result.kind, itemId });
  return true;
}

export function markUnsure(ed: Editor, noteId: string, by: Sorter): void {
  undoNote(ed, noteId, null);
  ed.set('note', noteId, { status: 'unsure', by, kind: null, itemId: null });
}

/** Gỡ những gì một ghi chú đã tạo ra. Dòng khác đang gắn vào mục bị gỡ thì về nhóm "Cần xếp". */
function undoNote(ed: Editor, noteId: string, keepItemId: string | null): void {
  for (const answer of list(ed.doc, 'answer')) if (answer.noteId === noteId) ed.remove('answer', answer.id);
  for (const step of list(ed.doc, 'nextStep')) if (step.noteId === noteId) ed.remove('nextStep', step.id);
  for (const item of list(ed.doc, 'item')) {
    if (item.noteId === noteId && item.id !== keepItemId) dropItem(ed, item.id, noteId);
  }
}

function dropItem(ed: Editor, itemId: string, exceptNoteId: string | null): void {
  for (const answer of list(ed.doc, 'answer')) if (answer.itemId === itemId) ed.remove('answer', answer.id);
  for (const step of list(ed.doc, 'nextStep')) if (step.itemId === itemId) ed.remove('nextStep', step.id);
  for (const note of list(ed.doc, 'note')) {
    if (note.itemId === itemId && note.id !== exceptNoteId) {
      ed.set('note', note.id, { status: 'unsure', by: 'user', itemId: null });
    }
  }
  ed.remove('item', itemId);
}

export function removeNote(ed: Editor, noteId: string): void {
  undoNote(ed, noteId, null);
  ed.remove('note', noteId);
}

export function addAnswer(ed: Editor, itemId: string, text: string, personId: string | null): string | null {
  const clean = squash(text);
  if (!clean) return null;
  return ed.create('answer', { itemId, text: clean, personId, noteId: null, at: ed.clock.now(), rejectedAt: null });
}

export function rejectAnswer(ed: Editor, answerId: string): void {
  ed.set('answer', answerId, { rejectedAt: ed.clock.now() });
}

export interface CloseInput {
  answerId: string;
  personId: string;
  closedBy: string;
  agreed: string[];
}

/** Chốt một mục. Chỉ được gọi khi người chủ trì bấm nút. */
export function closeItem(ed: Editor, itemId: string, input: CloseInput): void {
  const answer = get(ed.doc, 'answer', input.answerId);
  if (!answer || answer.itemId !== itemId || answer.rejectedAt) throw new Error('Cần chọn một câu trả lời');
  if (!get(ed.doc, 'person', input.personId)) throw new Error('Cần ghi người trả lời');
  if (!get(ed.doc, 'person', input.closedBy)) throw new Error('Cần ghi người chốt');
  const agreed = [...new Set(input.agreed)].filter((id) => get(ed.doc, 'person', id));
  if (agreed.length === 0) throw new Error('Cần ít nhất một người đồng ý');
  if (answer.personId !== input.personId) ed.set('answer', answer.id, { personId: input.personId });
  ed.create('confirmation', {
    itemId,
    answerId: answer.id,
    answerText: answer.text,
    closedBy: input.closedBy,
    agreed,
    at: ed.clock.now(),
    revokedAt: null,
  });
}

/** Mở lại mục đã chốt. Bỏ luôn câu trả lời cũ thì mục về Mở, giữ lại thì về Chờ chốt. */
export function reopenItem(ed: Editor, itemId: string, keepAnswer: boolean): void {
  const item = get(ed.doc, 'item', itemId);
  if (!item) return;
  const { confirmation } = viewItem(ed.doc, item);
  if (!confirmation) return;
  ed.set('confirmation', confirmation.id, { revokedAt: ed.clock.now() });
  if (!keepAnswer) for (const answer of viewItem(ed.doc, item).answers) rejectAnswer(ed, answer.id);
}

export function markUnresolved(ed: Editor, itemId: string, reason = ''): void {
  ed.set('item', itemId, { unresolvedAt: ed.clock.now(), unresolvedReason: squash(reason) });
}

export function markAllUnresolved(ed: Editor): number {
  const items = boardOf(ed.doc).unhandled;
  for (const view of items) markUnresolved(ed, view.item.id);
  return items.length;
}

export function addNextStep(
  ed: Editor,
  fields: { itemId: string | null; topicId?: string | null; text: string; ownerId: string; due: string | null },
): string {
  const text = squash(fields.text);
  if (!text) throw new Error('Cần ghi việc phải làm');
  if (!get(ed.doc, 'person', fields.ownerId)) throw new Error('Cần chọn người phụ trách');
  return ed.create('nextStep', {
    itemId: fields.itemId,
    topicId: fields.topicId ?? null,
    text,
    ownerId: fields.ownerId,
    due: fields.due,
    done: false,
    noteId: null,
    at: ed.clock.now(),
  });
}

export function endMeeting(ed: Editor, now: number): void {
  const meeting = meetingOf(ed.doc);
  if (!meeting.startedAt) throw new Error('Cuộc họp chưa bắt đầu');
  if (meeting.endedAt) return;
  if (boardOf(ed.doc).unhandled.length > 0) throw new Error('Còn mục chưa chọn cách xử lý');
  leaveTopic(ed, now);
  setMeeting(ed, { endedAt: now, currentTopicId: null, topicSince: null });
}

// Sau buổi họp

export interface CarryRow {
  id: string;
  kind: 'item' | 'nextStep' | 'topic';
  text: string;
  /** Diễn biến ở buổi này, để buổi sau biết đang ở đâu. */
  note: string;
}

/** Mọi thứ phải mang sang buổi sau: mục chưa chốt, next step chưa xong và topic chưa bàn. */
export function carryRows(doc: MeetingDoc, today: Date): CarryRow[] {
  const board = boardOf(doc);
  const name = (id: string | null) => get(doc, 'person', id)?.name ?? '';
  const stepText = (step: { ownerId: string | null; text: string; due: string | null }) =>
    [name(step.ownerId) ? `${name(step.ownerId)}: ${step.text}` : step.text, step.due ? `hạn ${dueLabel(step.due, today)}` : '']
      .filter(Boolean)
      .join(', ');

  const rows: CarryRow[] = board.open.map((view) => {
    const last = view.answers.at(-1);
    const parts = [
      last ? `${name(last.personId) ? `${name(last.personId)} trả lời` : 'Đã có ý kiến'}: ${last.text}` : '',
      ...view.nextSteps.filter((step) => !step.done).map(stepText),
      view.handling === 'chua_giai_quyet' && view.item.unresolvedReason ? `Lý do: ${view.item.unresolvedReason}` : '',
    ];
    return { id: view.item.id, kind: 'item', text: view.item.text, note: parts.filter(Boolean).join('. ') };
  });
  const openIds = new Set(board.open.map((view) => view.item.id));
  for (const step of list(doc, 'nextStep').sort(byAt)) {
    if (step.done || (step.itemId && openIds.has(step.itemId))) continue;
    rows.push({ id: step.id, kind: 'nextStep', text: stepText(step), note: 'Next step từ buổi trước' });
  }
  for (const { topic, items } of board.untouched) {
    rows.push({ id: topic.id, kind: 'topic', text: topic.title, note: items.map((view) => view.item.text).join('; ') });
  }
  return rows;
}

export function nextMeeting(doc: MeetingDoc, clock: Clock, keep: ReadonlySet<string>, today: Date, newId?: () => string): Editor {
  const from = meetingOf(doc);
  const ed = newMeeting(clock, { title: from.title, context: from.context, plannedMinutes: from.plannedMinutes, previousId: doc.id }, newId);
  copyPeople(doc, ed);
  const rows = carryRows(doc, today).filter((row) => keep.has(row.id));
  const loose = rows.filter((row) => row.kind !== 'topic');
  if (loose.length > 0) {
    const topicId = addTopic(ed, { title: 'Việc từ buổi trước', minutes: null, output: '', items: [] });
    for (const row of loose) {
      addItem(ed, { topicId, text: row.text, kind: 'point', source: 'carry', carriedNote: row.note });
    }
  }
  for (const row of rows.filter((entry) => entry.kind === 'topic')) copyTopic(doc, ed, row.id, true);
  return ed;
}

/** Tạo mẫu từ một cuộc họp, hoặc tạo cuộc họp từ một mẫu: chép phần soạn trước, bỏ mọi diễn biến. */
export function copyPlan(doc: MeetingDoc, clock: Clock, kind: Meeting['kind'], newId?: () => string): Editor {
  const from = meetingOf(doc);
  const ed = newMeeting(
    clock,
    { kind, title: from.title, context: from.context, outcome: from.outcome, plannedMinutes: from.plannedMinutes },
    newId,
  );
  copyPeople(doc, ed);
  for (const topic of list(doc, 'topic').sort(byOrder)) copyTopic(doc, ed, topic.id);
  for (const file of list(doc, 'attachment').sort(byOrder)) {
    if (!file.topicId) addAttachment(ed, { ...pick(file), topicId: null });
  }
  return ed;
}

function copyPeople(doc: MeetingDoc, ed: Editor): void {
  const host = get(doc, 'person', meetingOf(doc).hostId);
  for (const person of list(doc, 'person').sort(byOrder)) addPerson(ed, person.name);
  const same = host && findPerson(host.name, list(ed.doc, 'person'));
  if (same) setMeeting(ed, { hostId: same.id });
}

/** `everything`: mang cả mục được mang sang từ buổi trước đó, dùng khi topic chưa bàn được chuyển tiếp. */
function copyTopic(doc: MeetingDoc, ed: Editor, topicId: string, everything = false): void {
  const topic = get(doc, 'topic', topicId);
  if (!topic) return;
  const items = list(doc, 'item')
    .filter((item) => item.topicId === topicId && item.kind !== 'output' && (everything || item.source === 'agenda'))
    .sort(byOrder);
  const id = addTopic(ed, { title: topic.title, minutes: topic.minutes, output: topic.output, items: [] });
  for (const { text, source, carriedNote } of items) addItem(ed, { topicId: id, text, kind: 'point', source, carriedNote });
  for (const file of list(doc, 'attachment').sort(byOrder)) {
    if (file.topicId === topicId) addAttachment(ed, { ...pick(file), topicId: id });
  }
}

function pick(file: Attachment): Omit<Attachment, 'id' | 'order' | 'deleted' | 'topicId'> {
  return { kind: file.kind, title: file.title, url: file.url, fileKey: file.fileKey, size: file.size };
}

function nextOrder(rows: readonly { order: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.order), 0) + 1;
}
