import { fold, splitAt, upperFirst } from '@rere/core';
import type { Heard } from './cohere.ts';
import type { Said } from './cut.ts';

/** Câu ngắn hơn chừng này chữ, như "Vâng." hay "Dạ đúng.", được gộp với câu bên cạnh. */
const TINY = 3;
const SHORTEST_MS = 300;
/** Bản chép kỹ có khi không chấm câu. Khi đó tách ở chỗ người nói nghỉ rõ, hoặc ở mọi chỗ nghỉ nếu câu đã quá dài. */
const PAUSE_MS = 700;
const LONG = 28;

/** Model chép kỹ chắc dưới mức này thì coi như đang đoán. Mức này đo trên hội thoại thật, xem evals/README.md. */
const GUESSING = 0.8;
/** Chỉ đổi cụm ngắn. Cụm dài khác hẳn nhau thì bản chép nhanh cũng thường sai. */
const SWAP = 2;
const FILLERS = new Set(['à', 'á', 'ạ', 'ấ', 'ấy', 'đấy', 'ậm', 'ầm', 'ha', 'ô', 'ồ', 'ơ', 'ờ', 'ờm', 'ớ', 'ư', 'ừ', 'ừm', 'ưm', 'ý']);
/** Một tiếng viết đúng kiểu tiếng Việt, đã bỏ dấu. Chữ không khớp là từ nước ngoài, thứ mà bản chép nhanh không viết được. */
const SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|th|tr|qu|[bcdghklmnprstvx])?(uye|uya|uyu|uy|ieu|yeu|oai|oay|oeo|uoi|uou|uay|uao|ie|ye|uo|ua|ue|oa|oe|oo|ia|iu|ai|ao|au|ay|eo|eu|oi|ui|uu|[aeiouy])(ch|ng|nh|[cmnpt])?$/;

/**
 * Hai model sai ở những chỗ khác nhau. Chỗ nào hai bản khác nhau mà model chép kỹ không chắc thì lấy chữ của bản chép nhanh:
 * "tay mũi họng" thành "tai mũi họng". Số, từ nước ngoài, tiếng đệm và từ của cuộc họp (`terms`) thì không đổi.
 */
export function settle({ text, sure }: Heard, quick: readonly Pick<Said, 'text'>[], terms: ReadonlySet<string> = new Set()): string {
  const written = text.split(' ');
  const heard = quick.flatMap(({ text: line }) => line.split(/\s+/).filter(Boolean).map(plain));
  const mine = written.map(plain);
  const swappable = (word: string) => SYLLABLE.test(fold(word)) && !FILLERS.has(word);
  const pairs = match(mine, heard, (a, b) => (a === b ? 0 : fold(a) === fold(b) ? 0.5 : 1));
  const same = pairs.flatMap((pair, index) => (pair >= 0 && heard[pair] === mine[index] ? [[index, pair] as const] : []));
  const out: string[] = [];
  let [from, heardFrom] = [0, 0];
  for (const [to, heardTo] of [...same, [mine.length, heard.length] as const]) {
    const old = written.slice(from, to);
    const other = heard.slice(heardFrom, heardTo);
    const short = old.length > 0 && other.length > 0 && old.length <= SWAP && other.length <= SWAP;
    const unsure = Math.min(...sure.slice(from, to)) < GUESSING && !mine.slice(from, to).some((word) => terms.has(word));
    if (short && unsure && [...mine.slice(from, to), ...other].every(swappable)) {
      const end = /[^\p{L}\p{N}]*$/u.exec(old.at(-1)!)![0];
      out.push(other.map((word, index) => (/^\P{L}*\p{Lu}/u.test(old[index] ?? '') ? upperFirst(word) : word)).join(' ') + end);
    } else out.push(...old);
    if (to < mine.length) out.push(written[to]!);
    [from, heardFrom] = [to + 1, heardTo + 1];
  }
  return out.join(' ');
}

/** Phần của bản chép nhanh nằm trong một quãng. Câu vắt qua mép thì chỉ lấy những chữ ở trong. */
export function within(quick: readonly Said[], fromMs: number, toMs: number): Said[] {
  return quick
    .flatMap((said) => splitAt(said, fromMs).flatMap((part) => splitAt(part, toMs)))
    .filter(({ startMs, endMs }) => (startMs + endMs) / 2 >= fromMs && (startMs + endMs) / 2 < toMs);
}

/**
 * Model chép kỹ viết chữ tốt hơn nhưng không nói câu nào ở giây thứ mấy. Bản chép nhanh thì biết giờ,
 * nên so hai bản từng chữ một để lấy giờ, rồi tách câu theo dấu câu và quãng nghỉ.
 *
 * `terms` là từ của cuộc họp này (tên người dự, chữ trong agenda, "chốt"). Hai bản nghe hơi khác nhau mà bản chép nhanh
 * ra đúng một từ trong đó thì lấy từ ấy: "chút ngân sách" thành "chốt ngân sách".
 */
export function timeSentences(text: string, quick: readonly Said[], fromMs: number, toMs: number, terms: ReadonlySet<string> = new Set()): Said[] {
  const written = text.split(/\s+/).filter(Boolean);
  const timed = quick.flatMap(({ startMs, endMs, text: line }, sentence) => {
    const parts = line.split(/\s+/).filter(Boolean);
    const each = (endMs - startMs) / parts.length;
    const pause = sentence > 0 ? startMs - quick[sentence - 1]!.endMs : 0;
    return parts.map((part, index) => ({
      key: keyOf(part), word: plain(part), startMs: startMs + index * each, endMs: startMs + (index + 1) * each,
      /** Quãng nghỉ ngay trước chữ này, nếu nó mở đầu một câu của bản chép nhanh. */
      pause: index === 0 && sentence > 0 ? pause : null,
    }));
  });
  const pairs = match(written.map(keyOf), timed.map(({ key }) => key));
  // Chỉ tin quãng nghỉ khi chữ ngay trước hoặc ngay sau nó giống nhau ở hai bản.
  const sure = pairs.map((pair, index) => pair >= 0 && timed[pair]!.key === keyOf(written[index]!));
  const pauses = pairs.map((pair, index) => (pair >= 0 && (sure[index] || sure[index - 1]) ? timed[pair]!.pause : null));
  pairs.forEach((pair, index) => {
    const heard = pair < 0 ? '' : timed[pair]!.word;
    const mine = plain(written[index]!);
    if (heard && heard !== mine && terms.has(heard) && !terms.has(mine) && nearly(keyOf(mine), keyOf(heard))) {
      written[index] = written[index]!.replace(/[\p{L}\p{N}]+/u, (old) => (old === old.toLocaleLowerCase('vi') ? heard : heard.charAt(0).toLocaleUpperCase('vi') + heard.slice(1)));
    }
  });
  const starts: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < written.length; index += 1) {
    const exact = pairs[index]! < 0 ? undefined : timed[pairs[index]!];
    if (exact) {
      starts.push(exact.startMs);
      ends.push(exact.endMs);
      continue;
    }
    // Chữ bản kia không có thì chia đều quãng trống giữa hai chữ đã biết giờ.
    let next = index;
    while (next < written.length && pairs[next]! < 0) next += 1;
    const left = ends[index - 1] ?? timed[0]?.startMs ?? fromMs;
    const right = Math.max(left, next < written.length ? timed[pairs[next]!]!.startMs : (timed.at(-1)?.endMs ?? toMs));
    const each = (right - left) / (next - index);
    starts.push(left);
    ends.push(left + each);
  }
  return sentencesOf(written, pauses).map(([from, to]) => {
    const startMs = Math.round(starts[from]!);
    return { startMs, endMs: Math.max(startMs + SHORTEST_MS, Math.round(ends[to - 1]!)), text: written.slice(from, to).join(' ') };
  });
}

const plain = (word: string) => word.normalize('NFC').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]/gu, '');
/** Khác nhau nhiều nhất một chữ cái, không kể dấu. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let head = 0;
  while (head < a.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail += 1;
  return Math.max(a.length, b.length) - head - tail <= 1;
}
const keyOf = (word: string) => fold(word).replace(/[^\p{L}\p{N}%]/gu, '');

/** Ghép từng chữ của `a` với một chữ của `b` theo đúng thứ tự, sao cho ít phải sửa nhất. -1 là không có chữ tương ứng. */
function match(a: readonly string[], b: readonly string[], price = (x: string, y: string): number => (x === y ? 0 : 1)): number[] {
  const cost = Array.from({ length: a.length + 1 }, (_, row) => Array.from({ length: b.length + 1 }, (_, column) => (row === 0 ? column : column === 0 ? row : 0)));
  const change = (row: number, column: number) => cost[row - 1]![column - 1]! + price(a[row - 1]!, b[column - 1]!);
  for (let row = 1; row <= a.length; row += 1) {
    for (let column = 1; column <= b.length; column += 1) {
      cost[row]![column] = Math.min(change(row, column), cost[row - 1]![column]! + 1, cost[row]![column - 1]! + 1);
    }
  }
  const pairs = a.map(() => -1);
  let row = a.length;
  let column = b.length;
  while (row > 0 && column > 0) {
    if (cost[row]![column] === change(row, column)) pairs[--row] = --column;
    else if (cost[row]![column] === cost[row - 1]![column]! + 1) row -= 1;
    else column -= 1;
  }
  return pairs;
}

/** Chia chữ thành câu theo dấu câu. `pauses` là quãng nghỉ trước mỗi chữ, nếu có; nghỉ từ `cutMs` trở lên thì tách dù không có dấu câu. */
export function sentencesOf(words: readonly string[], pauses: readonly (number | null)[], cutMs = PAUSE_MS): [from: number, to: number][] {
  const out: [number, number][] = [];
  let from = 0;
  words.forEach((word, index) => {
    const last = index === words.length - 1;
    if (!last && (index + 1 - from < TINY || !/[.?!…]["”)]*$/.test(word))) return;
    if (last && out.length > 0 && index + 1 - from < TINY) out.at(-1)![1] = index + 1;
    else out.push([from, index + 1]);
    from = index + 1;
  });
  return out.flatMap(([start, end]) => {
    const cuts = [start];
    for (let index = start + TINY; index <= end - TINY; index += 1) {
      const pause = pauses[index] ?? null;
      if (pause !== null && index - cuts.at(-1)! >= TINY && (pause >= cutMs || end - start > LONG)) cuts.push(index);
    }
    return cuts.map((cut, index): [number, number] => [cut, cuts[index + 1] ?? end]);
  });
}
