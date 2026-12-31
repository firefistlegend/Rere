import { closeSync, openSync } from 'node:fs';
import type { Said } from './cut.ts';
import type { Ear, Hearing, SpeechModel } from './ears.ts';
import { openModel } from './ears.ts';
import { bytesToMs, RATE, readSamples } from './wav.ts';

/** Chép lời, chạy trong tiến trình riêng. Tiến trình này tự đọc file ghi âm, kể cả file đang được ghi tiếp. */
export type ToAsr =
  | { type: 'load'; model: SpeechModel; dir: string }
  /** Nghe `path` tới `bytes`. Gọi lại khi file dài thêm; `done` là file đã ghi xong. */
  | { type: 'hear'; id: string; path: string; fromMs: number; bytes: number; done: boolean }
  | { type: 'drop'; id: string };
export type FromAsr =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'segment'; id: string; startMs: number; endMs: number; text: string }
  | { type: 'progress'; id: string; ms: number; done: boolean };

interface Job {
  fd: number;
  bytes: number;
  done: boolean;
  /** Vị trí đã đọc tới, tính bằng byte. */
  at: number;
  ear: Ear;
}

const port = process.parentPort;
const send = (message: FromAsr) => port.postMessage(message);
/** Mỗi lượt đọc ít nhất 0,1 giây. */
const STEP_BYTES = RATE * 2 * 0.1;
/** Mỗi lượt nghe tối đa 10 giây rồi nhường chỗ, để file dài không chặn cuộc họp đang ghi. */
const TURN_BYTES = RATE * 2 * 10;

const jobs = new Map<string, Job>();
let open: Hearing | null = null;
let running = false;

port.on('message', ({ data }: { data: ToAsr }) => {
  if (data.type === 'load') load(data.model, data.dir);
  else if (data.type === 'drop') close(data.id);
  else hear(data);
});

function load(model: SpeechModel, dir: string): void {
  try {
    open = openModel(model, dir);
    send({ type: 'ready' });
  } catch (error) {
    send({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
}

function hear(request: Extract<ToAsr, { type: 'hear' }>): void {
  let job = jobs.get(request.id);
  if (!job) {
    // Bắt đầu đúng ranh giới một khung 20 ms, để giờ của câu không bị lệch.
    const fromMs = Math.floor(request.fromMs / 20) * 20;
    job = { fd: openSync(request.path, 'r'), bytes: 0, done: false, at: (fromMs / 1000) * RATE * 2, ear: open!(fromMs) };
    jobs.set(request.id, job);
  }
  job.bytes = request.bytes;
  job.done = request.done;
  if (!running) {
    running = true;
    setImmediate(turn);
  }
}

function close(id: string): void {
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  closeSync(job.fd);
}

const waiting = (job: Job) => job.done || job.bytes - job.at >= STEP_BYTES;

function turn(): void {
  // Cuộc họp đang ghi luôn được nghe trước file cũ.
  const next = [...jobs].filter(([, job]) => waiting(job)).sort(([, a], [, b]) => Number(a.done) - Number(b.done))[0];
  if (!next) {
    running = false;
    return;
  }
  const [id, job] = next;
  const until = Math.min(job.bytes, job.at + TURN_BYTES);
  const last = job.done && until === job.bytes;
  if (until > job.at) report(id, job.ear.push(readSamples(job.fd, job.at, until - job.at)));
  job.at = Math.max(job.at, until);
  if (last) report(id, job.ear.end());
  send({ type: 'progress', id, ms: bytesToMs(job.at), done: last });
  if (last) close(id);
  setImmediate(turn);
}

function report(id: string, said: readonly Said[]): void {
  for (const one of said) if (one.text) send({ type: 'segment', id, ...one });
}
