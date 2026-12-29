/**
 * Đo tốc độ AI trên một máy: nạp model, đọc lời nhắc, viết câu trả lời.
 *   npm run toc-do -w @rere/evals -- duong/dan/model.gguf [--cpu]
 */
import { cpus, totalmem } from 'node:os';
import { getLlama, LlamaLogLevel } from 'node-llama-cpp';

const [path] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!path) throw new Error('Cần đường dẫn tới model');
const gpu = process.argv.includes('--cpu') ? false : 'auto';
const seconds = (from: number) => (performance.now() - from) / 1000;

const llama = await getLlama({ gpu, build: 'never', logLevel: LlamaLogLevel.warn, progressLogs: false });
console.log(`Máy: ${cpus()[0]?.model}, ${cpus().length} luồng, ${(totalmem() / 2 ** 30).toFixed(0)} GB RAM`);
console.log(`Chạy bằng: ${llama.gpu || 'cpu'}, ${llama.cpuMathCores} luồng tính. ${llama.systemInfo.trim()}`);

let start = performance.now();
const model = await llama.loadModel({ modelPath: path });
const context = await model.createContext({ contextSize: 6144 });
console.log(`Nạp model: ${seconds(start).toFixed(1)} giây, ${model.gpuLayers} lớp trên GPU`);

const sequence = context.getSequence();
const text = model.tokenize('Nhóm họp về ngân sách quý một và ngày giao hàng, còn vài điểm chưa chốt. '.repeat(60)).slice(0, 800);
const read = async (count: number) => {
  start = performance.now();
  await sequence.evaluateWithoutGeneratingNewTokens(text.slice(0, count));
  return `${(count / seconds(start)).toFixed(1)} token/giây`;
};
console.log(`Đọc 800 token: ${await read(800)}`);
console.log(`Đọc 60 token: ${await read(60)}`);

start = performance.now();
let written = 0;
for await (const _ of sequence.evaluate([model.tokens.bos ?? text[0]!], { temperature: 0, yieldEogToken: true })) if (++written >= 24) break;
console.log(`Viết 24 token: ${(written / seconds(start)).toFixed(1)} token/giây`);
await llama.dispose();
