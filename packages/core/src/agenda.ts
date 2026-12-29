import { squash } from './text.ts';

export interface AgendaTopic {
  title: string;
  minutes: number | null;
  output: string;
  items: string[];
}

const BULLET = /^(?:[-–—+*•●○▪◦·]|\d{1,2}[.)]|[a-zđ][.)]|[ivx]{1,4}[.)])\s+/iu;
const NUMBERED = /^\d{1,2}[.)]\s+/u;
const OUTPUT = /^(?:output|kết quả|đầu ra|mục tiêu)\s*[:：]\s*/iu;
const MINUTES = /^(\d{1,3})\s*(?:p|ph|phút|min|mins|minutes|')$/iu;
const HOURS = /^(\d{1,2})(?:[.,](\d))?\s*(?:h|giờ|tiếng)$/iu;
const TRAILING = /[\s]*[-–(]\s*(\d{1,3}\s*(?:p|ph|phút|min|')|\d{1,2}(?:[.,]\d)?\s*(?:h|giờ|tiếng))\s*\)?\s*$/iu;

/** Đọc agenda dán từ Zalo, email hay Word: mỗi dòng là một topic, dòng thụt vào là một mục cần chốt. */
export function parseAgenda(text: string): AgendaTopic[] {
  const lines = text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => raw.replace(/\u00a0/g, ' ').replace(/\t/g, '    ').trimEnd())
    .filter((raw) => raw.trim() !== '')
    .map((raw) => {
      const body = raw.trimStart();
      return { indent: raw.length - body.length, numbered: NUMBERED.test(body), bullet: BULLET.test(body), body };
    });
  if (lines.length === 0) return [];

  const base = Math.min(...lines.map((line) => line.indent));
  const nested = lines.some((line) => line.indent > base);
  // Không có dòng nào thụt vào: dấu gạch đầu dòng nằm dưới một dòng số hoặc dòng trơn là mục con.
  const flatTopic = (line: (typeof lines)[number]) => line.numbered || !line.bullet;
  const mixed = !nested && lines.some(flatTopic) && lines.some((line) => !flatTopic(line)) && flatTopic(lines[0]!);

  const topics: AgendaTopic[] = [];
  for (const line of lines) {
    const content = squash(line.body.replace(BULLET, ''));
    if (!content) continue;
    const current = topics.at(-1);
    if (current && OUTPUT.test(content)) {
      current.output = content.replace(OUTPUT, '');
      continue;
    }
    const isItem = nested ? line.indent > base : mixed && !flatTopic(line);
    if (isItem && current) current.items.push(content);
    else topics.push(parseTopic(content));
  }
  return topics;
}

export function parseTopic(line: string): AgendaTopic {
  const topic: AgendaTopic = { title: '', minutes: null, output: '', items: [] };
  const [head = '', ...rest] = line.split(/\s*\|\s*/);
  topic.title = head.trim();
  for (const part of rest) {
    const minutes = parseMinutes(part);
    if (minutes !== null) topic.minutes = minutes;
    else if (part.trim()) topic.output = part.replace(OUTPUT, '').trim();
  }
  if (topic.minutes === null) {
    const tail = TRAILING.exec(topic.title);
    const minutes = tail ? parseMinutes(tail[1] ?? '') : null;
    if (tail && minutes !== null && tail.index > 0) {
      topic.minutes = minutes;
      topic.title = topic.title.slice(0, tail.index).trim();
    }
  }
  return topic;
}

function parseMinutes(text: string): number | null {
  const value = text.trim();
  const minutes = MINUTES.exec(value);
  if (minutes) return Number(minutes[1]) || null;
  const hours = HOURS.exec(value);
  if (hours) return Math.round((Number(hours[1]) + Number(`0.${hours[2] ?? 0}`)) * 60) || null;
  return null;
}
