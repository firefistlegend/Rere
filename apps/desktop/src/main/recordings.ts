import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { Change, Clock, Recording } from '@rere/core';
import { addRecording, addSegment, Editor, get, list, segmentsOf, tidySpeech, tidyWritten } from '@rere/core';
import type { UtilityProcess } from 'electron';
import { utilityProcess } from 'electron';
import type { NewRecording, RecordStatus } from '../shared/api.ts';
import type { FromAsr, ToAsr } from './asr-worker.ts';
import type { SpeechModel } from './ears.ts';
import type { FileStore } from './files.ts';
import type { Store } from './store.ts';
import { bytesToMs, wavBytes, WavWriter } from './wav.ts';

/** Bộ chép lời chiếm vài trăm MB RAM, nên hết việc một lúc thì tắt. */
const IDLE_MS = 60_000;
const DEAD = 'Bộ chép lời dừng đột ngột nhiều lần. Âm thanh vẫn được ghi và lưu đủ; mở lại app để chép lời tiếp.';

/** Ghi âm thanh xuống đĩa và chép lời. Hai việc tách rời: chép lời có hỏng thì bản ghi vẫn nguyên. */
export class Recordings {
  private readonly writers = new Map<string, { meetingId: string; writer: WavWriter; source: Recording['source'] }>();
  /** Bản ghi chưa chép lời xong. */
  private readonly jobs = new Map<string, { meetingId: string; path: string }>();
  private readonly heardMs = new Map<string, number>();
  private worker: UtilityProcess | null = null;
  private engine: RecordStatus['engine'] = 'off';
  private message: string | null = null;
  private crashes = 0;
  /** TinyASR không chạy được trên máy này: lý do. Từ đó tới khi tắt app thì chép bằng VietASR. */
  private refused: string | null = null;
  private idle: NodeJS.Timeout | null = null;
  private published = 0;

  constructor(
    private readonly options: {
      store: Store;
      clock: Clock;
      files: FileStore;
      /** Nơi đặt từng bộ chép lời đi kèm app. */
      modelDirs: Record<SpeechModel, string>;
      workerPath: string;
      save: (changes: Change[]) => void;
      publish: (status: RecordStatus) => void;
      /** Một bản ghi vừa được chép lời xong. */
      heard: (meetingId: string, id: string) => void;
    },
  ) {}

  /** Đang ghi âm hoặc còn bản ghi chưa chép lời xong. */
  get busy(): boolean {
    return this.writers.size > 0 || (this.jobs.size > 0 && this.engine !== 'error');
  }

  status(): RecordStatus {
    const live = [...this.writers].find(([, entry]) => entry.source !== 'file');
    return {
      live: live ? { id: live[0], meetingId: live[1].meetingId } : null,
      engine: this.engine,
      message: this.message,
      model: this.model,
      refused: this.refused,
      heardMs: Object.fromEntries(this.heardMs),
    };
  }

  private get model(): SpeechModel {
    return this.refused === null && this.options.store.setting('chep-nhanh') !== 'vietasr' ? 'tinyasr' : 'vietasr';
  }

  /** Đổi bộ chép lời. Bản ghi đang chép dở thì chép tiếp bằng bộ mới, từ sau câu cuối đã có. */
  use(model: SpeechModel): void {
    this.options.store.setSetting('chep-nhanh', model);
    this.refused = null;
    this.crashes = 0;
    this.message = null;
    this.stopWorker();
    if (this.jobs.size > 0) this.load();
    else this.publish();
  }

  /** Bản ghi còn dở vì app tắt giữa chừng được khép lại, rồi chép lời nốt. */
  start(): void {
    const { store, files } = this.options;
    for (const { id: meetingId } of store.summaries()) {
      const doc = store.load(meetingId);
      for (const entry of doc ? list(doc, 'recording') : []) {
        const path = entry.fileKey ? files.path(meetingId, entry.fileKey) : null;
        if (!path || !existsSync(path)) {
          if (entry.fileKey || entry.durationMs === null) this.edit(meetingId, (ed) => ed.set('recording', entry.id, { fileKey: null, durationMs: entry.durationMs ?? 0 }));
          continue;
        }
        if (entry.durationMs === null) this.edit(meetingId, (ed) => ed.set('recording', entry.id, { durationMs: bytesToMs(wavBytes(path)) }));
        if (!entry.heardAt) this.listen(meetingId, entry.id, path);
      }
    }
  }

  async begin(meetingId: string, fields: NewRecording): Promise<string> {
    if (fields.source !== 'file' && this.status().live) throw new Error('Đang có một cuộc họp khác ghi âm');
    const id = randomUUID();
    const fileKey = `${id}.wav`;
    await this.options.files.prepare(meetingId);
    const path = this.options.files.path(meetingId, fileKey);
    const writer = new WavWriter(path);
    this.writers.set(id, { meetingId, writer, source: fields.source });
    this.edit(meetingId, (ed) => addRecording(ed, { source: fields.source, title: fields.title, startedAt: fields.startedAt, fileKey }, id));
    this.listen(meetingId, id, path);
    this.publish();
    return id;
  }

  write(id: string, chunk: Uint8Array): void {
    const entry = this.writers.get(id);
    if (!entry) throw new Error('Bản ghi này đã dừng');
    try {
      entry.writer.append(chunk);
    } catch (error) {
      this.end(id);
      throw (error as NodeJS.ErrnoException).code === 'ENOSPC' ? new Error('Ổ đĩa đã đầy nên phải dừng ghi âm. Phần đã ghi vẫn được giữ.') : error;
    }
    this.hear(id);
  }

  end(id: string): void {
    const entry = this.writers.get(id);
    if (!entry) return;
    this.writers.delete(id);
    entry.writer.close();
    this.edit(entry.meetingId, (ed) => ed.set('recording', id, { durationMs: entry.writer.ms }));
    this.hear(id);
    this.publish();
  }

  /** Xóa âm thanh của một bản ghi; `text` thì xóa luôn cả lời thoại. */
  async remove(meetingId: string, id: string, text: boolean): Promise<void> {
    this.end(id);
    this.drop(id);
    const doc = this.options.store.load(meetingId);
    const entry = doc && get(doc, 'recording', id);
    if (!entry) return;
    if (entry.fileKey) await rm(this.options.files.path(meetingId, entry.fileKey), { force: true });
    this.edit(meetingId, (ed) => {
      if (!text) return ed.set('recording', id, { fileKey: null });
      for (const segment of segmentsOf(ed.doc, id)) ed.remove('segment', segment.id);
      ed.remove('recording', id);
    });
    this.publish();
  }

  /** Cuộc họp sắp bị xóa: buông mọi file của nó ra trước. */
  forget(meetingId: string): void {
    for (const [id, entry] of [...this.writers]) if (entry.meetingId === meetingId) this.end(id);
    for (const [id, job] of [...this.jobs]) if (job.meetingId === meetingId) this.drop(id);
  }

  dispose(): void {
    for (const id of [...this.writers.keys()]) this.end(id);
    this.stopWorker();
  }

  private edit(meetingId: string, action: (editor: Editor) => void): void {
    const doc = this.options.store.load(meetingId);
    if (!doc || !get(doc, 'meeting', meetingId)) return;
    const editor = new Editor(doc, this.options.clock);
    action(editor);
    this.options.save(editor.changes);
  }

  // Chép lời

  private listen(meetingId: string, id: string, path: string): void {
    this.jobs.set(id, { meetingId, path });
    if (this.worker) this.hear(id);
    else if (this.engine !== 'error') this.load();
  }

  private drop(id: string): void {
    this.jobs.delete(id);
    this.heardMs.delete(id);
    this.post({ type: 'drop', id });
  }

  /** Báo cho bộ chép lời biết file đã dài tới đâu. Nghe tiếp từ sau câu cuối cùng đã chép. */
  private hear(id: string): void {
    const job = this.jobs.get(id);
    if (!job || this.engine !== 'ready') return;
    const writer = this.writers.get(id)?.writer;
    const doc = this.options.store.load(job.meetingId);
    const fromMs = doc ? segmentsOf(doc, id).reduce((max, segment) => Math.max(max, segment.endMs), 0) : 0;
    this.post({ type: 'hear', id, path: job.path, fromMs, bytes: writer ? writer.dataBytes : wavBytes(job.path), done: !writer });
  }

  private load(): void {
    if (this.idle) clearTimeout(this.idle);
    this.engine = 'loading';
    this.message = null;
    const worker = utilityProcess.fork(this.options.workerPath, [], { serviceName: 'Rere chép lời', stdio: 'ignore' });
    this.worker = worker;
    worker.on('message', (message: FromAsr) => {
      if (this.worker === worker) this.receive(message);
    });
    worker.on('exit', () => {
      if (this.worker !== worker) return;
      this.stopWorker();
      this.crashes += 1;
      if (this.crashes <= 2) this.load();
      else this.giveUp('tiến trình dừng đột ngột nhiều lần', DEAD);
    });
    this.post({ type: 'load', model: this.model, dir: this.options.modelDirs[this.model] });
    this.publish();
  }

  private receive(message: FromAsr): void {
    if (message.type === 'ready') {
      this.engine = 'ready';
      for (const id of this.jobs.keys()) this.hear(id);
      this.publish();
    } else if (message.type === 'failed') {
      this.stopWorker();
      this.giveUp(message.message, `Máy này không chạy được bộ chép lời: ${message.message}. Âm thanh vẫn được ghi và lưu đủ.`);
    } else if (message.type === 'segment') {
      const job = this.jobs.get(message.id);
      if (!job) return;
      this.edit(job.meetingId, (ed) => {
        if (!get(ed.doc, 'recording', message.id)) return;
        // TinyASR đã tự viết hoa và chấm câu; VietASR thì chưa.
        const written = this.model === 'tinyasr';
        const text = written ? tidyWritten(message.text) : tidySpeech(message.text, list(ed.doc, 'person'));
        addSegment(ed, { recordingId: message.id, startMs: message.startMs, endMs: message.endMs, text, ...(written && { written }) });
      });
    } else {
      const job = this.jobs.get(message.id);
      if (!job) return;
      this.crashes = 0;
      this.heardMs.set(message.id, message.ms);
      if (message.done) {
        this.jobs.delete(message.id);
        this.heardMs.delete(message.id);
        this.edit(job.meetingId, (ed) => get(ed.doc, 'recording', message.id) && ed.set('recording', message.id, { heardAt: Date.now() }));
        this.options.heard(job.meetingId, message.id);
        if (this.jobs.size === 0) this.idle = setTimeout(() => this.rest(), IDLE_MS);
      }
      if (message.done || Date.now() - this.published > 500) this.publish();
    }
  }

  private rest(): void {
    if (this.jobs.size > 0) return;
    this.stopWorker();
    this.publish();
  }

  /** Bộ đang thử mà hỏng thì chuyển sang bộ cũ, để cuộc họp vẫn có lời thoại. Bộ cũ cũng hỏng thì mới chịu. */
  private giveUp(reason: string, message: string): void {
    if (this.model === 'vietasr') return this.fail(message);
    this.refused = reason;
    this.crashes = 0;
    this.load();
  }

  private fail(message: string): void {
    this.engine = 'error';
    this.message = message;
    this.publish();
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.engine = 'off';
    if (this.idle) clearTimeout(this.idle);
    worker?.kill();
  }

  private post(message: ToAsr): void {
    this.worker?.postMessage(message);
  }

  private publish(): void {
    this.published = Date.now();
    this.options.publish(this.status());
  }
}
