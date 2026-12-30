import type { Change, MeetingDoc } from '@rere/core';
import { applyChanges, Clock, Editor, get } from '@rere/core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AiStatus, FineStatus, MeetingSummary, RecordStatus } from '../../shared/api.ts';

export const api = window.rere;

let clock = new Clock('chua-ro');
export let platform = '';

export async function boot(): Promise<void> {
  const info = await api.boot();
  clock = new Clock(info.device);
  platform = info.platform;
}

export const theClock = () => clock;

/** Ghi thay đổi của một Editor vừa tạo ở ngoài màn hình đang mở, ví dụ cuộc họp mới. */
export async function commit(editor: Editor): Promise<string> {
  await api.commit(editor.changes);
  return editor.doc.id;
}

/** Một cuộc họp đang mở. Sửa thì hiện ngay trên màn hình, đồng thời ghi xuống đĩa. */
class OpenDoc {
  doc: MeetingDoc | null | undefined = undefined;
  private readonly listeners = new Set<() => void>();
  private early: Change[] = [];

  constructor(private readonly id: string) {}

  open(): () => void {
    const stop = api.onChanges((changes) => {
      for (const change of changes) clock.observe(change.at);
      const mine = changes.filter((change) => change.meetingId === this.id);
      if (mine.length === 0) return;
      if (this.doc) this.set(applyChanges(this.doc, mine));
      else this.early.push(...mine);
    });
    void api.openDoc(this.id).then((doc) => {
      for (const row of doc ? Object.values(doc.tables).flatMap((table) => Object.values(table)) : []) {
        for (const at of Object.values(row.clocks as Record<string, string>)) clock.observe(at);
      }
      this.set(doc && applyChanges(doc, this.early));
    });
    return stop;
  }

  edit = <T>(action: (editor: Editor) => T): T => {
    if (!this.doc) throw new Error('Cuộc họp chưa mở xong');
    const editor = new Editor(this.doc, clock);
    const result = action(editor);
    this.set(editor.doc);
    if (editor.changes.length > 0) {
      api.commit(editor.changes).catch((error: Error) => toast(`Chưa lưu được xuống đĩa: ${plain(error)}`, 'loi'));
    }
    return result;
  };

  private set(doc: MeetingDoc | null): void {
    this.doc = doc && get(doc, 'meeting', this.id) ? doc : null;
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.doc;
}

export type Edit = OpenDoc['edit'];

/** undefined: đang mở; null: không còn cuộc họp này. */
export function useDoc(id: string): { doc: MeetingDoc | null | undefined; edit: Edit } {
  const store = useMemo(() => new OpenDoc(id), [id]);
  useEffect(() => store.open(), [store]);
  return { doc: useSyncExternalStore(store.subscribe, store.snapshot), edit: store.edit };
}

export function useMeetings(): MeetingSummary[] | null {
  const [rows, setRows] = useState<MeetingSummary[] | null>(null);
  useEffect(() => {
    const load = () => void api.listMeetings().then(setRows);
    load();
    return api.onListChanged(load);
  }, []);
  return rows;
}

/** Lần sao lưu gần nhất; undefined khi chưa đọc xong. */
export function useBackupAt(): number | null | undefined {
  const [at, setAt] = useState<number | null>();
  useEffect(() => {
    const load = () => void api.backupAt().then(setAt);
    load();
    return api.onListChanged(load);
  }, []);
  return at;
}

export async function backUp(): Promise<void> {
  const result = await attempt(api.backup());
  if (result) toast(`Đã sao lưu ${result.meetings} cuộc họp vào ${result.folder}`);
}

export function useAi(): AiStatus | null {
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    void api.aiStatus().then(setStatus);
    return api.onAiStatus(setStatus);
  }, []);
  return status;
}

export function useRecordStatus(): RecordStatus | null {
  const [status, setStatus] = useState<RecordStatus | null>(null);
  useEffect(() => {
    void api.recordStatus().then(setStatus);
    return api.onRecordStatus(setStatus);
  }, []);
  return status;
}

export function useFine(): FineStatus | null {
  const [status, setStatus] = useState<FineStatus | null>(null);
  useEffect(() => {
    void api.fineStatus().then(setStatus);
    return api.onFineStatus(setStatus);
  }, []);
  return status;
}

export function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** Ô nhập có bản nháp riêng: gõ mượt, và lưu sau khi ngừng gõ nửa giây hoặc khi rời ô. */
export function useDraft(value: string, save: (value: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ value, save, draft });
  latest.current = { value, save, draft };
  const flush = useCallback(() => {
    const { value: old, save: write, draft: next } = latest.current;
    if (next !== null && next !== old) write(next);
  }, []);
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(flush, 500);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => flush, [flush]);
  return {
    value: draft ?? value,
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    onBlur: () => {
      flush();
      setDraft(null);
    },
  };
}

export interface Toast {
  id: number;
  text: string;
  tone: 'thuong' | 'loi';
  action?: { label: string; run: () => void };
}

let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let toastSerial = 0;

export function toast(text: string, tone: Toast['tone'] = 'thuong', action?: Toast['action']): void {
  const entry: Toast = { id: ++toastSerial, text, tone, ...(action ? { action } : {}) };
  toasts = [...toasts.slice(-2), entry];
  for (const listener of toastListeners) listener();
  setTimeout(() => dropToast(entry.id), tone === 'loi' ? 9000 : 6000);
}

export function dropToast(id: number): void {
  toasts = toasts.filter((entry) => entry.id !== id);
  for (const listener of toastListeners) listener();
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (listener) => {
      toastListeners.add(listener);
      return () => toastListeners.delete(listener);
    },
    () => toasts,
  );
}

/** Electron bọc lỗi từ phần nền trong một câu tiếng Anh; chỉ lấy lại câu của app. */
export function plain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '');
}

export async function attempt<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (error) {
    toast(plain(error), 'loi');
    return undefined;
  }
}
