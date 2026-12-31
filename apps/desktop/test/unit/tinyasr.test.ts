import { describe, expect, it } from 'vitest';
import { softenVad } from '../../scripts/tzf.ts';
import { within } from '../../src/main/align.ts';
import { spokenSentences } from '../../src/main/ears.ts';

/** Mỗi chữ dài 0,2 giây, cách chữ sau `gap` giây. */
function spoken(line: string, gaps: Record<number, number> = {}) {
  let at = 1;
  return line.split(' ').map((text, index) => {
    at += gaps[index] ?? 0.05;
    const start = at;
    at += 0.2;
    return { text, start, end: at };
  });
}

describe('Chia câu cho bản chép của TinyASR', () => {
  it('tách theo dấu câu, giờ tính từ đầu bản ghi', () => {
    const said = spokenSentences(spoken('Mình chốt nhé. Có cần thuê thêm không? Cảm ơn'), 60_000);
    expect(said.map(({ text }) => text)).toEqual(['Mình chốt nhé.', 'Có cần thuê thêm không? Cảm ơn']);
    expect(said[0]).toMatchObject({ startMs: 61_050, endMs: 61_750 });
    expect(said[1]!.startMs).toBe(61_800);
  });

  it('người nói ngập ngừng giữa câu thì vẫn là một câu', () => {
    expect(spokenSentences(spoken('Anh Minh gửi báo giá cho khách.', { 5: 1.5 }), 0)).toHaveLength(1);
  });

  it('câu quá dài thì tách ở chỗ nghỉ', () => {
    const long = Array.from({ length: 40 }, (_, index) => `chữ${index}`).join(' ');
    expect(spokenSentences(spoken(long, { 18: 0.5 }), 0).map(({ text }) => text.split(' ').length)).toEqual([18, 22]);
  });
});

it('Lượt chép kỹ chỉ lấy phần câu nằm trong đoạn đang nghe', () => {
  const quick = [{ startMs: 0, endMs: 8000, text: 'một hai ba bốn năm sáu bảy tám' }, { startMs: 9000, endMs: 10_000, text: 'chín mười' }];
  expect(within(quick, 0, 6000).map(({ text }) => text)).toEqual(['một hai ba bốn năm sáu']);
  expect(within(quick, 6000, 12_000).map(({ text }) => text)).toEqual(['bảy tám', 'chín mười']);
});

describe('Nới bộ lọc tiếng nói trong file model', () => {
  const chars = (value: string) => {
    const size = Buffer.alloc(2);
    size.writeUInt16LE(Buffer.byteLength(value));
    return Buffer.concat([size, Buffer.from(value)]);
  };
  const number = (value: number) => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(value);
    return size;
  };
  const weights = Buffer.from('trọng số');
  const file = (...settings: [string, string][]) =>
    Buffer.concat([Buffer.from('TZF7'), number(1), chars('dim'), number(7), number(settings.length), ...settings.flatMap(([name, value]) => [chars(name), chars(value)]), weights]);

  it('ghi mức mới, giữ các cài đặt khác, và trọng số không lệch khỏi vị trí chia hết cho 4', () => {
    for (const before of [file(['lang.0', 'vi']), file(['lang.0', 'vi'], ['vad_on', '0.5']), file(['a', 'tiếng Việt'])]) {
      const after = softenVad(before);
      expect(after.toString()).toContain('vad_on\u0004\u00000.15');
      expect(after.toString()).toContain('vad_off\u0004\u00000.10');
      expect(after.toString().match(/vad_on/g)).toHaveLength(1);
      expect(after.subarray(-weights.length)).toEqual(weights);
      expect((after.length - before.length) % 4).toBe(0);
    }
  });

  it('file lạ thì dừng', () => expect(() => softenVad(Buffer.from('TZF9....'))).toThrow('TZF7'));
});
