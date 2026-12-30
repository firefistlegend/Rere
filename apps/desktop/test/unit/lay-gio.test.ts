import { describe, expect, it } from 'vitest';
import { settle, timeSentences } from '../../src/main/align.ts';

const quick = [
  { startMs: 1000, endMs: 5000, text: 'Mình chốt ngân sách là 20 triệu nhé' },
  { startMs: 6000, endMs: 9000, text: 'Anh Minh gửi pho lâu ắp cho khách' },
];

describe('Chọn chữ khi hai bản nghe khác nhau', () => {
  /** Mọi chữ đều chắc, trừ những chữ có dấu `~` ở đầu. */
  const heard = (line: string) => ({ text: line.replaceAll('~', ''), sure: line.split(' ').map((word) => (word.startsWith('~') ? 0.5 : 0.99)) });
  const pick = (fine: string, quickText: string) => settle(heard(fine), [{ text: quickText }]);

  it('model chép kỹ không chắc thì lấy chữ của bản chép nhanh, giữ viết hoa và dấu câu', () => {
    expect(pick('Khám ~tay mũi họng, ~Nghỉ một ~lát.', 'khám tai mũi họng nghĩ một lúc')).toBe('Khám tai mũi họng, Nghĩ một lúc.');
    expect(pick('hội chứng ~duyệt kích thích', 'hội chứng ruột kích thích')).toBe('hội chứng ruột kích thích');
  });

  it('model chép kỹ chắc thì giữ nguyên', () => {
    expect(pick('Khám tay mũi họng.', 'khám tai mũi họng')).toBe('Khám tay mũi họng.');
  });

  it('không đổi từ nước ngoài, số, tiếng đệm, cụm dài và chữ mà bản kia không có', () => {
    expect(pick('gửi ~follow-up cho ~marketing', 'gửi pho lâu ắp cho mác két tinh')).toBe('gửi follow-up cho marketing');
    expect(pick('chốt ~20 triệu', 'chốt hai mươi triệu')).toBe('chốt 20 triệu');
    expect(pick('mình ~có đi', 'mình ờ đi')).toBe('mình có đi');
    expect(pick('các ~tế ~bào ~điện đó', 'các cất tới bao đó')).toBe('các tế bào điện đó');
    expect(pick('mình ~sẽ đi', 'mình đi')).toBe('mình sẽ đi');
    expect(pick('mình ~đi', 'mình cũng đi')).toBe('mình đi');
  });

  it('không đổi tên người dự và từ có trong agenda', () => {
    expect(settle(heard('nhờ ~Minh gửi'), [{ text: 'nhờ mình gửi' }], new Set(['minh']))).toBe('nhờ Minh gửi');
    expect(pick('nhờ ~Minh gửi', 'nhờ mình gửi')).toBe('nhờ Mình gửi');
  });
});

describe('Lấy giờ cho bản chép kỹ', () => {
  it('tách câu theo dấu câu, mỗi câu lấy giờ của những chữ giống nhau ở bản chép nhanh', () => {
    const rows = timeSentences('Mình chốt ngân sách là 20 triệu nhé. Anh Minh gửi follow-up cho khách.', quick, 0, 10_000);
    expect(rows.map((row) => row.text)).toEqual(['Mình chốt ngân sách là 20 triệu nhé.', 'Anh Minh gửi follow-up cho khách.']);
    expect(rows[0]).toMatchObject({ startMs: 1000, endMs: 5000 });
    expect(rows[1]).toMatchObject({ startMs: 6000, endMs: 9000 });
  });

  it('chữ mà bản chép nhanh bỏ sót nằm giữa hai chữ đã biết giờ', () => {
    const rows = timeSentences('Mình chốt ngân sách là 20 triệu nhé. Rồi sang phần kho. Anh Minh gửi pho lâu ắp cho khách.', quick, 0, 10_000);
    expect(rows).toHaveLength(3);
    expect(rows[1]!.startMs).toBeGreaterThanOrEqual(5000);
    expect(rows[1]!.endMs).toBeLessThanOrEqual(6300);
  });

  it('câu cụt được gộp với câu bên cạnh', () => {
    expect(timeSentences('Vâng. Mình chốt ngân sách là 20 triệu nhé. Dạ.', quick, 0, 10_000).map((row) => row.text)).toEqual([
      'Vâng. Mình chốt ngân sách là 20 triệu nhé. Dạ.',
    ]);
  });

  it('không có dấu câu thì tách ở chỗ người nói nghỉ rõ', () => {
    const rows = timeSentences('Mình chốt ngân sách là 20 triệu nhé anh Minh gửi pho lâu ắp cho khách', quick, 0, 10_000);
    expect(rows.map((row) => row.text)).toEqual(['Mình chốt ngân sách là 20 triệu nhé', 'anh Minh gửi pho lâu ắp cho khách']);
    const close = [{ startMs: 1000, endMs: 5000, text: 'Mình chốt ngân sách là' }, { startMs: 5200, endMs: 6000, text: '20 triệu nhé' }];
    expect(timeSentences('Mình chốt ngân sách là 20 triệu nhé', close, 0, 10_000), 'ngập ngừng ngắn thì vẫn là một câu').toHaveLength(1);
  });

  it('hai bản nghe hơi khác nhau thì ưu tiên từ của cuộc họp, ngoài ra tin bản chép kỹ', () => {
    const terms = new Set(['chốt', 'kho']);
    const heard = [{ startMs: 0, endMs: 4000, text: 'Mình chốt báo giá kho cho khác' }];
    expect(timeSentences('Mình chút báo giá khó cho khách.', heard, 0, 5000, terms)[0]!.text).toBe('Mình chốt báo giá kho cho khách.');
    expect(timeSentences('Mình chút báo giá khó cho khách.', heard, 0, 5000)[0]!.text).toBe('Mình chút báo giá khó cho khách.');
    expect(timeSentences('Mình xem báo giá phòng cho khách.', heard, 0, 5000, terms)[0]!.text, 'khác hẳn thì không đổi').toBe('Mình xem báo giá phòng cho khách.');
  });

  it('giờ luôn nằm trong đoạn và không chạy lùi, kể cả khi hai bản khác hẳn nhau', () => {
    const rows = timeSentences('Let us review the roadmap first. Then we decide on pricing.', quick, 0, 10_000);
    let last = 0;
    for (const row of rows) {
      expect(row.startMs).toBeGreaterThanOrEqual(last);
      expect(row.endMs).toBeGreaterThan(row.startMs);
      expect(row.endMs).toBeLessThanOrEqual(10_000);
      last = row.startMs;
    }
    expect(rows).toHaveLength(2);
  });
});
