import type { Prompted } from '@rere/ai';
import type { LlamaEngine } from '@rere/ai/llama';
import { loadEngine } from '@rere/ai/llama';

/** Chạy trong tiến trình riêng, nên model đang tính cũng không làm khựng ô gõ. */
export type ToWorker =
  | { type: 'load'; path: string }
  | { type: 'ask'; id: number; prompt: Pick<Prompted, 'user' | 'schema'>; timeoutMs: number };
export type FromWorker =
  | { type: 'ready'; device: string }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'error'; id: number; name: string; message: string };

const port = process.parentPort;
const send = (message: FromWorker) => port.postMessage(message);
let engine: LlamaEngine | null = null;

port.on('message', ({ data }: { data: ToWorker }) => {
  if (data.type === 'load') {
    loadEngine(data.path).then(
      (loaded) => {
        engine = loaded;
        send({ type: 'ready', device: loaded.device });
      },
      (error: unknown) => send({ type: 'failed', message: error instanceof Error ? error.message : String(error) }),
    );
    return;
  }
  if (!engine) {
    send({ type: 'error', id: data.id, name: 'Error', message: 'Model chưa sẵn sàng' });
    return;
  }
  engine.ask(data.prompt, data.timeoutMs).then(
    (value) => send({ type: 'answer', id: data.id, value }),
    (error: unknown) => {
      const known = error instanceof Error ? error : new Error(String(error));
      send({ type: 'error', id: data.id, name: known.name, message: known.message });
    },
  );
});
