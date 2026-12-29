/** Bỏ dấu, chữ thường: dùng để so khớp, không dùng để hiển thị. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

const STOP = new Set(
  'la va co khong cho cua thi ma nay do kia duoc bao nhieu nao gi ai the a nhe nha roi se da dang cac nhung mot voi trong den tu ve can phai hay hoac luc khi'.split(
    ' ',
  ),
);

export function words(text: string): string[] {
  return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function keywords(text: string): string[] {
  return words(text).filter((word) => !STOP.has(word));
}

/** Mức giống nhau 0..1: phần từ khóa của câu ngắn hơn xuất hiện trong câu kia. */
export function similarity(a: string, b: string): number {
  const left = new Set(keywords(a));
  const right = new Set(keywords(b));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

export function squash(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function upperFirst(text: string): string {
  return text.charAt(0).toLocaleUpperCase('vi') + text.slice(1);
}
