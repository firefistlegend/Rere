import type { Stamp } from './clock.ts';
import type { MeetingDoc } from './doc.ts';
import { byAt, byOrder, get, list, meetingOf } from './doc.ts';
import type { Answer, Confirmation, Item, NextStep, Note, Topic } from './model.ts';
import { keywords } from './text.ts';

/** Ba trạng thái trong spec. Trạng thái luôn được tính ra, không lưu. */
export type Status = 'mo' | 'cho_chot' | 'da_chot';
/** Cách xử lý một mục chưa chốt được. */
export type Handling = 'next_step' | 'chua_giai_quyet';

export interface ItemView {
  item: Item;
  status: Status;
  /** null khi mục đã chốt hoặc chưa ai xử lý. */
  handling: Handling | null;
  /** Câu trả lời còn hiệu lực, mới nhất ở cuối. */
  answers: Answer[];
  rejected: Answer[];
  /** Có khi và chỉ khi mục đã chốt. */
  confirmation: Confirmation | null;
  nextSteps: NextStep[];
  /** Có dòng đề nghị chốt mà người chủ trì chưa bấm. */
  closeProposed: boolean;
}

export function viewItem(doc: MeetingDoc, item: Item): ItemView {
  const all = list(doc, 'answer').filter((answer) => answer.itemId === item.id).sort(byAt);
  const answers = all.filter((answer) => !answer.rejectedAt);
  const lastAnswerAt: Stamp = answers.at(-1)?.at ?? '';
  const nextSteps = list(doc, 'nextStep').filter((step) => step.itemId === item.id).sort(byAt);

  const confirmation =
    list(doc, 'confirmation')
      .filter((entry) => entry.itemId === item.id)
      .sort(byAt)
      .findLast((entry) => holds(entry, answers, lastAnswerAt)) ?? null;

  if (confirmation) {
    return {
      item, status: 'da_chot', handling: null, answers, confirmation, nextSteps, closeProposed: false,
      rejected: all.filter((answer) => answer.rejectedAt),
    };
  }

  const stepAt = nextSteps.filter((step) => step.ownerId && step.text && !step.done && step.at > lastAnswerAt).at(-1)?.at;
  const unresolvedAt = item.unresolvedAt && item.unresolvedAt > lastAnswerAt ? item.unresolvedAt : undefined;
  let handling: Handling | null = null;
  if (stepAt && (!unresolvedAt || stepAt > unresolvedAt)) handling = 'next_step';
  else if (unresolvedAt) handling = 'chua_giai_quyet';

  const lastDecisionAt = list(doc, 'confirmation')
    .filter((entry) => entry.itemId === item.id)
    .reduce<Stamp>((max, entry) => maxStamp(max, entry.at, entry.revokedAt), '');
  const closeProposed =
    answers.length > 0 &&
    list(doc, 'note').some(
      (note) => note.kind === 'de_nghi_chot' && note.itemId === item.id && note.at > lastDecisionAt,
    );

  return {
    item,
    status: answers.length > 0 ? 'cho_chot' : 'mo',
    handling,
    answers,
    confirmation: null,
    nextSteps,
    closeProposed,
    rejected: all.filter((answer) => answer.rejectedAt),
  };
}

/** Đã chốt cần đủ: câu trả lời được chọn, người trả lời, người bấm chốt và người đồng ý. */
function holds(entry: Confirmation, answers: Answer[], lastAnswerAt: Stamp): boolean {
  if (entry.revokedAt || !entry.closedBy || entry.agreed.length === 0) return false;
  const answer = answers.find((candidate) => candidate.id === entry.answerId);
  return !!answer && !!answer.personId && answer.text === entry.answerText && lastAnswerAt <= entry.at;
}

function maxStamp(...stamps: (Stamp | null)[]): Stamp {
  return stamps.reduce<Stamp>((max, stamp) => (stamp && stamp > max ? stamp : max), '');
}

/**
 * Dòng được xếp là câu hỏi hay vấn đề nhưng gắn vào một mục đã có, nên không tạo ra mục hay câu trả lời nào.
 * Phải hiện chúng ở thẻ của mục và trong recap, nếu không thì điều vừa gõ sẽ bị bỏ quên. Dòng chỉ hỏi lại đúng câu cũ thì thôi.
 */
export function remarksOf(doc: MeetingDoc, itemId?: string): Note[] {
  return list(doc, 'note')
    .filter((note) => {
      if (note.status !== 'sorted' || (note.kind !== 'van_de' && note.kind !== 'cau_hoi')) return false;
      const item = get(doc, 'item', note.itemId);
      return !!item && item.noteId !== note.id && (!itemId || item.id === itemId) && keywords(note.text).some((word) => !keywords(item.text).includes(word));
    })
    .sort(byAt);
}

export interface TopicView {
  topic: Topic;
  items: ItemView[];
  discussed: boolean;
}

export interface Board {
  topics: TopicView[];
  /** Nhóm Phát sinh. */
  extra: ItemView[];
  all: ItemView[];
  /** Mục chưa chốt trong các topic đã bàn và nhóm Phát sinh: con số luôn hiện trên thanh cố định. */
  open: ItemView[];
  /** Mục chưa chốt và chưa ai xử lý. */
  unhandled: ItemView[];
  /** Topic chưa bàn tới. */
  untouched: TopicView[];
}

export function boardOf(doc: MeetingDoc): Board {
  const views = list(doc, 'item').sort(byOrder).map((item) => viewItem(doc, item));
  const topicList = list(doc, 'topic').sort(byOrder);
  const known = new Set(topicList.map((topic) => topic.id));
  const topics = topicList.map((topic): TopicView => {
    const items = views.filter((view) => view.item.topicId === topic.id);
    return { topic, items, discussed: !!topic.startedAt || items.some(touched) };
  });
  const extra = views.filter((view) => !view.item.topicId || !known.has(view.item.topicId));
  const reached = [...topics.filter((topic) => topic.discussed).flatMap((topic) => topic.items), ...extra];
  const open = reached.filter((view) => view.status !== 'da_chot');
  return {
    topics,
    extra,
    all: [...topics.flatMap((topic) => topic.items), ...extra],
    open,
    unhandled: open.filter((view) => view.handling === null),
    untouched: topics.filter((topic) => !topic.discussed),
  };
}

function touched(view: ItemView): boolean {
  return view.item.source === 'note' || view.answers.length > 0 || view.nextSteps.length > 0 || !!view.confirmation || !!view.item.unresolvedAt;
}

export type ReminderTrigger = 'chuyen_topic' | 'con_10_phut' | 'ket_thuc';
export type ReminderRule = 'khong_nhac' | 'nhac' | 'phai_chon' | 'hien_danh_sach' | 'khong_hien';

/** Bảng nhắc nhở trong spec, chép nguyên từng ô. */
export function reminderRule(view: Pick<ItemView, 'status' | 'handling'>, trigger: ReminderTrigger): ReminderRule {
  if (view.status === 'da_chot') return trigger === 'ket_thuc' ? 'khong_hien' : 'khong_nhac';
  if (view.handling === 'next_step') return trigger === 'ket_thuc' ? 'hien_danh_sach' : 'khong_nhac';
  if (view.handling === 'chua_giai_quyet') {
    return trigger === 'chuyen_topic' ? 'khong_nhac' : trigger === 'con_10_phut' ? 'nhac' : 'hien_danh_sach';
  }
  return trigger === 'ket_thuc' ? 'phai_chon' : 'nhac';
}

/** Các mục phải nhắc. Khi chuyển topic thì chỉ xét topic vừa rời. */
export function itemsToRemind(board: Board, trigger: ReminderTrigger, leavingTopicId: string | null = null): ItemView[] {
  const scope =
    trigger === 'chuyen_topic' ? board.open.filter((view) => view.item.topicId === leavingTopicId) : board.open;
  return scope.filter((view) => {
    const rule = reminderRule(view, trigger);
    return rule === 'nhac' || rule === 'phai_chon';
  });
}

export function canEnd(board: Board): boolean {
  return itemsToRemind(board, 'ket_thuc').length === 0;
}

export interface Timing {
  /** null khi cuộc họp không có thời lượng dự kiến. */
  plannedMs: number | null;
  elapsedMs: number;
  leftMs: number | null;
  topicPlannedMs: number | null;
  topicSpentMs: number;
  topicOver: boolean;
}

export function plannedMinutes(doc: MeetingDoc): number | null {
  const planned = meetingOf(doc).plannedMinutes;
  if (planned) return planned;
  const total = list(doc, 'topic').reduce((sum, topic) => sum + (topic.minutes ?? 0), 0);
  return total || null;
}

export function timingOf(doc: MeetingDoc, now: number): Timing {
  const meeting = meetingOf(doc);
  const minutes = plannedMinutes(doc);
  const plannedMs = minutes ? minutes * 60_000 : null;
  const until = meeting.endedAt ?? now;
  const elapsedMs = meeting.startedAt ? Math.max(0, until - meeting.startedAt) : 0;
  const topic = get(doc, 'topic', meeting.currentTopicId);
  const running = topic && meeting.topicSince && !meeting.endedAt ? Math.max(0, now - meeting.topicSince) : 0;
  const topicSpentMs = (topic?.spentMs ?? 0) + running;
  const topicPlannedMs = topic?.minutes ? topic.minutes * 60_000 : null;
  return {
    plannedMs,
    elapsedMs,
    leftMs: plannedMs === null ? null : plannedMs - elapsedMs,
    topicPlannedMs,
    topicSpentMs,
    topicOver: topicPlannedMs !== null && topicSpentMs > topicPlannedMs,
  };
}

/** Đến lúc nhắc "còn 10 phút" chưa. Cuộc họp dự kiến từ 10 phút trở xuống thì không nhắc kiểu này. */
export function tenMinuteDue(doc: MeetingDoc, now: number): boolean {
  const meeting = meetingOf(doc);
  if (!meeting.startedAt || meeting.endedAt || meeting.tenMinuteReminderAt) return false;
  const { plannedMs, leftMs } = timingOf(doc, now);
  return plannedMs !== null && plannedMs > 600_000 && leftMs !== null && leftMs <= 600_000;
}
