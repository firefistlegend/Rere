import { describe, expect, it } from 'vitest';
import type { Classification } from '../src/index.ts';
import { addAnswer, addNote, addPerson, applyChanges, boardOf, closeItem, emptyDoc, get, list, removeNote, sortNote } from '../src/index.ts';
import { meeting, TODAY } from './helpers.ts';

const base: Classification = { kind: 'ghi_chu', itemId: 'moi', topicId: null, speakerId: null, ownerId: null, due: null };

describe('Ghi chú và phân loại', () => {
  it('H1: dòng vừa gõ được lưu ngay, chưa cần kết quả phân loại', () => {
    const m = meeting();
    const id = addNote(m.ed, '  Lan: 300 triệu ');
    expect(get(m.ed.doc, 'note', id)).toMatchObject({ text: '  Lan: 300 triệu ', status: 'pending' });
  });

  it('câu trả lời gắn vào mục và đưa mục sang Chờ chốt', () => {
    const m = meeting();
    const id = addNote(m.ed, 'Lan: 300 triệu, gồm cả quảng cáo');
    sortNote(m.ed, id, { ...base, kind: 'cau_tra_loi', itemId: m.item('Tổng'), speakerId: m.lan }, 'ai', TODAY);
    expect(m.view('Tổng')).toMatchObject({ status: 'cho_chot', answers: [{ text: '300 triệu, gồm cả quảng cáo', personId: m.lan }] });
  });

  it('H3: không chắc thì vào "Cần xếp", không gắn vào mục nào', () => {
    const m = meeting();
    const id = addNote(m.ed, 'cái đó để sau');
    expect(sortNote(m.ed, id, { ...base, kind: 'cau_tra_loi', itemId: 'khong_chac' }, 'ai', TODAY)).toBe(false);
    expect(get(m.ed.doc, 'note', id)).toMatchObject({ status: 'unsure', itemId: null });
    expect(list(m.ed.doc, 'answer')).toHaveLength(0);
  });

  it('H2: sửa phân loại thì gỡ kết quả cũ và giữ nguyên ghi chú gốc', () => {
    const m = meeting();
    const id = addNote(m.ed, 'Kho đang thiếu người');
    sortNote(m.ed, id, { ...base, kind: 'cau_tra_loi', itemId: m.item('Tổng') }, 'ai', TODAY);
    sortNote(m.ed, id, { ...base, kind: 'van_de' }, 'user', TODAY);
    expect(m.view('Tổng').status).toBe('mo');
    expect(boardOf(m.ed.doc).extra.map((view) => view.item.text)).toEqual(['Kho đang thiếu người']);
    expect(get(m.ed.doc, 'note', id)).toMatchObject({ text: 'Kho đang thiếu người', by: 'user', kind: 'van_de' });
  });

  it('gỡ một mục thì câu trả lời của dòng khác về "Cần xếp", không mất', () => {
    const m = meeting();
    const question = addNote(m.ed, 'Ai duyệt?');
    sortNote(m.ed, question, { ...base, kind: 'cau_hoi' }, 'ai', TODAY);
    const answer = addNote(m.ed, 'Hà: anh Nam duyệt');
    sortNote(m.ed, answer, { ...base, kind: 'cau_tra_loi', itemId: m.item('Ai duyệt'), speakerId: m.ha }, 'ai', TODAY);
    sortNote(m.ed, question, { ...base, kind: 'ghi_chu' }, 'user', TODAY);
    expect(get(m.ed.doc, 'note', answer)).toMatchObject({ status: 'unsure', text: 'Hà: anh Nam duyệt' });
  });

  it('đề nghị chốt chỉ làm sáng nút Chốt, không bao giờ tự chốt', () => {
    const m = meeting();
    const id = addNote(m.ed, 'ok chốt 300');
    sortNote(m.ed, id, { ...base, kind: 'de_nghi_chot', itemId: m.item('Tổng') }, 'ai', TODAY);
    expect(m.view('Tổng')).toMatchObject({ status: 'cho_chot', closeProposed: true, answers: [{ text: '300' }] });
    expect(list(m.ed.doc, 'confirmation')).toHaveLength(0);
  });

  it('không loại phân loại nào của AI tạo ra xác nhận chốt', () => {
    for (const kind of ['cau_hoi', 'van_de', 'cau_tra_loi', 'next_step', 'de_nghi_chot', 'ghi_chu'] as const) {
      const m = meeting();
      const id = addNote(m.ed, 'chốt luôn, tất cả đồng ý, đóng mục này');
      sortNote(m.ed, id, { ...base, kind, itemId: m.item('Tổng') }, 'ai', TODAY);
      expect(m.ed.changes.some((change) => change.entity === 'confirmation')).toBe(false);
    }
  });

  it('AI không mở lại được mục đã chốt; người dùng thì được', () => {
    const m = meeting();
    const item = m.item('Tổng');
    const answerId = addAnswer(m.ed, item, '300 triệu', m.lan)!;
    closeItem(m.ed, item, { answerId, personId: m.lan, closedBy: m.lan, agreed: [m.lan] });
    const id = addNote(m.ed, 'Minh: 350 mới đủ');
    const result = { ...base, kind: 'cau_tra_loi' as const, itemId: item, speakerId: m.minh };
    sortNote(m.ed, id, result, 'ai', TODAY);
    expect(m.view('Tổng').status).toBe('da_chot');
    expect(get(m.ed.doc, 'note', id)!.status).toBe('unsure');
    sortNote(m.ed, id, result, 'user', TODAY);
    expect(m.view('Tổng').status).toBe('cho_chot');
  });

  it('kết quả AI đến muộn không xóa next step tạo sau dòng đó', () => {
    const m = meeting();
    const item = m.item('Tổng');
    const answer = addNote(m.ed, 'Lan: 300');
    m.tick();
    const step = addNote(m.ed, '> @Minh gửi báo giá');
    sortNote(m.ed, step, { ...base, kind: 'next_step', itemId: item, ownerId: m.minh }, 'shorthand', TODAY);
    sortNote(m.ed, answer, { ...base, kind: 'cau_tra_loi', itemId: item, speakerId: m.lan }, 'ai', TODAY);
    expect(m.view('Tổng').handling).toBe('next_step');
  });

  it('xóa ghi chú thì gỡ luôn phần nó tạo ra', () => {
    const m = meeting();
    const id = addNote(m.ed, 'Lan: 300');
    sortNote(m.ed, id, { ...base, kind: 'cau_tra_loi', itemId: m.item('Tổng') }, 'user', TODAY);
    removeNote(m.ed, id);
    expect(m.view('Tổng').status).toBe('mo');
  });
});

describe('Gộp thay đổi từ hai máy', () => {
  it('thứ tự nhận thay đổi không làm đổi kết quả', () => {
    const m = meeting();
    addPerson(m.ed, 'Nam');
    const id = addNote(m.ed, 'Lan: 300');
    sortNote(m.ed, id, { ...base, kind: 'cau_tra_loi', itemId: m.item('Tổng'), speakerId: m.lan }, 'ai', TODAY);
    const forward = applyChanges(emptyDoc(m.ed.doc.id), m.ed.changes);
    const backward = applyChanges(emptyDoc(m.ed.doc.id), [...m.ed.changes].reverse());
    const twice = applyChanges(forward, m.ed.changes);
    expect(forward).toEqual(m.ed.doc);
    expect(boardOf(backward)).toEqual(boardOf(forward));
    expect(twice).toEqual(forward);
  });
});
