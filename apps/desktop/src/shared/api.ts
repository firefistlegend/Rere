import type { Change, MeetingDoc, Recording } from '@rere/core';
import type { SpeechModel } from '../main/ears.ts';

/** Một dòng trong danh sách cuộc họp. */
export interface MeetingSummary {
  id: string;
  kind: 'meeting' | 'template';
  title: string;
  outcome: string;
  scheduledFor: string | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  open: number;
  closed: number;
}

export interface PickedFile {
  title: string;
  fileKey: string;
  size: number;
}

export type AiState = 'off' | 'missing' | 'downloading' | 'loading' | 'ready' | 'error';

export interface AiModelRow {
  id: string;
  name: string;
  note: string;
  bytes: number;
  license: string;
  licenseUrl: string;
  minRamGb: number;
  installed: boolean;
  recommended: boolean;
}

export interface AiStatus {
  state: AiState;
  modelId: string | null;
  /** Phần cứng đang chạy model, ví dụ "metal" hay "cpu". */
  device: string | null;
  receivedBytes: number;
  totalBytes: number;
  message: string | null;
  ramGb: number;
  models: AiModelRow[];
}

export interface BackupResult {
  folder: string;
  meetings: number;
}

export type NewRecording = Pick<Recording, 'source' | 'title' | 'startedAt'>;

export interface RecordStatus {
  /** Bản ghi trực tiếp đang chạy, nếu có. Mỗi lúc chỉ có một. */
  live: { id: string; meetingId: string } | null;
  engine: 'off' | 'loading' | 'ready' | 'error';
  message: string | null;
  /** Bộ chép lời đang dùng trong lúc họp. */
  model: SpeechModel;
  /** Lý do TinyASR không chạy được trên máy này, khi app phải chuyển sang VietASR. */
  refused: string | null;
  /** Đã nghe tới mili giây thứ mấy, theo mã bản ghi. Chỉ có với bản ghi đang chép lời. */
  heardMs: Record<string, number>;
}

export type FineState = 'off' | 'missing' | 'downloading' | 'unpacking' | 'ready' | 'error';

/** Lượt chép kỹ bằng model lớn hơn, chạy sau khi ghi xong. */
export interface FineStatus {
  state: FineState;
  message: string | null;
  receivedBytes: number;
  totalBytes: number;
  enoughRam: boolean;
  /** Đã tải và giải nén, chỉ cần bật. */
  installed: boolean;
  /** Đã chép kỹ tới mili giây thứ mấy, của bản ghi đang làm. */
  doneMs: Record<string, number>;
}

/** Địa chỉ để phát một bản ghi trong app. */
export const audioUrl = (meetingId: string, recordingId: string) => `rere-am://nghe/${meetingId}/${recordingId}`;

/** Mọi lời gọi từ màn hình xuống phần nền của app. Màn hình không chạm trực tiếp vào ổ đĩa hay mạng. */
export interface RereApi {
  boot(): Promise<{ device: string; platform: string }>;
  listMeetings(): Promise<MeetingSummary[]>;
  openDoc(id: string): Promise<MeetingDoc | null>;
  commit(changes: Change[]): Promise<void>;
  deleteMeeting(id: string): Promise<void>;
  pickFiles(meetingId: string): Promise<PickedFile[]>;
  dropFiles(meetingId: string, files: File[]): Promise<PickedFile[]>;
  copyFiles(fromMeetingId: string, toMeetingId: string): Promise<void>;
  openAttachment(meetingId: string, attachmentId: string): Promise<string | null>;
  brokenAttachments(meetingId: string): Promise<string[]>;
  copyRecap(meetingId: string): Promise<void>;
  exportRecap(meetingId: string, format: 'docx' | 'pdf'): Promise<string | null>;
  showBar(meetingId: string): Promise<void>;
  hideBar(): Promise<void>;
  resizeBar(height: number): Promise<void>;
  aiStatus(): Promise<AiStatus>;
  aiUse(modelId: string | null): Promise<void>;
  aiPause(): Promise<void>;
  aiPickFile(): Promise<void>;
  recordStatus(): Promise<RecordStatus>;
  /** Chọn bộ chép lời dùng trong lúc họp. */
  recordUse(model: SpeechModel): Promise<void>;
  /** Xin quyền dùng micro của hệ điều hành. Trả về câu báo lỗi khi không được. */
  recordAllow(): Promise<string | null>;
  recordBegin(meetingId: string, fields: NewRecording): Promise<string>;
  /** Ghi tiếp một mẩu PCM 16 kHz, một kênh, 16 bit. */
  recordWrite(id: string, chunk: Uint8Array): Promise<void>;
  recordEnd(id: string): Promise<void>;
  /** Nhờ cửa sổ chính dừng ghi, dùng cho thanh nổi. */
  recordStop(): Promise<void>;
  removeRecording(meetingId: string, id: string, withText: boolean): Promise<void>;
  fineStatus(): Promise<FineStatus>;
  /** Bật thì tải model nếu chưa có; tắt thì chỉ còn bản chép nhanh. */
  fineUse(on: boolean): Promise<void>;
  finePause(): Promise<void>;
  /** Chép kỹ một bản ghi cũ. */
  fineRun(meetingId: string, recordingId: string): Promise<void>;
  backup(): Promise<BackupResult | null>;
  /** Lần sao lưu gần nhất, hoặc null nếu chưa bao giờ. */
  backupAt(): Promise<number | null>;
  restore(): Promise<BackupResult | null>;
  onChanges(listener: (changes: Change[]) => void): () => void;
  onListChanged(listener: () => void): () => void;
  onAiStatus(listener: (status: AiStatus) => void): () => void;
  onRecordStatus(listener: (status: RecordStatus) => void): () => void;
  onFineStatus(listener: (status: FineStatus) => void): () => void;
  onRecordStop(listener: () => void): () => void;
  onFocusInput(listener: () => void): () => void;
}
