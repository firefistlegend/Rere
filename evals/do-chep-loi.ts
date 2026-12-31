/**
 * Đo bộ chép lời của app: bao nhiêu phần trăm chữ bị sai so với bản chép tay.
 *   npm run chep-loi -w @rere/evals -- evals/private/ghi-am [--viet] [--ky] [--show]
 *
 * Thư mục chứa từng cặp file cùng tên: `hop-1.wav` (WAV 16 kHz, một kênh, 16 bit) và `hop-1.txt` (bản chép tay).
 * Mặc định đo TinyASR; `--viet` đo VietASR, bộ cũ.
 * `--ky` đo thêm lượt chép kỹ. Model của lượt này lấy từ thư mục CHEPKY, mặc định là nơi app lưu sau khi bật trong Cài đặt.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { settle, timeSentences, within } from '../apps/desktop/src/main/align.ts';
import { Cohere } from '../apps/desktop/src/main/cohere.ts';
import type { Said } from '../apps/desktop/src/main/cut.ts';
import { Cutter } from '../apps/desktop/src/main/cut.ts';
import { openModel } from '../apps/desktop/src/main/ears.ts';
import { RATE, readSamples } from '../apps/desktop/src/main/wav.ts';
import { tidySpeech, tidyWritten } from '@rere/core';
import { spoken } from './doc-so.ts';

const [folder] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!folder) throw new Error('Cần thư mục chứa các cặp .wav và .txt');
// npm chạy lệnh này từ trong thư mục evals; đường dẫn người dùng gõ thì tính từ nơi họ đang đứng.
const source = resolve(process.env.INIT_CWD ?? '.', folder);
const viet = process.argv.includes('--viet');
const listen = openModel(viet ? 'vietasr' : 'tinyasr', resolve(import.meta.dirname, '../apps/desktop/tai-nguyen', viet ? 'chep-loi' : 'tinyasr'));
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

const passes = { 'chép nhanh': { wrong: 0, ms: 0 }, 'chép kỹ': { wrong: 0, ms: 0 } };
let total = 0;
let spokenMs = 0;
for (const name of readdirSync(source).filter((file) => file.endsWith('.wav')).sort()) {
  const path = join(source, name);
  const truth = spoken(readFileSync(path.replace(/\.wav$/, '.txt'), 'utf8'));
  const file = await open(path);
  const bytes = statSync(path).size - 44;
  const seconds = Array.from({ length: Math.ceil(bytes / (RATE * 2)) }, (_, at) => readSamples(file.fd, at * RATE * 2, Math.min(RATE * 2, bytes - at * RATE * 2)));
  await file.close();
  total += truth.length;
  spokenMs += bytes / 32;

  const report = (pass: keyof typeof passes, said: readonly Said[], ms: number) => {
    const count = mistakes(truth, spoken(said.map(({ text }) => text).join(' ')));
    passes[pass].wrong += count;
    passes[pass].ms += ms;
    console.log(`${name}, ${pass}: sai ${((100 * count) / truth.length).toFixed(1)}% trên ${truth.length} chữ, ${said.length} câu, nhanh gấp ${(bytes / 32 / ms).toFixed(0)} lần thời gian nói`);
    if (process.argv.includes('--show')) console.log(said.map((line) => `  ${(line.startMs / 1000).toFixed(1)}  ${line.text}`).join('\n'));
  };
  let started = performance.now();
  const ear = listen(0);
  const heard = [...seconds.flatMap((samples) => ear.push(samples)), ...ear.end()].filter(({ text }) => text);
  const first = heard.map((line) => ({ ...line, text: viet ? tidySpeech(line.text) : tidyWritten(line.text) }));
  report('chép nhanh', first, performance.now() - started);
  if (!cohere) continue;
  started = performance.now();
  const cutter = new Cutter();
  const second: Said[] = [];
  for (const chunk of [...seconds.flatMap((samples) => cutter.push(samples)), ...cutter.end()]) {
    const toMs = chunk.startMs + chunk.samples.length / 16;
    const known = within(first, chunk.startMs, toMs);
    const careful = known.length > 0 ? await cohere.hear(chunk.samples) : null;
    second.push(...(careful?.text ? timeSentences(tidyWritten(settle(careful, known)), known, chunk.startMs, toMs) : known));
  }
  report('chép kỹ', second, performance.now() - started);
}
for (const [pass, { wrong, ms }] of Object.entries(passes)) {
  if (ms > 0) console.log(`Tổng, ${pass}: sai ${((100 * wrong) / total).toFixed(1)}% trên ${total} chữ, nhanh gấp ${(spokenMs / ms).toFixed(0)} lần thời gian nói`);
}
