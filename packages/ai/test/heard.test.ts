import { acceptSegment, addAnswer, addNote, addRecording, addSegment, dismissSegment, get, list, sortNote } from '@rere/core';
import { describe, expect, it } from 'vitest';
import { classify, inputFor, kindOfSpeech, unrecorded } from '../src/index.ts';
import { meeting, T0, TODAY } from '../../core/test/helpers.ts';

const people = [{ id: 'p1', name: 'Minh', order: 1 }, { id: 'p2', name: 'Lan', order: 2 }];

describe('Đoán ý chính trong lời nói', () => {
  it.each([
    ['Vậy mình chốt ngân sách là 20 triệu nhé', 'de_nghi_chot'],
    ['Cả nhà thống nhất là ra mắt ngày 15 tháng 3', 'de_nghi_chot'],
    ['Anh Minh gửi lại báo giá cho khách trước thứ sáu', 'next_step'],
    ['Chị Lan sẽ kiểm tra lại số lượng tồn kho', 'next_step'],
    ['Kho kịp giao trước ngày nào', 'cau_hoi'],
    ['Có cần thuê thêm người cho kho không', 'cau_hoi'],
    ['Chi phí quảng cáo bao nhiêu một tháng', 'cau_hoi'],
    ['Bên vận chuyển đang thiếu xe tuyến miền trung', 'van_de'],
    ['Mình chưa chốt được ngân sách quảng cáo', null],
    ['Khi nào thì chốt được ngân sách quảng cáo', 'cau_hoi'],
    ['Dạ vâng ạ', null],
    // Bản chép kỹ có dấu câu và viết hoa.
    ['Vậy mình chốt ngân sách là 20 triệu nhé.', 'de_nghi_chot'],
    ['Có cần thuê thêm người cho kho không?', 'cau_hoi'],
    ['Kho giao hàng trước Tết được chứ?', 'cau_hoi'],
    ['Mình chưa chốt được ngân sách, quảng cáo thì để sau.', null],
    ['Hôm qua em đi ăn phở với mấy bạn bên kia', null],
    ['Màn hình bên em thấy rồi anh chia sẻ tiếp đi', null],
  ])('%s', (text, kind) => expect(kindOfSpeech(text, people, TODAY)).toBe(kind));
});

describe('Nghe thấy nhưng chưa ghi', () => {
  function heard(...said: [startMs: number, text: string][]) {
    const m = meeting();
    const recordingId = addRecording(m.ed, { source: 'mic', title: 'Ghi âm', startedAt: T0, fileKey: 'a.wav' });
    const ids = said.map(([startMs, text]) => addSegment(m.ed, { recordingId, startMs, endMs: startMs + 4000, text }));
    return { ...m, ids, texts: () => unrecorded(m.ed.doc, TODAY).map((entry) => entry.segment.text) };
  }

  it('điều đã gõ thì không nhắc lại, điều chưa gõ thì nhắc', () => {
    const m = heard([1000, 'Vậy mình chốt ngân sách là 20 triệu nhé'], [8000, 'Anh Minh gửi báo giá kho trước thứ sáu'], [15_000, 'Hôm nay trời nóng quá mọi người ạ']);
    expect(m.texts()).toEqual(['Vậy mình chốt ngân sách là 20 triệu nhé', 'Anh Minh gửi báo giá kho trước thứ sáu']);
    m.tick(12_000);
    addNote(m.ed, 'chốt ngân sách 20 triệu');
    expect(m.texts()).toEqual(['Anh Minh gửi báo giá kho trước thứ sáu']);
  });

  it('câu hỏi có sẵn trong agenda không che mất quyết định vừa nghe', () => {
    const m = heard([1000, 'Tổng ngân sách thì mình chốt là 300 triệu'], [9000, 'Thế tổng ngân sách là bao nhiêu nhỉ']);
    expect(m.texts()).toEqual(['Tổng ngân sách thì mình chốt là 300 triệu']);
    addAnswer(m.ed, m.item('Tổng'), '300 triệu', m.lan);
    addNote(m.ed, 'tổng ngân sách 300 triệu');
    expect(m.texts()).toEqual([]);
  });

  it('bỏ qua hoặc đã nhận thì không hiện lại', () => {
    const m = heard([1000, 'Bên vận chuyển đang thiếu xe tuyến miền trung'], [9000, 'Có cần thuê thêm người cho kho không']);
    dismissSegment(m.ed, m.ids[0]!);
    acceptSegment(m.ed, m.ids[1]!, 'Có cần thuê thêm người cho kho không', 'cau_hoi');
    expect(m.texts()).toEqual([]);
  });

  it('nhận một câu thì giữ loại đã hiện, chỉ tìm thêm mục liên quan', async () => {
    const m = heard([1000, 'Kho thì giao trước ngày 15 tháng 1 là chốt nhé']);
    const [entry] = unrecorded(m.ed.doc, TODAY);
    const noteId = acceptSegment(m.ed, entry!.segment.id, entry!.segment.text, entry!.kind)!;
    const { result, by } = await classify(inputFor(m.ed.doc, noteId, TODAY)!, null, TODAY);
    sortNote(m.ed, noteId, result, by, TODAY);
    expect(get(m.ed.doc, 'note', noteId)).toMatchObject({ kind: 'de_nghi_chot', status: 'sorted', itemId: m.item('Kho') });
    expect(m.view('Kho')).toMatchObject({ status: 'cho_chot', closeProposed: true });
    expect(list(m.ed.doc, 'confirmation')).toEqual([]);
  });
});
