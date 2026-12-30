const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const SCALES = ['', 'nghìn', 'triệu', 'tỷ'];
/** Các cách đọc hoặc viết khác nhau của cùng một từ. */
const SAME: Record<string, string> = {
  mốt: 'một', tư: 'bốn', lăm: 'năm', nhăm: 'năm', ngàn: 'nghìn', linh: 'lẻ', bẩy: 'bảy', tỉ: 'tỷ', mười: 'mươi', km: 'ki lô mét', phẩy: '',
};

/**
 * Tách một đoạn thành từng chữ để chấm. Số được đổi ra cách đọc và các cách đọc tương đương được gộp,
 * để "25" và "hai mươi lăm" không bị tính là sai.
 */
export function spoken(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/(\d)[.,\s](?=\d{3}(?:\D|$))/g, '$1')
    .replace(/(\d)[.,](\d)/g, '$1 phẩy $2')
    .replace(/%/g, ' phần trăm ')
    .replace(/\d+/g, (digits) => (digits.length > 12 ? ` ${digits} ` : ` ${read(Number(digits)).join(' ')} `))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .flatMap((word) => (Object.hasOwn(SAME, word) ? SAME[word]! : word).split(' '))
    .filter(Boolean);
}

function read(value: number): string[] {
  if (value === 0) return ['không'];
  const groups: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 1000)) groups.push(rest % 1000);
  return groups.flatMap((group, index) => (group ? [[...hundreds(group, index < groups.length - 1), SCALES[index]!]] : [])).reverse().flat().filter(Boolean);
}

function hundreds(value: number, full: boolean): string[] {
  const [hundred, ten, unit] = [Math.floor(value / 100), Math.floor((value % 100) / 10), value % 10];
  const out = hundred || full ? [DIGITS[hundred]!, 'trăm'] : [];
  if (ten === 0) {
    if (unit && out.length > 0) out.push('lẻ');
  } else out.push(...(ten === 1 ? ['mười'] : [DIGITS[ten]!, 'mươi']));
  if (unit) out.push(DIGITS[unit]!);
  return out;
}
