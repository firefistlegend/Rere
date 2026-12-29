/**
 * Bộ đo phân loại dòng gõ.
 *   npm run eval -- --rules                       chỉ đo quy tắc
 *   npm run eval -- --model duong/dan/model.gguf  đo một model
 *   thêm --data evals/private/ghi-chu.json        đo trên ghi chú thật
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { ClassifyInput, Engine } from '@rere/ai';
import { classify } from '@rere/ai';
import { loadEngine } from '@rere/ai/llama';
import type { Person } from '@rere/core';
import { readLine } from '@rere/core';

type ItemRow = [text: string, lastAnswer: string | null];
interface Case {
  line: string;
  focus?: string;
  recent?: string[];
  kind: string | string[];
  /** Nội dung mục đúng, "moi", "khong_chac", nhiều đáp án chấp nhận được, hoặc null khi không xét. */
  item: string | string[] | null;
  who?: string;
}
interface Scenario {
  id: string;
  people: string[];
  topics: { title: string; items: ItemRow[] }[];
  extra: ItemRow[];
  current: number | null;
  cases: Case[];
}

const { values: args } = parseArgs({
  options: {
    model: { type: 'string' }, rules: { type: 'boolean' }, data: { type: 'string' }, show: { type: 'boolean' }, cpu: { type: 'boolean' },
    timeout: { type: 'string', default: '60000' },
  },
});
const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.INIT_CWD ?? process.cwd();
const file = args.data ? resolve(root, args.data) : resolve(here, 'mau-kiem-tra.json');
if (!existsSync(file)) throw new Error(`Không thấy ${file}`);
const scenarios = JSON.parse(readFileSync(file, 'utf8')) as Scenario[];
const today = new Date(2027, 0, 5, 9);

let engine: Engine | null = null;
let device = 'quy tắc';
if (!args.rules) {
  if (!args.model) throw new Error('Cần --model hoặc --rules');
  const start = performance.now();
  const loaded = await loadEngine(resolve(root, args.model), { gpu: args.cpu ? false : 'auto' });
  engine = loaded;
  device = `${loaded.device}, nạp ${((performance.now() - start) / 1000).toFixed(0)} giây`;
}

const list = (value: string | string[] | null) => (value === null ? null : Array.isArray(value) ? value : [value]);
const score = { kind: [0, 0], item: [0, 0], who: [0, 0], wrong: 0, unsure: 0 } as Record<'kind' | 'item' | 'who', [number, number]> & { wrong: number; unsure: number };
const times: number[] = [];
const misses: string[] = [];

for (const scenario of scenarios) {
  const people: Person[] = scenario.people.map((name, order) => ({ id: name, name, order }));
  const topics = scenario.topics.map((topic) => ({ id: topic.title, title: topic.title }));
  const row = (topicId: string | null) => ([text, lastAnswer]: ItemRow) => ({
    id: text, topicId, text, lastAnswer, status: lastAnswer ? ('cho_chot' as const) : ('mo' as const),
  });
  const items = [...scenario.topics.flatMap((topic) => topic.items.map(row(topic.title))), ...scenario.extra.map(row(null))];
  for (const test of scenario.cases) {
    const input: ClassifyInput = {
      line: test.line,
      facts: readLine(test.line, people, today),
      topics, items, people,
      currentTopicId: scenario.current === null ? null : (scenario.topics[scenario.current]?.title ?? null),
      focusItemId: test.focus ?? null,
      recent: test.recent ?? [],
    };
    const start = performance.now();
    const { result, failure } = await classify(input, engine, today, Number(args.timeout));
    times.push(performance.now() - start);

    const kinds = list(test.kind)!;
    const wantItems = list(test.item);
    const who = result.kind === 'next_step' ? result.ownerId : result.speakerId;
    const kindOk = kinds.includes(result.kind);
    const itemOk = wantItems === null || wantItems.includes(result.itemId);
    const whoOk = (who ?? undefined) === test.who;
    const unsure = result.itemId === 'khong_chac';
    tally(score.kind, kindOk);
    if (wantItems) tally(score.item, itemOk);
    if (test.who) tally(score.who, whoOk);
    if (unsure) score.unsure += 1;
    else if (wantItems && !itemOk) score.wrong += 1;
    if (!kindOk || !itemOk || !whoOk) {
      misses.push(`  "${test.line}"\n     ra ${result.kind} / ${result.itemId} / ${who ?? '-'}${failure ? ` (${failure})` : ''}\n     cần ${kinds.join('|')} / ${wantItems?.join(' | ') ?? '-'} / ${test.who ?? '-'}`);
    }
  }
}

function tally(cell: [number, number], ok: boolean) {
  cell[0] += ok ? 1 : 0;
  cell[1] += 1;
}
const pct = ([ok, all]: [number, number]) => `${Math.round((ok / all) * 100)}% (${ok}/${all})`;
const sorted = [...times].sort((a, b) => a - b);
const at = (q: number) => `${((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0) / 1000).toFixed(1)} giây`;
console.log(`${args.model ?? 'quy tắc'} [${device}]
  Đúng loại dòng          ${pct(score.kind)}   cần 90%
  Đúng mục liên quan      ${pct(score.item)}   cần 85%
  Đúng người khi có tên   ${pct(score.who)}   cần 95%
  Gắn nhầm mục ${score.wrong}, để "Cần xếp" ${score.unsure}
  Thời gian mỗi dòng: giữa ${at(0.5)}, 90% trong ${at(0.9)}`);
if (args.show) console.log(misses.join('\n'));
await (engine as { dispose?: () => Promise<void> } | null)?.dispose?.();
