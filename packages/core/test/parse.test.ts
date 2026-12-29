import { describe, expect, it } from 'vitest';
import type { Person } from '../src/index.ts';
import { dueLabel, findDue, findPerson, parseAgenda, readLine, readTask, similarity } from '../src/index.ts';
import { AGENDA, TODAY } from './helpers.ts';

describe('T2: dán agenda', () => {
  it('ví dụ trong spec tạo đúng 2 topic, 3 mục, thời lượng và output', () => {
    expect(parseAgenda(AGENDA)).toEqual([
      { title: 'Ngân sách Q1', minutes: 15, output: 'con số chốt', items: ['Tổng ngân sách là bao nhiêu?', 'Có gồm quảng cáo không?'] },
      { title: 'Lịch ra mắt', minutes: 10, output: 'ngày ra mắt', items: ['Kho kịp giao trước ngày nào?'] },
    ]);
  });

  it('đọc danh sách đánh số có gạch đầu dòng, không thụt vào (Zalo)', () => {
    const topics = parseAgenda('1. Ngân sách (20 phút)\n- Tổng bao nhiêu?\n- Ai duyệt?\n2. Nhân sự - 10p\n- Tuyển thêm mấy người?');
    expect(topics.map((topic) => [topic.title, topic.minutes, topic.items.length])).toEqual([
      ['Ngân sách', 20, 2],
      ['Nhân sự', 10, 1],
    ]);
  });

  it('đọc danh sách từ Word: tab, dấu chấm tròn, dòng "Output:"', () => {
    const topics = parseAgenda('•\tKế hoạch tháng 1\r\n\to\tLàm gì trước?\r\n\tOutput: danh sách việc\r\n•\tBáo cáo | 1h');
    expect(topics[0]).toMatchObject({ title: 'Kế hoạch tháng 1', output: 'danh sách việc' });
    expect(topics[1]).toMatchObject({ title: 'Báo cáo', minutes: 60, items: [] });
  });

  it('danh sách phẳng một loại dấu thì mỗi dòng là một topic', () => {
    expect(parseAgenda('- A\n- B\n- C')).toHaveLength(3);
    expect(parseAgenda('\n \n')).toEqual([]);
  });

  it('không nhầm số trong tên topic với thời lượng', () => {
    expect(parseAgenda('Ngân sách 2027')[0]).toMatchObject({ title: 'Ngân sách 2027', minutes: null });
    expect(parseAgenda('Gặp 3 khách hàng')[0]).toMatchObject({ title: 'Gặp 3 khách hàng', minutes: null });
  });
});

describe('Hạn bằng tiếng Việt (hôm nay là thứ Ba 05/01/2027)', () => {
  it.each([
    ['gửi báo giá trước thứ 6', '2027-01-08'],
    ['gửi trước thứ sáu', '2027-01-08'],
    ['họp lại thứ 3', '2027-01-12'],
    ['xong thứ hai tuần sau', '2027-01-11'],
    ['nộp chủ nhật', '2027-01-10'],
    ['hạn 15/1', '2027-01-15'],
    ['hạn 20/12', '2027-12-20'],
    ['hạn 15/02/2027', '2027-02-15'],
    ['trước ngày 20', '2027-01-20'],
    ['trước ngày 3', '2027-02-03'],
    ['ngày 2 tháng 3', '2027-03-02'],
    ['gửi ngày mai', '2027-01-06'],
    ['gửi mai nhé', '2027-01-06'],
    ['xong hôm nay', '2027-01-05'],
    ['trong 3 ngày', '2027-01-08'],
    ['cuối tháng', '2027-01-31'],
    ['trước t6', '2027-01-08'],
  ])('%s', (text, due) => {
    expect(findDue(text, TODAY)?.due).toBe(due);
  });

  it.each(['Mai gửi báo giá', 'xong trong T3', 'cuối tuần', 'tuần sau', 'tuyển 5-6 người', 'hạn 31/2', 'tăng 15 triệu', 'có 3 ngày nghỉ'])(
    'không đoán: %s',
    (text) => expect(findDue(text, TODAY)).toBeNull(),
  );

  it('ghi thứ và ngày, thêm năm khi khác năm', () => {
    expect(dueLabel('2027-01-08', TODAY)).toBe('thứ Sáu 08/01');
    expect(dueLabel('2026-12-20', TODAY)).toBe('Chủ nhật 20/12/2026');
  });
});

describe('Ký hiệu tắt', () => {
  const people: Person[] = ['Lan', 'Minh', 'Trần Minh Anh', 'Hà'].map((name, order) => ({ id: name, name, order }));
  const read = (text: string) => readLine(text, people, TODAY);

  it('H5: một dòng có > và @ tạo đủ việc, người và hạn', () => {
    expect(read('> @Minh gửi báo giá trước thứ 6')).toMatchObject({
      symbol: '>', kind: 'next_step', ownerId: 'Minh', text: 'gửi báo giá', due: '2027-01-08',
    });
  });

  it('đọc người nói trước dấu hai chấm', () => {
    expect(read('Lan: 300 triệu, gồm cả quảng cáo')).toMatchObject({ kind: null, speakerId: 'Lan', text: '300 triệu, gồm cả quảng cáo' });
    expect(read('= lan: 300 triệu')).toMatchObject({ kind: 'cau_tra_loi', speakerId: 'Lan', text: '300 triệu' });
  });

  it('tên lạ thì báo lại, không tự thêm người', () => {
    expect(read('Tuấn: không kịp')).toMatchObject({ speakerId: null, unknownName: 'Tuấn', text: 'Tuấn: không kịp' });
    expect(read('> @Tuấn gọi kho')).toMatchObject({ ownerId: null, unknownName: 'Tuấn', text: 'gọi kho' });
  });

  it('không nhầm nhãn thường gặp với tên người', () => {
    for (const text of ['Lưu ý: kho nghỉ', 'Ngân sách: 300 triệu', 'Link: https://a.vn']) expect(read(text).unknownName).toBeNull();
  });

  it('không coi email là gắn tên', () => {
    expect(read('gửi cho a@minh.vn')).toMatchObject({ ownerId: null, unknownName: null });
  });

  it('nhận tên đầy đủ, tên không dấu và tên gọi; trùng tên thì không đoán', () => {
    expect(findPerson('ha', people)?.id).toBe('Hà');
    expect(findPerson('Anh', people)?.id).toBe('Trần Minh Anh');
    const twins = [...people, { id: 'x', name: 'Lê Anh', order: 9 }];
    expect(findPerson('Anh', twins)).toBeNull();
  });

  it('đọc người phụ trách đứng đầu câu khi dòng không có ký hiệu', () => {
    expect(readTask('Minh sẽ gửi báo giá trước thứ 6', people, TODAY)).toEqual({ text: 'gửi báo giá', ownerId: 'Minh', due: '2027-01-08' });
    expect(readTask('anh Minh gửi báo giá trước thứ sáu', people, TODAY)).toEqual({ text: 'gửi báo giá', ownerId: 'Minh', due: '2027-01-08' });
    const called = [...people, { id: 'Anh', name: 'Anh', order: 9 }];
    expect(readTask('Anh Minh gửi báo giá', called, TODAY).ownerId).toBe('Minh');
    expect(readTask('Anh gửi báo giá', called, TODAY).ownerId).toBe('Anh');
  });

  it('so khớp bỏ dấu và bỏ từ đệm', () => {
    expect(similarity('ngan sach tong bao nhieu', 'Tổng ngân sách là bao nhiêu?')).toBe(1);
    expect(similarity('kho thiếu người', 'Tổng ngân sách là bao nhiêu?')).toBe(0);
  });
});
