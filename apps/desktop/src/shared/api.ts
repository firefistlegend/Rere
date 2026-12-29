import type { Change, MeetingDoc } from '@rere/core';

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
  backup(): Promise<BackupResult | null>;
  /** Lần sao lưu gần nhất, hoặc null nếu chưa bao giờ. */
  backupAt(): Promise<number | null>;
  restore(): Promise<BackupResult | null>;
  onChanges(listener: (changes: Change[]) => void): () => void;
  onListChanged(listener: () => void): () => void;
  onAiStatus(listener: (status: AiStatus) => void): () => void;
  onFocusInput(listener: () => void): () => void;
}
