import type { Person } from './model.ts';
import { squash, upperFirst } from './text.ts';

/**
 * Model chép lời trả về toàn chữ hoa, không dấu câu, số viết bằng chữ. Hàm này đưa về dạng dễ đọc
 * và giống cách người dùng gõ ghi chú, nhờ vậy so với ghi chú mới khớp.
 */
export function tidySpeech(raw: string, people: readonly Pick<Person, 'name'>[] = []): string {
  const tokens = squash(raw).toLocaleLowerCase('vi').split(' ').filter(Boolean);
  return upperFirst(nameWords(digits(tokens), people).join(' '));
}

/** Model chép kỹ đã viết hoa và chấm câu, nhưng lúc viết "20" lúc viết "hai mươi". Đưa số về một kiểu, giữ nguyên phần còn lại. */
export function tidyWritten(raw: string): string {
  return squash(raw)
    .split(/(?<=[.,;:!?…]) /)
    .map((phrase) => {
      const [, body = '', end = ''] = /^(.*?)([.,;:!?…]*)$/.exec(phrase)!;
      const written = body.split(' ');
      return digits(written.map((token) => token.toLocaleLowerCase('vi')), written).join(' ') + end;
    })
    .join(' ');
}

const DIGIT: Record<string, number> = { một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, nhăm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9 };
const SCALE = new Set(['nghìn', 'ngàn', 'triệu', 'tỷ', 'tỉ']);
const digit = (token: string | undefined): number | null => (token !== undefined && Object.hasOwn(DIGIT, token) ? DIGIT[token]! : null);

/**
 * Đọc một số dưới một nghìn. `sure` là chắc chắn đang nói số: một chữ đứng riêng như "năm" hay "ba"
 * thường mang nghĩa khác nên chỉ đổi khi có chữ đi kèm nói rõ.
 */
function readNumber(tokens: readonly string[], start: number): { value: number; next: number; sure: boolean } | null {
  let at = start;
  let value = 0;
  let sure = false;
  const hundreds = digit(tokens[at]);
  if (hundreds !== null && tokens[at + 1] === 'trăm') {
    value = hundreds * 100;
    at += 2;
    sure = true;
    if (tokens[at] === 'linh' || tokens[at] === 'lẻ') {
      const unit = digit(tokens[at + 1]);
      return unit === null ? { value, next: at, sure } : { value: value + unit, next: at + 2, sure };
    }
  }
  // "hai mươi năm" là hai mươi năm trời; số 25 đọc là "hai mươi lăm".
  const unitAfterTen = (token: string | undefined) => (token === 'năm' ? null : digit(token));
  if (tokens[at] === 'mười') {
    const unit = unitAfterTen(tokens[at + 1]);
    return { value: value + 10 + (unit ?? 0), next: at + (unit === null ? 1 : 2), sure: true };
  }
  const first = digit(tokens[at]);
  if (first !== null && tokens[at + 1] === 'mươi') {
    const unit = unitAfterTen(tokens[at + 2]);
    return { value: value + first * 10 + (unit ?? 0), next: at + (unit === null ? 2 : 3), sure: true };
  }
  if (first !== null && (tokens[at + 1] === 'lăm' || tokens[at + 1] === 'mốt')) {
    return { value: value + first * 10 + digit(tokens[at + 1])!, next: at + 2, sure: true };
  }
  if (sure) return { value, next: at, sure };
  return first === null ? null : { value: first, next: at + 1, sure: false };
}

/** Đổi số đọc bằng chữ sang chữ số. `written` là cách viết của những chữ không đổi. */
function digits(tokens: readonly string[], written: readonly string[] = tokens): string[] {
  const out: string[] = [];
  let at = 0;
  let afterDay = false;
  while (at < tokens.length) {
    const number = readNumber(tokens, at);
    const next = number && tokens[number.next];
    const previous = tokens[at - 1] ?? '';
    const percent = next === 'phần' && tokens[number!.next + 1] === 'trăm';
    const isDay = (previous === 'ngày' || previous === 'mùng' || previous === 'mồng') && next === 'tháng';
    const isMonth = previous === 'tháng' && afterDay;
    if (number && (number.sure || percent || isDay || isMonth || (next && SCALE.has(next)) || next === 'giờ')) {
      out.push(percent ? `${number.value}%` : String(number.value));
      at = number.next + (percent ? 2 : 0);
      afterDay = previous === 'ngày' || previous === 'mùng' || previous === 'mồng';
      continue;
    }
    if (tokens[at] !== 'tháng') afterDay = false;
    out.push(written[at]!);
    at += 1;
  }
  return out;
}

const TITLE = new Set(['anh', 'chị', 'em', 'bạn', 'cô', 'chú', 'bác', 'ông', 'bà', 'thầy', 'sếp']);
const AFTER_NAME = new Set(['ơi', 'nói', 'bảo', 'báo', 'gửi', 'lo', 'sẽ', 'phải', 'cần', 'phụ', 'chuẩn', 'kiểm', 'nhé', 'à']);

/** Tên người dự trùng với từ thường ("an", "mai", "hà"), nên chỉ viết hoa khi chữ đứng cạnh cho thấy đó là người. */
function nameWords(tokens: readonly string[], people: readonly Pick<Person, 'name'>[]): string[] {
  const out = [...tokens];
  const names = people.map(({ name }) => ({ written: squash(name).split(' '), said: squash(name).toLocaleLowerCase('vi').split(' ') }));
  names.sort((a, b) => b.said.length - a.said.length);
  for (let at = 0; at < tokens.length; at += 1) {
    const hit = names.find(({ said }) => said.every((word, index) => tokens[at + index] === word));
    if (!hit) continue;
    const next = tokens[at + hit.said.length];
    if (hit.said.length > 1 || TITLE.has(tokens[at - 1] ?? '') || AFTER_NAME.has(next ?? '')) {
      hit.written.forEach((word, index) => (out[at + index] = word));
      at += hit.said.length - 1;
    }
  }
  return out;
}
