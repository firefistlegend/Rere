import { existsSync } from 'node:fs';
import { totalmem } from 'node:os';
import { basename, join } from 'node:path';
import type { Engine, ModelInfo } from '@rere/ai';
import { classify, inputFor, MODELS, recommendModel } from '@rere/ai';
import { downloadModel } from '@rere/ai/download';
import type { Change, Clock } from '@rere/core';
import { Editor, get, list, meetingOf, sortNote } from '@rere/core';
import type { UtilityProcess } from 'electron';
import { net, utilityProcess } from 'electron';
import type { AiState, AiStatus } from '../shared/api.ts';
import type { FromWorker, ToWorker } from './ai-worker.ts';
import type { Store } from './store.ts';

const OFF = 'off';
/** Chỉ dùng khi kiểm thử trên máy ảo rất chậm. Bình thường mỗi dòng chờ AI tối đa theo mức mặc định của `classify`. */
const TIMEOUT_MS = Number(process.env.REREAITIMEOUT) || undefined;
const PAUSED = 'Đã tạm dừng tải. Bấm tải để tiếp tục từ chỗ dở.';

/** Lo việc tải model, chạy model trong tiến trình riêng và xếp các dòng vừa gõ. */
export class Ai {
  private state: AiState = 'off';
  private device: string | null = null;
  private message: string | null = null;
  private received = 0;
  private total = 0;
  private worker: UtilityProcess | null = null;
  private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private serial = 0;
  private download: AbortController | null = null;
  private lastPublish = 0;
  private readonly busy = new Set<string>();
  private crashes = 0;

  constructor(
    private readonly options: {
      store: Store;
      clock: Clock;
      modelsDir: string;
      workerPath: string;
      save: (changes: Change[]) => void;
      publish: (status: AiStatus) => void;
    },
  ) {}

  /** Model đang chọn: mã trong danh mục, đường dẫn tới file GGUF người dùng tự chọn, hoặc null khi tắt. */
  private get choice(): string | null {
    const saved = this.options.store.setting('ai');
    return saved === OFF ? null : saved;
  }

  status(): AiStatus {
    const ramGb = Math.round(totalmem() / 1024 ** 3);
    const best = recommendModel(ramGb)?.id;
    return {
      state: this.state,
      modelId: this.choice,
      device: this.device,
      receivedBytes: this.received,
      totalBytes: this.total,
      message: this.message,
      ramGb,
      models: MODELS.map((model) => ({
        id: model.id, name: model.name, note: model.note, bytes: model.bytes, license: model.license, licenseUrl: model.licenseUrl, minRamGb: model.minRamGb,
        installed: existsSync(this.file(model)),
        recommended: model.id === best,
      })),
    };
  }

  start(): void {
    const choice = this.choice;
    // Đang tải mà tắt app thì mở lại sẽ tải tiếp; đã bấm tạm dừng thì chờ người dùng bấm lại.
    if (choice && this.options.store.setting('ai-paused') !== '1') this.run(choice);
    else if (choice) this.set('missing', PAUSED);
    // Dòng còn dở từ lần chạy trước vẫn được xếp.
    for (const { id } of this.options.store.summaries()) {
      const doc = this.options.store.load(id);
      if (!doc || meetingOf(doc).endedAt) continue;
      for (const note of list(doc, 'note')) if (note.status === 'pending') void this.sort(id, note.id);
    }
  }

  async use(choice: string | null): Promise<void> {
    this.stopDownload();
    this.stopWorker();
    this.crashes = 0;
    this.options.store.setSetting('ai', choice ?? OFF);
    this.options.store.setSetting('ai-paused', '0');
    if (choice) this.run(choice);
    else this.set('off', null);
  }

  pause(): void {
    if (!this.download) return;
    this.options.store.setSetting('ai-paused', '1');
    this.stopDownload();
    this.set('missing', PAUSED);
  }

  private stopDownload(): void {
    this.download?.abort();
    this.download = null;
  }

  dispose(): void {
    this.stopDownload();
    this.stopWorker();
  }

  private run(choice: string): void {
    const model = MODELS.find((entry) => entry.id === choice);
    const path = model ? this.file(model) : choice;
    if (existsSync(path)) this.load(path);
    else if (model) void this.fetch(model);
    else this.set('error', `Không còn thấy file ${basename(path)}`);
  }

  private file(model: ModelInfo): string {
    return join(this.options.modelsDir, `${model.id}.gguf`);
  }

  private async fetch(model: ModelInfo): Promise<void> {
    const control = new AbortController();
    this.download = control;
    this.total = model.bytes;
    this.received = 0;
    this.set('downloading', null);
    try {
      await downloadModel(model, this.file(model), {
        signal: control.signal,
        fetch: net.fetch as typeof fetch,
        onProgress: (received) => {
          this.received = received;
          if (Date.now() - this.lastPublish > 300) this.publish();
        },
      });
      if (this.download === control) this.load(this.file(model));
    } catch (error) {
      // Bị dừng có chủ đích thì nơi bấm dừng đã báo trạng thái rồi.
      if (!control.signal.aborted) this.set('error', `Chưa tải được model: ${(error as Error).message}. App vẫn chạy bằng ký hiệu tắt và quy tắc.`);
    } finally {
      if (this.download === control) this.download = null;
    }
  }

  private load(path: string): void {
    this.set('loading', null);
    const worker = utilityProcess.fork(this.options.workerPath, [], { serviceName: 'Rere AI', stdio: 'ignore' });
    this.worker = worker;
    worker.on('message', (message: FromWorker) => {
      if (this.worker !== worker) return;
      if (message.type === 'ready') {
        this.device = message.device;
        this.set('ready', null);
      } else if (message.type === 'failed') {
        this.stopWorker();
        this.set('error', `Máy này không chạy được model: ${message.message}`);
      } else {
        const turn = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.type === 'answer') turn?.resolve(message.value);
        else turn?.reject(Object.assign(new Error(message.message), { name: message.name }));
      }
    });
    worker.on('exit', () => {
      if (this.worker !== worker) return;
      this.stopWorker();
      this.crashes += 1;
      if (this.crashes <= 2) this.load(path);
      else this.set('error', 'Model dừng đột ngột nhiều lần, có thể máy thiếu RAM. App chuyển sang dùng quy tắc.');
    });
    this.post({ type: 'load', path });
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.device = null;
    worker?.kill();
    for (const turn of this.waiting.values()) turn.reject(new Error('Model đã dừng'));
    this.waiting.clear();
  }

  private post(message: ToWorker): void {
    this.worker?.postMessage(message);
  }

  private get engine(): Engine | null {
    if (this.state !== 'ready') return null;
    return {
      ask: (prompt, timeoutMs) =>
        new Promise((resolve, reject) => {
          const id = ++this.serial;
          this.waiting.set(id, { resolve, reject });
          this.post({ type: 'ask', id, prompt: { user: prompt.user, schema: prompt.schema }, timeoutMs });
        }),
    };
  }

  /** Xem các thay đổi vừa ghi có dòng nào chờ xếp không. */
  watch(changes: readonly Change[]): void {
    for (const change of changes) {
      if (change.entity === 'note' && change.set.status === 'pending') void this.sort(change.meetingId, change.entityId);
    }
  }

  private async sort(meetingId: string, noteId: string): Promise<void> {
    if (this.busy.has(noteId)) return;
    this.busy.add(noteId);
    try {
      const { store, clock, save } = this.options;
      const today = new Date();
      const before = store.load(meetingId);
      const input = before && inputFor(before, noteId, today);
      if (!input) return;
      const { result, by } = await classify(input, this.engine, today, TIMEOUT_MS);
      const doc = store.load(meetingId);
      // Trong lúc chờ, người dùng có thể đã tự xếp hoặc xóa dòng này.
      if (!doc || get(doc, 'note', noteId)?.status !== 'pending') return;
      const editor = new Editor(doc, clock);
      sortNote(editor, noteId, result, by, today);
      save(editor.changes);
    } finally {
      this.busy.delete(noteId);
    }
  }

  private set(state: AiState, message: string | null): void {
    this.state = state;
    this.message = message;
    this.publish();
  }

  private publish(): void {
    this.lastPublish = Date.now();
    this.options.publish(this.status());
  }
}
