/**
 * Đo bộ chép lời của app: bao nhiêu phần trăm chữ bị sai so với bản chép tay.
 *   npm run chep-loi -w @rere/evals -- evals/private/ghi-am [--ky] [--show]
 *
 * Thư mục chứa từng cặp file cùng tên: `hop-1.wav` (WAV 16 kHz, một kênh, 16 bit) và `hop-1.txt` (bản chép tay).
 * `--ky` đo thêm lượt chép kỹ. Model của lượt này lấy từ thư mục CHEPKY, mặc định là nơi app lưu sau khi bật trong Cài đặt.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import sherpa from 'sherpa-onnx-node';
import { settle, timeSentences } from '../apps/desktop/src/main/align.ts';
import { Cohere } from '../apps/desktop/src/main/cohere.ts';
import type { Chunk, Said } from '../apps/desktop/src/main/cut.ts';
import { Cutter, sentences } from '../apps/desktop/src/main/cut.ts';
import { RATE, readSamples } from '../apps/desktop/src/main/wav.ts';
import { tidySpeech, tidyWritten } from '@rere/core';
import { spoken } from './doc-so.ts';

const [folder] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!folder) throw new Error('Cần thư mục chứa các cặp .wav và .txt');
// npm chạy lệnh này từ trong thư mục evals; đường dẫn người dùng gõ thì tính từ nơi họ đang đứng.
const source = resolve(process.env.INIT_CWD ?? '.', folder);
const model = resolve(import.meta.dirname, '../apps/desktop/tai-nguyen/chep-loi');
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: RATE, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: join(model, 'encoder.onnx'), decoder: join(model, 'decoder.onnx'), joiner: join(model, 'joiner.onnx') },
    tokens: join(model, 'tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0,
  },
});
const appData = process.platform === 'win32' ? process.env.APPDATA! : process.platform === 'darwin' ? join(homedir(), 'Library/Application Support') : join(homedir(), '.config');
const cohere = process.argv.includes('--ky') ? await Cohere.open(process.env.CHEPKY ?? join(appData, 'Rere/models/chep-ky'), 2) : null;

/** Số chữ phải thêm, bớt hoặc đổi để bản máy chép thành bản chép tay. */
function mistakes(truth: string[], heard: string[]): number {
  let row = Array.from({ length: heard.length + 1 }, (_, index) => index);
  for (const [i, word] of truth.entries()) {
    const next = [i + 1];
    for (const [j, other] of heard.entries()) next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (word === other ? 0 : 1)));
    row = next;
  }
  return row.at(-1)!;
}

function quick(chunk: Chunk): Said[] {
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: RATE, samples: chunk.samples });
  recognizer.decode(stream);
  const { tokens, timestamps } = recognizer.getResult(stream);
  return sentences(chunk, tokens, timestamps);
}

const passes = { 'chép nhanh': { wrong: 0, ms: 0 }, 'chép kỹ': { wrong: 0, ms: 0 } };
let total = 0;
let spokenMs = 0;
for (const name of readdirSync(source).filter((file) => file.endsWith('.wav')).sort()) {
  const path = join(source, name);
  const truth = spoken(readFileSync(path.replace(/\.wav$/, '.txt'), 'utf8'));
  const file = await open(path);
  const bytes = statSync(path).size - 44;
  const cutter = new Cutter();
  const chunks: Chunk[] = [];
  for (let at = 0; at < bytes; at += RATE * 2) chunks.push(...cutter.push(readSamples(file.fd, at, Math.min(RATE * 2, bytes - at))));
  chunks.push(...cutter.end());
  await file.close();
  total += truth.length;
  spokenMs += bytes / 32;

  const report = (pass: keyof typeof passes, said: readonly Said[], ms: number) => {
    const count = mistakes(truth, spoken(said.map(({ text }) => text).join(' ')));
    passes[pass].wrong += count;
    passes[pass].ms += ms;
    console.log(`${name}, ${pass}: sai ${((100 * count) / truth.length).toFixed(1)}% trên ${truth.length} chữ, ${said.length} câu, nhanh gấp ${(bytes / 32 / ms).toFixed(0)} lần thời gian nói`);
    if (process.argv.includes('--show')) console.log(said.map((line) => `  ${(line.startMs / 1000).toFixed(1)}  ${pass === 'chép kỹ' ? line.text : line.text.toLowerCase()}`).join('\n'));
  };
  let started = performance.now();
  const first = chunks.map(quick);
  report('chép nhanh', first.flat(), performance.now() - started);
  if (!cohere) continue;
  started = performance.now();
  const second: Said[] = [];
  for (const [index, chunk] of chunks.entries()) {
    const known = first[index]!.filter(({ text }) => text);
    const heard = known.length > 0 ? await cohere.hear(chunk.samples) : null;
    const tidied = known.map((line) => ({ ...line, text: tidySpeech(line.text) }));
    second.push(...(heard?.text ? timeSentences(tidyWritten(settle(heard, tidied)), tidied, chunk.startMs, chunk.startMs + chunk.samples.length / 16) : known));
  }
  report('chép kỹ', second, performance.now() - started);
}
for (const [pass, { wrong, ms }] of Object.entries(passes)) {
  if (ms > 0) console.log(`Tổng, ${pass}: sai ${((100 * wrong) / total).toFixed(1)}% trên ${total} chữ, nhanh gấp ${(spokenMs / ms).toFixed(0)} lần thời gian nói`);
}
