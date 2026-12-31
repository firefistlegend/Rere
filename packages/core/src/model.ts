import type { Stamp } from './clock.ts';

/** Loại của một dòng gõ, theo khuôn kết quả trong spec. */
export type NoteKind = 'cau_hoi' | 'van_de' | 'cau_tra_loi' | 'next_step' | 'de_nghi_chot' | 'ghi_chu';

export const NOTE_KINDS: readonly NoteKind[] = [
  'cau_hoi',
  'van_de',
  'cau_tra_loi',
  'next_step',
  'de_nghi_chot',
  'ghi_chu',
];

export interface Base {
  id: string;
  deleted?: boolean;
}

export interface Meeting extends Base {
  kind: 'meeting' | 'template';
  title: string;
  context: string;
  outcome: string;
  /** Tổng thời gian dự kiến, tính bằng phút. null thì lấy tổng thời lượng các topic. */
  plannedMinutes: number | null;
  /** Ngày giờ dự kiến, dạng `YYYY-MM-DDTHH:mm`. */
  scheduledFor: string | null;
  hostId: string | null;
  previousId: string | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  currentTopicId: string | null;
  topicSince: number | null;
  tenMinuteReminderAt: number | null;
  recapNote: string;
  /** Lúc người dùng xác nhận mọi người đã đồng ý cho ghi âm. */
  recordConsentAt?: number | null;
}

export interface Person extends Base {
  name: string;
  order: number;
}

export interface Topic extends Base {
  title: string;
  output: string;
  minutes: number | null;
  order: number;
  startedAt: number | null;
  spentMs: number;
}

export type ItemKind = 'output' | 'point' | 'question' | 'issue';

export interface Item extends Base {
  /** null nghĩa là nhóm Phát sinh. */
  topicId: string | null;
  text: string;
  kind: ItemKind;
  source: 'agenda' | 'note' | 'carry';
  noteId: string | null;
  order: number;
  at: Stamp;
  unresolvedAt: Stamp | null;
  unresolvedReason: string;
  /** Diễn biến ở buổi trước, chỉ có khi mục được mang sang. */
  carriedNote: string;
}

export interface Answer extends Base {
  itemId: string;
  text: string;
  personId: string | null;
  noteId: string | null;
  at: Stamp;
  rejectedAt: Stamp | null;
}

export interface Confirmation extends Base {
  itemId: string;
  answerId: string;
  /** Bản chụp câu trả lời lúc chốt. Câu trả lời bị sửa sau đó thì xác nhận này hết hiệu lực. */
  answerText: string;
  closedBy: string;
  agreed: string[];
  at: Stamp;
  revokedAt: Stamp | null;
}

export interface NextStep extends Base {
  itemId: string | null;
  topicId: string | null;
  text: string;
  ownerId: string | null;
  /** `YYYY-MM-DD` */
  due: string | null;
  done: boolean;
  noteId: string | null;
  at: Stamp;
}

export interface Note extends Base {
  /** Đúng như đã gõ. Không thao tác nào được sửa trường này. */
  text: string;
  topicId: string | null;
  at: Stamp;
  status: 'pending' | 'sorted' | 'unsure';
  by: 'shorthand' | 'rule' | 'ai' | 'user' | null;
  kind: NoteKind | null;
  itemId: string | null;
  /** Mục đang được chọn lúc gõ, dùng làm gợi ý khi phân loại. */
  focusItemId: string | null;
  /** Câu trong bản ghi âm mà dòng này được nhận từ đó. */
  segmentId?: string | null;
}

export interface Attachment extends Base {
  topicId: string | null;
  kind: 'link' | 'file';
  title: string;
  url: string | null;
  /** Tên file trong kho của app. */
  fileKey: string | null;
  size: number | null;
  order: number;
}

/** Câu chữ người dùng sửa trong recap; id là mã dòng recap. */
export interface RecapEdit extends Base {
  text: string;
}

/**
 * Một lượt ghi âm, hoặc một file âm thanh được đưa vào. Dừng rồi ghi tiếp là một lượt mới,
 * nên giờ trong lượt luôn khớp với giờ thật.
 */
export interface Recording extends Base {
  source: 'mic' | 'mic_may' | 'file';
  title: string;
  /** Giờ thật của điểm đầu bản ghi. Với file đưa vào thì chỉ là ước lượng. */
  startedAt: number;
  /** null khi đang ghi. */
  durationMs: number | null;
  /** Tên file trong kho của app; null khi âm thanh đã bị xóa, chỉ còn chữ. */
  fileKey: string | null;
  /** Lúc chép lời xong toàn bộ. */
  heardAt: number | null;
  /** Lượt chép kỹ bằng model lớn hơn, chạy sau khi đã có lời thoại: đang chờ tới lượt, hoặc đã xong. */
  fine?: 'cho' | 'xong' | null;
}

/** Một câu nghe được trong bản ghi. */
export interface Segment extends Base {
  recordingId: string;
  startMs: number;
  endMs: number;
  text: string;
  /** Topic đang bàn lúc câu này được nói. */
  topicId: string | null;
  /** Người dùng đã nhận câu này vào ghi chú, hoặc đã bỏ qua. */
  review: 'nhan' | 'bo' | null;
  /** Chữ do lượt chép kỹ viết: đã có sẵn dấu câu, chữ hoa và số. */
  fine?: boolean;
  /** Bản chép nhanh đã có sẵn dấu câu và chữ hoa. */
  written?: boolean;
}

export interface Tables {
  meeting: Meeting;
  person: Person;
  topic: Topic;
  item: Item;
  answer: Answer;
  confirmation: Confirmation;
  nextStep: NextStep;
  note: Note;
  attachment: Attachment;
  recapEdit: RecapEdit;
  recording: Recording;
  segment: Segment;
}

export type EntityName = keyof Tables;

export const ENTITY_NAMES: readonly EntityName[] = [
  'meeting',
  'person',
  'topic',
  'item',
  'answer',
  'confirmation',
  'nextStep',
  'note',
  'attachment',
  'recapEdit',
  'recording',
  'segment',
];
