import { closeSync, createReadStream, openSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { tidyWritten } from '@rere/core';
import { extract } from 'tar';
import unbzip2 from 'unbzip2-stream';
import { settle, timeSentences } from './align.ts';
import { Cohere } from './cohere.ts';
import type { Chunk, Said } from './cut.ts';
import { Cutter } from './cut.ts';
import { RATE, readSamples } from './wav.ts';

/** Lượt chép kỹ, chạy trong tiến trình riêng: giải nén model một lần sau khi tải, rồi nghe lại từng bản ghi. */
export type ToFine =
  | { type: 'unpack'; archive: string; dir: string }
  | { type: 'load'; dir: string }
  /** Nghe lại `path` từ `fromMs`. `quick` là bản chép nhanh, dùng để biết câu nào ở giây nào; `terms` là từ của cuộc họp này. */
  | { type: 'refine'; id: string; path: string; fromMs: number; bytes: number; quick: Said[]; terms: string[] };
export type FromFine =
  | { type: 'unpacked' }
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  /** Xong một đoạn. `said` rỗng thì giữ nguyên bản chép nhanh của đoạn đó. */
  | { type: 'piece'; id: string; fromMs: number; toMs: number; said: Said[] }
  | { type: 'done'; id: string };

const NAMES: Record<string, string> = { 'cohere-encoder.int8.onnx': 'encoder.onnx', 'cohere-decoder.int8.onnx': 'decoder.onnx', 'tokens.txt': 'tokens.txt' };
/** Bản chép kỹ dài gấp chừng này lần bản chép nhanh là dấu hiệu model bịa thêm chữ. */
const TOO_LONG = 3;
const SPARE_WORDS = 10;

const port = process.parentPort;
const send = (message: FromFine) => port.postMessage(message);
let cohere: Cohere | null = null;

port.on('message', ({ data }: { data: ToFine }) => {
  const task = data.type === 'unpack' ? unpack(data.archive, data.dir) : data.type === 'load' ? load(data.dir) : refine(data);
  task.catch((error: unknown) => send({ type: 'failed', message: error instanceof Error ? error.message : String(error) }));
});

/** Giải nén bằng JavaScript để máy nào cũng chạy, không dựa vào lệnh có sẵn của hệ điều hành. Đủ cả ba file mới đặt vào chỗ dùng. */
async function unpack(archive: string, dir: string): Promise<void> {
  const work = `${dir}.dang-giai-nen`;
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const source = createReadStream(archive);
  await new Promise<void>((done, fail) => {
    const plain = source.on('error', fail).pipe(unbzip2()).on('error', fail);
    extract({ input: new Readable().wrap(plain), cwd: work, strip: 1, strict: true, filter: (path: string) => Object.hasOwn(NAMES, path.split('/').at(-1)!) }).then(done, fail);
  });
  for (const [from, to] of Object.entries(NAMES)) if (from !== to) await rename(join(work, from), join(work, to));
  await rm(dir, { recursive: true, force: true });
  await rename(work, dir);
  await rm(archive, { force: true });
  send({ type: 'unpacked' });
}

async function load(dir: string): Promise<void> {
  // Chừa một nửa máy cho người dùng.
  cohere = await Cohere.open(dir, Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2))));
  send({ type: 'ready' });
}

async function refine({ id, path, fromMs, bytes, quick, terms }: Extract<ToFine, { type: 'refine' }>): Promise<void> {
  const start = Math.floor(fromMs / 20) * 20;
  const cutter = new Cutter(start);
  const known = new Set(terms);
  const fd = openSync(path, 'r');
  try {
    for (let at = (start / 1000) * RATE * 2; at < bytes; at += RATE * 2) {
      for (const chunk of cutter.push(readSamples(fd, at, Math.min(RATE * 2, bytes - at)))) await hear(id, chunk, quick, known);
    }
    for (const chunk of cutter.end()) await hear(id, chunk, quick, known);
  } finally {
    closeSync(fd);
  }
  send({ type: 'done', id });
}

async function hear(id: string, chunk: Chunk, quick: readonly Said[], terms: ReadonlySet<string>): Promise<void> {
  const fromMs = chunk.startMs;
  const toMs = fromMs + (chunk.samples.length / RATE) * 1000;
  const known = quick.filter(({ startMs, endMs }) => (startMs + endMs) / 2 >= fromMs && (startMs + endMs) / 2 < toMs);
  // Bản chép nhanh không nghe thấy lời nào thì thôi: loại model này hay bịa ra chữ từ tiếng ồn.
  const heard = known.length > 0 ? await cohere!.hear(chunk.samples) : null;
  const count = (line: string) => line.split(/\s+/).filter(Boolean).length;
  const expected = known.reduce((sum, { text: line }) => sum + count(line), 0);
  const believable = heard !== null && heard.text !== '' && count(heard.text) <= expected * TOO_LONG + SPARE_WORDS;
  send({ type: 'piece', id, fromMs, toMs, said: believable ? timeSentences(tidyWritten(settle(heard, known, terms)), known, fromMs, toMs, terms) : [] });
}
