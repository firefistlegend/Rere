import { describe, expect, it } from 'vitest';
import {
  addAnswer, addAttachment, addItem, addNextStep, addNote, boardOf, buildRecap, carryRows, Clock, closeItem, copyPlan, endMeeting, list,
  markAllUnresolved, meetingOf, missingToStart, newMeeting, nextMeeting, recapHtml, recapText, remarksOf, setMeeting, sortNote,
  startMeeting,
} from '../src/index.ts';
import { meeting, T0, TODAY } from './helpers.ts';

/** Buổi họp minh họa, đúng diễn biến như bản nháp mẫu trong spec. */
function finished() {
  const m = meeting();
  const ads = m.item('quảng cáo');
  const answerId = addAnswer(m.ed, ads, 'có, gồm cả quảng cáo', m.lan)!;
  closeItem(m.ed, ads, { answerId, personId: m.lan, closedBy: m.lan, agreed: [m.lan, m.minh, m.ha] });
  addAnswer(m.ed, m.item('Tổng'), '300 triệu', m.lan);
  addNextStep(m.ed, { itemId: m.item('Tổng'), text: 'gửi báo giá kho', ownerId: m.minh, due: '2027-01-08' });
  addItem(m.ed, { topicId: null, text: 'Ai duyệt khoản vượt mức?', kind: 'question', source: 'note' });
  addItem(m.ed, { topicId: null, text: 'Kho đang thiếu người', kind: 'issue', source: 'note' });
  markAllUnresolved(m.ed);
  endMeeting(m.ed, m.tick(36 * 60_000));
  return m;
}

describe('Recap nháp', () => {
  it('S1: có đủ các phần như ví dụ trong spec', () => {
    expect(recapText(buildRecap(finished().ed.doc, TODAY))).toBe(`Recap: Họp ra mắt Q1
Ngày 05/01/2027, bắt đầu 09:00, họp 36 phút
Người dự: Lan, Minh, Hà

Outcome: chốt ngân sách và ngày ra mắt Q1
Chưa đạt, còn 3 mục mở và 1 topic chưa bàn.

Đã chốt
- Có gồm quảng cáo không? có, gồm cả quảng cáo. Trả lời: Lan. Đồng ý: Lan, Minh, Hà.

Còn mở, đã có next step
- Tổng ngân sách là bao nhiêu? Lan: 300 triệu, chưa chốt. Minh: gửi báo giá kho (hạn thứ Sáu 08/01).

Chưa giải quyết
- Ai duyệt khoản vượt mức?
- Kho đang thiếu người.

Topic chưa bàn
- Lịch ra mắt. Kho kịp giao trước ngày nào?`);
  });

  it('S2: mỗi mục của cuộc họp nằm ở đúng một dòng', () => {
    for (const doc of [finished().ed.doc, meeting().ed.doc]) {
      const ids = buildRecap(doc, TODAY).sections.flatMap((section) => section.lines.flatMap((line) => line.itemIds));
      expect(ids.sort()).toEqual(boardOf(doc).all.map((view) => view.item.id).sort());
    }
  });

  it('S1: dựng trong 2 giây với cuộc họp rất dài', () => {
    const m = meeting();
    for (let i = 0; i < 300; i += 1) {
      const id = addItem(m.ed, { topicId: null, text: `Câu hỏi ${i}?`, kind: 'question', source: 'note' });
      addAnswer(m.ed, id, `Trả lời ${i}`, m.lan);
    }
    const start = performance.now();
    buildRecap(m.ed.doc, TODAY);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('ghi chú chưa xếp và ghi chú thường vẫn có trong recap', () => {
    const m = meeting();
    addNote(m.ed, 'cái đó để sau');
    expect(recapText(buildRecap(m.ed.doc, TODAY))).toContain('Ghi chú khác\n- cái đó để sau');
  });

  it('vấn đề gắn vào mục đã có vẫn hiện ở mục đó và trong recap, câu hỏi lặp lại thì không', () => {
    const { ed, item } = meeting();
    const target = item('Kho kịp giao');
    const sort = (text: string, kind: 'van_de' | 'cau_hoi') => {
      const id = addNote(ed, text);
      sortNote(ed, id, { kind, itemId: target, topicId: null, speakerId: null, ownerId: null, due: null }, 'ai', TODAY);
      return id;
    };
    const remark = sort('sau tết mới có hàng đi được', 'van_de');
    sort('kho kịp giao trước ngày nào', 'cau_hoi');
    expect(remarksOf(ed.doc, target).map((note) => note.id)).toEqual([remark]);
    const text = recapText(buildRecap(ed.doc, TODAY));
    expect(text).toContain('- sau tết mới có hàng đi được');
    expect(text).not.toContain('- kho kịp giao trước ngày nào');
  });

  it('next step thiếu hạn thì ghi rõ "chưa có hạn"', () => {
    const m = meeting();
    addNextStep(m.ed, { itemId: null, text: 'đặt phòng họp', ownerId: m.ha, due: null });
    expect(recapText(buildRecap(m.ed.doc, TODAY))).toContain('- Hà: đặt phòng họp (chưa có hạn).');
  });

  it('S5: sửa câu chữ giữ được cho lần sau; bản HTML không chèn được mã', () => {
    const m = finished();
    m.ed.set('recapEdit', m.item('Kho đang'), { text: 'Kho thiếu <b>2</b> người' });
    const recap = buildRecap(m.ed.doc, TODAY);
    expect(recapText(recap)).toContain('- Kho thiếu <b>2</b> người');
    expect(recapHtml(recap)).toContain('Kho thiếu &lt;b&gt;2&lt;/b&gt; người');
  });
});

describe('Trước buổi họp', () => {
  it('T1: chỉ cần tên và một outcome; thiếu thì chỉ đúng ô còn thiếu', () => {
    const ed = newMeeting(new Clock('pc'), { title: 'Họp nhanh' });
    expect(missingToStart(ed.doc)).toEqual(['outcome']);
    expect(() => startMeeting(ed, T0)).toThrow('outcome');
    setMeeting(ed, { outcome: 'chọn nhà cung cấp' });
    expect(missingToStart(ed.doc)).toEqual([]);
    startMeeting(ed, T0);
    expect(meetingOf(ed.doc).startedAt).toBe(T0);
  });

  it('topic có output mà không có mục con thì output là mục cần chốt', () => {
    const ed = newMeeting(new Clock('pc'), { title: 'A', outcome: 'B' });
    ed.create('topic', { title: 'Chọn NCC', output: 'tên nhà cung cấp', minutes: null, order: 1, startedAt: null, spentMs: 0 });
    startMeeting(ed, T0);
    expect(boardOf(ed.doc).all.map((view) => [view.item.text, view.item.kind])).toEqual([['tên nhà cung cấp', 'output']]);
  });

  it('T5, S6: buổi sau mang mọi mục chưa chốt, next step chưa xong và topic chưa bàn; bỏ được từng dòng', () => {
    const m = finished();
    addNextStep(m.ed, { itemId: m.item('quảng cáo'), text: 'đặt chỗ quảng cáo', ownerId: m.ha, due: null });
    const rows = carryRows(m.ed.doc, TODAY);
    expect(rows.map((row) => [row.kind, row.text])).toEqual([
      ['item', 'Tổng ngân sách là bao nhiêu?'],
      ['item', 'Ai duyệt khoản vượt mức?'],
      ['item', 'Kho đang thiếu người'],
      ['nextStep', 'Hà: đặt chỗ quảng cáo'],
      ['topic', 'Lịch ra mắt'],
    ]);
    expect(rows[0]!.note).toBe('Lan trả lời: 300 triệu. Minh: gửi báo giá kho, hạn thứ Sáu 08/01');

    const keep = new Set(rows.filter((row) => row.text !== 'Kho đang thiếu người').map((row) => row.id));
    const next = nextMeeting(m.ed.doc, new Clock('pc'), keep, TODAY);
    const board = boardOf(next.doc);
    expect(meetingOf(next.doc)).toMatchObject({ previousId: m.ed.doc.id, outcome: '', startedAt: null });
    expect(board.topics.map(({ topic, items }) => [topic.title, topic.output, items.map((view) => view.item.text)])).toEqual([
      ['Việc từ buổi trước', '', ['Tổng ngân sách là bao nhiêu?', 'Ai duyệt khoản vượt mức?', 'Hà: đặt chỗ quảng cáo']],
      ['Lịch ra mắt', 'ngày ra mắt', ['Kho kịp giao trước ngày nào?']],
    ]);
    expect(board.all.every((view) => view.status === 'mo' && view.handling === null)).toBe(true);
  });

  it('T5: mục mang sang mà vẫn chưa bàn tới thì tiếp tục được mang sang buổi sau nữa', () => {
    const m = finished();
    const all = (doc: typeof m.ed.doc) => new Set(carryRows(doc, TODAY).map((row) => row.id));
    const second = nextMeeting(m.ed.doc, new Clock('pc'), all(m.ed.doc), TODAY);
    const third = nextMeeting(second.doc, new Clock('pc'), all(second.doc), TODAY);
    expect(boardOf(third.doc).all.map((view) => view.item.text)).toEqual(boardOf(second.doc).all.map((view) => view.item.text));
    expect(boardOf(third.doc).all[0]!.item.carriedNote).toContain('300 triệu');
  });

  it('T6: lưu thành mẫu rồi tạo lại, chỉ mang phần soạn trước', () => {
    const m = finished();
    addAttachment(m.ed, { topicId: null, kind: 'link', title: 'Bảng giá', url: 'https://a.vn', fileKey: null, size: null });
    const template = copyPlan(m.ed.doc, new Clock('pc'), 'template');
    const fresh = copyPlan(template.doc, new Clock('pc'), 'meeting');
    expect(meetingOf(fresh.doc)).toMatchObject({ kind: 'meeting', title: 'Họp ra mắt Q1', outcome: 'chốt ngân sách và ngày ra mắt Q1', startedAt: null });
    expect(boardOf(fresh.doc).all.map((view) => view.item.text)).toEqual([
      'Tổng ngân sách là bao nhiêu?', 'Có gồm quảng cáo không?', 'Kho kịp giao trước ngày nào?',
    ]);
    expect(list(fresh.doc, 'answer')).toHaveLength(0);
    expect(list(fresh.doc, 'attachment')).toHaveLength(1);
  });
});
