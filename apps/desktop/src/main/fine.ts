import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import { downloadUrl } from '@rere/ai/download';
import { FINE_SPEECH } from '@rere/ai';
import type { Change, Clock } from '@rere/core';
import { Editor, get, list, refineSegments, segmentsOf, termsOf } from '@rere/core';
import type { UtilityProcess } from 'electron';
import { net, utilityProcess } from 'electron';
import type { FineState, FineStatus } from '../shared/api.ts';
import type { FileStore } from './files.ts';
import type { FromFine, ToFine } from './fine-worker.ts';
import type { Store } from './store.ts';
import { wavBytes } from './wav.ts';

const PAUSED = 'Đã tạm dừng tải. Bấm tải để tiếp tục từ chỗ dở.';

/**
 * Lượt chép kỹ: sau khi ghi xong và đã có bản chép nhanh, nghe lại bằng model lớn hơn rồi thay chữ từng đoạn.
 * Chỉ chạy lúc không ghi âm, để không giành máy với cuộc họp. Hỏng hay dừng giữa chừng thì bản chép nhanh vẫn còn.
 */
export class Fine {
  private state: FineState = 'off';
  private message: string | null = null;
  private received = 0;
  private download: AbortController | null = null;
  private worker: UtilityProcess | null = null;
  private ready = false;
  /** Bản ghi đang chờ, theo thứ tự thêm vào. */
  private readonly waiting = new Map<string, string>();
  private current: { id: string; meetingId: string; ms: number } | null = null;
  private crashes = 0;
  private published = 0;

  constructor(
    private readonly options: {
      store: Store;
      clock: Clock;
      files: FileStore;
      modelsDir: string;
      workerPath: string;
      /** Đang ghi âm hoặc đang chép nhanh. */
      busy: () => boolean;
      save: (changes: Change[]) => void;
      publish: (status: FineStatus) => void;
    },
  ) {}

  private get dir(): string {
    return join(this.options.modelsDir, 'chep-ky');
  }

  private get archive(): string {
    return join(this.options.modelsDir, 'chep-ky.tar.bz2');
  }

  private get on(): boolean {
    return this.options.store.setting('chep-ky') === '1';
  }

  status(): FineStatus {
    const ramGb = Math.round(totalmem() / 1024 ** 3);
    return {
      state: this.state,
      message: this.message,
      receivedBytes: this.received,
      totalBytes: FINE_SPEECH.bytes,
      enoughRam: ramGb + 1 >= FINE_SPEECH.minRamGb,
      installed: existsSync(this.dir),
      doneMs: this.current ? { [this.current.id]: this.current.ms } : {},
    };
  }

  start(): void {
    if (!this.on) return;
    for (const { id: meetingId } of this.options.store.summaries()) {
      const doc = this.options.store.load(meetingId);
      for (const entry of doc ? list(doc, 'recording') : []) if (entry.fine === 'cho') this.waiting.set(entry.id, meetingId);
    }
    if (existsSync(this.dir)) this.set('ready', null);
    else if (this.options.store.setting('chep-ky-dung') === '1') this.set('missing', PAUSED);
    else void this.fetch();
    this.wake();
  }

  use(on: boolean): void {
    this.stopDownload();
    this.stopWorker();
    this.waiting.clear();
    this.crashes = 0;
    this.options.store.setSetting('chep-ky', on ? '1' : '0');
    this.options.store.setSetting('chep-ky-dung', '0');
    if (on) this.start();
    else this.set('off', null);
  }

  pause(): void {
    if (!this.download) return;
    this.options.store.setSetting('chep-ky-dung', '1');
    this.stopDownload();
    this.set('missing', PAUSED);
  }

  /** Xếp một bản ghi đã chép nhanh xong vào hàng chờ. */
  add(meetingId: string, id: string): void {
    if (!this.on) return;
    this.edit(meetingId, (ed) => {
      if (get(ed.doc, 'recording', id)?.fileKey) ed.set('recording', id, { fine: 'cho' });
    });
    this.waiting.set(id, meetingId);
    this.wake();
  }

  /** Gọi mỗi khi việc ghi âm hay chép nhanh thay đổi: nhường máy ngay khi bắt đầu ghi, làm tiếp khi ghi xong. */
  wake(): void {
    if (this.state !== 'ready') return;
    if (this.options.busy()) {
      if (this.worker) {
        this.stopWorker();
        this.publish();
      }
    } else if (this.waiting.size > 0 && !this.worker) this.launch({ type: 'load', dir: this.dir });
    else this.next();
  }

  /** Bản ghi sắp bị xóa. */
  drop(id: string): void {
    this.waiting.delete(id);
    if (this.current?.id !== id) return;
    this.stopWorker();
    this.wake();
  }

  forget(meetingId: string): void {
    for (const [id, owner] of [...this.waiting]) if (owner === meetingId) this.drop(id);
  }

  dispose(): void {
    this.stopDownload();
    this.stopWorker();
  }

  private edit(meetingId: string, action: (editor: Editor) => void): void {
    const doc = this.options.store.load(meetingId);
    if (!doc || !get(doc, 'meeting', meetingId)) return;
    const editor = new Editor(doc, this.options.clock);
    action(editor);
    this.options.save(editor.changes);
  }

  private async fetch(): Promise<void> {
    const control = new AbortController();
    this.download = control;
    this.received = 0;
    this.set('downloading', null);
    try {
      if (!existsSync(this.archive)) {
        await downloadUrl(FINE_SPEECH, this.archive, {
          signal: control.signal,
          fetch: net.fetch as typeof fetch,
          onProgress: (received) => {
            this.received = received;
            if (Date.now() - this.published > 300) this.publish();
          },
        });
      }
      if (this.download !== control) return;
      this.set('unpacking', null);
      this.launch({ type: 'unpack', archive: this.archive, dir: this.dir });
    } catch (error) {
      if (!control.signal.aborted) this.set('error', `Chưa tải được bộ chép kỹ: ${(error as Error).message}. Lời thoại vẫn được chép bằng bộ đi kèm app.`);
    } finally {
      if (this.download === control) this.download = null;
    }
  }

  private launch(first: ToFine): void {
    const worker = utilityProcess.fork(this.options.workerPath, [], { serviceName: 'Rere chép kỹ', stdio: 'ignore' });
    this.worker = worker;
    worker.on('message', (message: FromFine) => {
      if (this.worker === worker) this.receive(message);
    });
    worker.on('exit', () => {
      if (this.worker !== worker) return;
      this.stopWorker();
      this.crashes += 1;
      if (first.type === 'load' && this.crashes <= 2) this.wake();
      else this.fail('tiến trình dừng đột ngột, có thể máy thiếu RAM hoặc hết chỗ trên ổ đĩa');
    });
    this.post(first);
  }

  private receive(message: FromFine): void {
    if (message.type === 'unpacked') {
      this.stopWorker();
      this.set('ready', null);
      this.wake();
    } else if (message.type === 'ready') {
      this.ready = true;
      this.next();
    } else if (message.type === 'failed') {
      this.stopWorker();
      this.fail(message.message);
    } else if (message.id !== this.current?.id) {
      return;
    } else if (message.type === 'piece') {
      this.crashes = 0;
      this.current.ms = message.toMs;
      this.edit(this.current.meetingId, (ed) => get(ed.doc, 'recording', message.id) && refineSegments(ed, message.id, message.fromMs, message.toMs, message.said));
      this.publish();
    } else {
      this.edit(this.current.meetingId, (ed) => get(ed.doc, 'recording', message.id) && ed.set('recording', message.id, { fine: 'xong' }));
      this.waiting.delete(message.id);
      this.current = null;
      this.next();
      this.publish();
    }
  }

  /** Đưa bản ghi kế tiếp cho model. Hết việc thì tắt model để trả RAM. */
  private next(): void {
    if (!this.ready || this.current) return;
    for (const [id, meetingId] of this.waiting) {
      const doc = this.options.store.load(meetingId);
      const entry = doc && get(doc, 'recording', id);
      const path = entry?.fileKey ? this.options.files.path(meetingId, entry.fileKey) : null;
      if (!doc || !path || !existsSync(path)) {
        this.waiting.delete(id);
        continue;
      }
      const segments = segmentsOf(doc, id);
      // Làm tiếp từ sau câu cuối đã chép kỹ, nếu lần trước bị dừng giữa chừng.
      const fromMs = segments.reduce((max, segment) => (segment.fine ? Math.max(max, segment.endMs) : max), 0);
      const quick = segments.filter((segment) => !segment.fine).map(({ startMs, endMs, text }) => ({ startMs, endMs, text }));
      this.current = { id, meetingId, ms: fromMs };
      this.post({ type: 'refine', id, path, fromMs, bytes: wavBytes(path), quick, terms: termsOf(doc) });
      this.publish();
      return;
    }
    this.stopWorker();
  }

  private fail(reason: string): void {
    // Giải nén hỏng thì tải lại từ đầu ở lần sau, thay vì vấp mãi vào file cũ.
    if (this.state === 'unpacking') void rm(this.archive, { force: true });
    this.set('error', `Máy này chưa chép kỹ được: ${reason}. Lời thoại đã chép vẫn được giữ.`);
  }

  private stopDownload(): void {
    this.download?.abort();
    this.download = null;
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.ready = false;
    this.current = null;
    worker?.kill();
  }

  private post(message: ToFine): void {
    this.worker?.postMessage(message);
  }

  private set(state: FineState, message: string | null): void {
    this.state = state;
    this.message = message;
    this.publish();
  }

  private publish(): void {
    this.published = Date.now();
    this.options.publish(this.status());
  }
}
