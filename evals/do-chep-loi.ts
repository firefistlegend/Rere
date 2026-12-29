/**
 * Đo bộ chép lời của app: bao nhiêu phần trăm chữ bị sai so với bản chép tay.
 *   npm run chep-loi -w @rere/evals -- evals/private/ghi-am [--show]
 *
 * Thư mục chứa từng cặp file cùng tên: `hop-1.wav` (WAV 16 kHz, một kênh, 16 bit) và `hop-1.txt` (bản chép tay).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sherpa from 'sherpa-onnx-node';
import type { Chunk } from '../apps/desktop/src/main/cut.ts';
import { Cutter, sentences } from '../apps/desktop/src/main/cut.ts';
import { RATE, readSamples } from '../apps/desktop/src/main/wav.ts';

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

const words = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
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

let wrong = 0;
let total = 0;
for (const name of readdirSync(source).filter((file) => file.endsWith('.wav')).sort()) {
  const path = join(source, name);
  const truth = words(readFileSync(path.replace(/\.wav$/, '.txt'), 'utf8'));
  const file = await open(path);
  const { size } = statSync(path);
  const cutter = new Cutter();
  const said: string[] = [];
  const hear = (chunks: Chunk[]) => {
    for (const chunk of chunks) {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: RATE, samples: chunk.samples });
      recognizer.decode(stream);
      const { tokens, timestamps } = recognizer.getResult(stream);
      said.push(...sentences(chunk, tokens, timestamps).map((sentence) => sentence.text));
    }
  };
  const started = performance.now();
  const bytes = size - 44;
  for (let at = 0; at < bytes; at += RATE * 2) hear(cutter.push(readSamples(file.fd, at, Math.min(RATE * 2, bytes - at))));
  hear(cutter.end());
  await file.close();
  const count = mistakes(truth, words(said.join(' ')));
  wrong += count;
  total += truth.length;
  const seconds = bytes / 2 / RATE;
  console.log(`${name}: sai ${((100 * count) / truth.length).toFixed(1)}% trên ${truth.length} chữ, ${said.length} câu, chép nhanh gấp ${((seconds * 1000) / (performance.now() - started)).toFixed(0)} lần thời gian nói`);
  if (process.argv.includes('--show')) console.log(said.map((line) => `  ${line.toLowerCase()}`).join('\n'));
}
console.log(`Tổng: sai ${((100 * wrong) / total).toFixed(1)}% trên ${total} chữ`);
