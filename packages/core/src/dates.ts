import { fold } from './text.ts';

export interface DueMatch {
  /** `YYYY-MM-DD` */
  due: string;
  /** Vị trí cụm ngày trong câu gốc, gồm cả chữ dẫn như "trước", "hạn". */
  start: number;
  end: number;
}

const LEAD =
  '(?:(?:chậm nhất|muộn nhất|trễ nhất|trước|hạn chót|hạn|deadline|vào|đến|xong|trong)\\s*(?:là|:)?\\s+)*(?:ngày\\s+)?';
const L = '(?<![\\p{L}\\p{N}@/])';
const R = '(?![\\p{L}\\p{N}/])';
const WEEKDAY: Record<string, number> = {
  '2': 1, hai: 1, '3': 2, ba: 2, '4': 3, tu: 3, '5': 4, nam: 4, '6': 5, sau: 5, '7': 6, bay: 6, cn: 0,
};

interface Pattern {
  re: RegExp;
  resolve: (match: RegExpExecArray, today: Date) => Date | null;
}

const rx = (body: string, flags = 'iu') => new RegExp(`${L}${LEAD}${body}${R}`, flags);

const PATTERNS: Pattern[] = [
  {
    re: rx('(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?'),
    resolve: (m, today) => calendar(today, Number(m[1]), Number(m[2]), m[3]),
  },
  {
    re: rx('(\\d{1,2})\\s+tháng\\s+(\\d{1,2})(?:\\s+năm\\s+(\\d{4}))?'),
    resolve: (m, today) => calendar(today, Number(m[1]), Number(m[2]), m[3]),
  },
  {
    re: rx('(?:thứ\\s+(2|3|4|5|6|7|hai|ba|tư|năm|sáu|bảy)|(chủ nhật|cn))(?:\\s+(tuần sau|tuần tới|tuần này|này|tới))?'),
    resolve: (m, today) => weekday(today, m[2] ? 0 : WEEKDAY[fold(m[1] ?? '')], m[3]),
  },
  // "t6" viết thường là thứ Sáu; "T6" viết hoa thường là tháng 6 nên không đoán.
  { re: rx('t([2-7])', 'u'), resolve: (m, today) => weekday(today, WEEKDAY[m[1] ?? ''], undefined) },
  { re: rx('hôm nay'), resolve: (_, today) => today },
  { re: rx('(?:ngày mốt|ngày kia|mốt)', 'u'), resolve: (_, today) => addDays(today, 2) },
  // Chỉ nhận "mai" viết thường, vì "Mai" có thể là tên người.
  { re: rx('(?:ngày mai|mai)', 'u'), resolve: (_, today) => addDays(today, 1) },
  { re: rx('(?:cuối tháng(?: này)?)'), resolve: (_, today) => new Date(today.getFullYear(), today.getMonth() + 1, 0) },
  { re: rx('(\\d{1,2})-(\\d{1,2})-(\\d{4})'), resolve: (m, today) => calendar(today, Number(m[1]), Number(m[2]), m[3]) },
  { re: new RegExp(`${L}trong(?:\\s+vòng)?\\s+(\\d{1,2})\\s+ngày${R}`, 'iu'), resolve: (m, today) => addDays(today, Number(m[1])) },
  { re: rx('(\\d{1,2})\\s+ngày(?:\\s+(?:nữa|tới))'), resolve: (m, today) => addDays(today, Number(m[1])) },
  {
    re: new RegExp(`${L}${LEAD.replace('(?:ngày\\s+)?', '')}ngày\\s+(\\d{1,2})${R}`, 'iu'),
    resolve: (m, today) => dayOfMonth(today, Number(m[1])),
  },
];

/** Tìm hạn trong câu tiếng Việt. Cách nói mơ hồ như "cuối tuần" hay "tuần sau" thì không đoán. */
export function findDue(text: string, today: Date): DueMatch | null {
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (const { re, resolve } of PATTERNS) {
    const match = re.exec(text);
    if (!match) continue;
    const date = resolve(match, base);
    if (date) return { due: isoDate(date), start: match.index, end: match.index + match[0].length };
  }
  return null;
}

export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DAY_NAMES = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

/** `2027-01-08` thành "thứ Sáu 08/01". Khác năm thì kèm năm. */
export function dueLabel(due: string, today: Date): string {
  const [y = 0, m = 1, d = 1] = due.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = y === today.getFullYear() ? '' : `/${y}`;
  return `${DAY_NAMES[date.getDay()]} ${pad(d)}/${pad(m)}${year}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function calendar(today: Date, day: number, month: number, year: string | undefined): Date | null {
  const y = year ? (year.length === 2 ? 2000 + Number(year) : Number(year)) : today.getFullYear();
  let date = exact(y, month, day);
  // Không ghi năm mà ngày đã qua thì hiểu là năm sau, trừ khi mới qua chưa tới 2 tháng.
  if (date && !year && date < addDays(today, -60)) date = exact(y + 1, month, day);
  return date;
}

function dayOfMonth(today: Date, day: number): Date | null {
  const here = exact(today.getFullYear(), today.getMonth() + 1, day);
  if (here && here >= today) return here;
  const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  return exact(next.getFullYear(), next.getMonth() + 1, day);
}

function exact(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function weekday(today: Date, target: number | undefined, scope: string | undefined): Date | null {
  if (target === undefined) return null;
  if (scope && /sau|tuần tới/iu.test(scope)) {
    // Tuần bắt đầu từ thứ Hai.
    const monday = addDays(today, -((today.getDay() + 6) % 7));
    return addDays(monday, 7 + ((target + 6) % 7));
  }
  const gap = (target - today.getDay() + 7) % 7;
  return addDays(today, gap === 0 ? 7 : gap);
}
