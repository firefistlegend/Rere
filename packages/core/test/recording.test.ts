import { describe, expect, it } from 'vitest';
import {
  acceptSegment, addNote, addRecording, addSegment, buildRecap, clipOfNote, clipOfSegment, dismissSegment, get, goToTopic, list, refineSegments, saidIn, segmentsOf,
  setMeeting, sortNote, splitAt, termsOf, tidySpeech, tidyWritten,
} from '../src/index.ts';
import { meeting, T0, TODAY } from './helpers.ts';

describe('Đưa chữ máy nghe được về dạng dễ đọc', () => {
  const people = [{ name: 'Lan' }, { name: 'Minh' }, { name: 'Nguyễn Hà' }, { name: 'An' }];
  it.each([
    ['CHỐT NGÂN SÁCH LÀ HAI MƯƠI TRIỆU NHÉ', 'Chốt ngân sách là 20 triệu nhé'],
    ['TỔNG CỘNG BA TRĂM HAI MƯƠI LĂM TRIỆU NĂM TRĂM NGHÌN', 'Tổng cộng 325 triệu 500 nghìn'],
    ['KHO GIAO NGÀY MƯỜI LĂM THÁNG BA', 'Kho giao ngày 15 tháng 3'],
    ['HỌP LÚC HAI GIỜ BA MƯƠI', 'Họp lúc 2 giờ 30'],
    ['VƯỢT MƯỜI HAI PHẦN TRĂM', 'Vượt 12%'],
    ['MỘT TRĂM LINH NĂM NGƯỜI', '105 người'],
    ['HAI MỐT NGƯỜI', '21 người'],
    // "năm" và "ba" đứng một mình thường không phải số.
    ['NĂM NAY BA MẸ EM VỀ QUÊ', 'Năm nay ba mẹ em về quê'],
    ['LÀM Ở ĐÂY HAI MƯƠI NĂM RỒI', 'Làm ở đây 20 năm rồi'],
    ['GẶP NHAU THỨ NĂM TUẦN SAU', 'Gặp nhau thứ năm tuần sau'],
    ['ANH MINH GỬI BÁO GIÁ CHO CHỊ LAN', 'Anh Minh gửi báo giá cho chị Lan'],
    ['NGUYỄN HÀ NÓI LÀ ĂN AN TOÀN Ở HÀ NỘI', 'Nguyễn Hà nói là ăn an toàn ở hà nội'],
    ['', ''],
  ])('%s', (raw, tidy) => expect(tidySpeech(raw, people)).toBe(tidy));
});

describe('Đưa số trong bản chép kỹ về một kiểu', () => {
  it.each([
    ['Vậy mình chốt ngân sách là hai mươi triệu nhé.', 'Vậy mình chốt ngân sách là 20 triệu nhé.'],
    ['Anh Minh gửi follow-up trước thứ 6, chậm nhất ngày mười lăm tháng ba.', 'Anh Minh gửi follow-up trước thứ 6, chậm nhất ngày 15 tháng 3.'],
    // Dấu câu ngăn hai số riêng.
    ['Có hai mươi, ba mươi người gì đó', 'Có 20, 30 người gì đó'],
    ['Năm nay team Marketing làm ở Đà Nẵng?', 'Năm nay team Marketing làm ở Đà Nẵng?'],
    ['', ''],
  ])('%s', (raw, tidy) => expect(tidyWritten(raw)).toBe(tidy));
});

describe('Bản ghi âm trong cuộc họp', () => {
  function recorded() {
    const m = meeting();
    const id = addRecording(m.ed, { source: 'mic', title: 'Ghi âm', startedAt: T0, fileKey: 'a.wav' });
    return { ...m, id };
  }

  it('câu nghe được nhớ topic đang bàn, và xếp theo giờ nói', () => {
    const m = recorded();
    const second = list(m.ed.doc, 'topic')[1]!.id;
    addSegment(m.ed, { recordingId: m.id, startMs: 9000, endMs: 11_000, text: 'Câu sau' });
    addSegment(m.ed, { recordingId: m.id, startMs: 1000, endMs: 3000, text: 'Câu trước' });
    goToTopic(m.ed, second, T0 + 20_000);
    const third = addSegment(m.ed, { recordingId: m.id, startMs: 21_000, endMs: 23_000, text: 'Câu ở topic hai' });
    expect(segmentsOf(m.ed.doc).map((segment) => segment.text)).toEqual(['Câu trước', 'Câu sau', 'Câu ở topic hai']);
    expect(get(m.ed.doc, 'segment', third)!.topicId).toBe(second);
  });

  it('dòng gõ tay nghe lại được đoạn ngay trước lúc gõ', () => {
    const m = recorded();
    m.tick(60_000);
    const noteId = addNote(m.ed, 'ngân sách 20 triệu');
    const note = get(m.ed.doc, 'note', noteId)!;
    expect(clipOfNote(m.ed.doc, note)).toMatchObject({ recordingId: m.id, startMs: expect.closeTo(35_000, -2), endMs: expect.closeTo(65_000, -2) });
    m.ed.set('recording', m.id, { durationMs: 10_000 });
    expect(clipOfNote(m.ed.doc, note), 'gõ sau khi đã dừng ghi').toBeNull();
    m.ed.set('recording', m.id, { durationMs: 90_000, fileKey: null });
    expect(clipOfNote(m.ed.doc, note), 'âm thanh đã xóa').toBeNull();
  });

  it('nhận một câu thì thành ghi chú dẫn về đúng đoạn âm thanh, không tự chốt mục nào', () => {
    const m = recorded();
    const segment = addSegment(m.ed, { recordingId: m.id, startMs: 5000, endMs: 8000, text: 'Chốt ngân sách 20 triệu' });
    const noteId = acceptSegment(m.ed, segment, ' Chốt ngân sách  20 triệu ', 'de_nghi_chot')!;
    const note = get(m.ed.doc, 'note', noteId)!;
    expect(note).toMatchObject({ text: 'Chốt ngân sách 20 triệu', status: 'pending', segmentId: segment });
    expect(clipOfNote(m.ed.doc, note)).toEqual(clipOfSegment(m.ed.doc, get(m.ed.doc, 'segment', segment)!));
    sortNote(m.ed, noteId, { kind: 'de_nghi_chot', itemId: m.item('Tổng'), topicId: null, speakerId: null, ownerId: null, due: null }, 'rule', TODAY);
    expect(m.view('Tổng')).toMatchObject({ status: 'cho_chot', closeProposed: true, confirmation: null });
  });

  it('câu nhận mà chưa gắn vào mục nào thì recap ghi rõ là nghe được', () => {
    const m = recorded();
    const kept = addSegment(m.ed, { recordingId: m.id, startMs: 0, endMs: 900, text: 'Chốt thuê thêm hai xe' });
    const dropped = addSegment(m.ed, { recordingId: m.id, startMs: 1000, endMs: 1900, text: 'Trời hôm nay nóng quá' });
    const noteId = acceptSegment(m.ed, kept, 'Chốt thuê thêm hai xe', 'de_nghi_chot')!;
    dismissSegment(m.ed, dropped);
    m.ed.set('note', noteId, { status: 'unsure' });
    const recap = buildRecap(m.ed.doc, TODAY);
    expect(recap.sections.find((section) => section.key === 'nghe_duoc')?.lines.map((line) => line.text)).toEqual(['Nghe là đã quyết: Chốt thuê thêm hai xe']);
    expect(recap.sections.some((section) => section.key === 'ghi_chu' || section.key === 'da_chot')).toBe(false);
    expect(JSON.stringify(recap)).not.toContain('nóng quá');
  });

  it('cuộc họp dựng từ file ghi âm lấy giờ của file', () => {
    const m = meeting();
    const id = addRecording(m.ed, { source: 'file', title: 'hop.m4a', startedAt: T0 - 86_400_000, fileKey: 'b.wav' });
    m.ed.set('recording', id, { durationMs: 45 * 60_000 });
    setMeeting(m.ed, { scheduledFor: '2027-01-04T14:05' });
    expect(buildRecap(m.ed.doc, TODAY).facts[0]).toBe('Ngày 04/01/2027, bắt đầu 14:05, họp 45 phút');
  });

  it('từ riêng của cuộc họp gồm tên người, agenda và chữ báo quyết định, không gồm từ đệm', () => {
    const terms = termsOf(meeting().ed.doc);
    expect(terms).toEqual(expect.arrayContaining(['chốt', 'minh', 'kho', 'ngân', 'sách']));
    expect(terms).not.toContain('là');
  });

  it('bản chép nhanh đã có dấu câu và chữ hoa thì giữ nguyên cách viết', () => {
    const m = recorded();
    const add = (text: string, written?: boolean) => addSegment(m.ed, { recordingId: m.id, startMs: 0, endMs: 1000, text, written });
    const said = (id: string) => saidIn(m.ed.doc, get(m.ed.doc, 'segment', id)!);
    expect(said(add('Ở Đà Nẵng thuê kho của Jakarta?', true))).toBe('Ở Đà Nẵng thuê kho của Jakarta?');
    expect(said(add('Ở ĐÀ NẴNG'))).toBe('Ở đà nẵng');
  });

  it('chỉ tách câu khi mốc nằm hẳn bên trong', () => {
    const said = { startMs: 1000, endMs: 5000, text: 'một hai ba bốn' };
    expect(splitAt(said, 3000)).toEqual([{ startMs: 1000, endMs: 3000, text: 'một hai' }, { startMs: 3000, endMs: 5000, text: 'ba bốn' }]);
    for (const at of [0, 1000, 1400, 4700, 9000]) expect(splitAt(said, at)).toEqual([said]);
  });

  describe('Thay bằng bản chép kỹ', () => {
    function quick() {
      const m = recorded();
      const ids = ([[1000, 4000, 'Mình chốt ngân sách 20 triệu'], [4500, 6000, 'gửi pho lâu ắp cho khách'], [7000, 9000, 'Trời nóng quá'], [20_000, 23_000, 'Câu của đoạn sau']] as const)
        .map(([startMs, endMs, text]) => addSegment(m.ed, { recordingId: m.id, startMs, endMs, text }));
      return { ...m, ids };
    }

    it('chữ mới thay đúng câu cùng giờ, giữ topic và việc đã bỏ qua; đoạn khác không bị đụng tới', () => {
      const m = quick();
      dismissSegment(m.ed, m.ids[2]!);
      refineSegments(m.ed, m.id, 0, 10_000, [
        { startMs: 1000, endMs: 4100, text: 'Mình chốt ngân sách 20 triệu.' },
        { startMs: 4400, endMs: 6100, text: 'Gửi follow-up cho khách.' },
        { startMs: 7000, endMs: 9000, text: 'Trời nóng quá.' },
      ]);
      const rows = segmentsOf(m.ed.doc);
      expect(rows.map((row) => saidIn(m.ed.doc, row))).toEqual(['Mình chốt ngân sách 20 triệu.', 'Gửi follow-up cho khách.', 'Trời nóng quá.', 'Câu của đoạn sau']);
      expect(rows.map((row) => row.id)).toEqual(m.ids);
      expect(rows.map((row) => row.review)).toEqual([null, null, 'bo', null]);
      expect(new Set(rows.map((row) => row.topicId)).size).toBe(1);
    });

    it('hai câu cũ được gộp làm một thì ghi chú đã nhận vẫn giữ chữ và vẫn nghe lại được', () => {
      const m = quick();
      const noteId = acceptSegment(m.ed, m.ids[1]!, 'Gửi follow-up cho khách', 'next_step')!;
      refineSegments(m.ed, m.id, 0, 10_000, [{ startMs: 1000, endMs: 6100, text: 'Mình chốt ngân sách 20 triệu, gửi follow-up cho khách.' }]);
      const [first, ...rest] = segmentsOf(m.ed.doc);
      expect(rest.map((row) => row.text)).toEqual(['Câu của đoạn sau']);
      expect(first).toMatchObject({ id: m.ids[0], review: 'nhan' });
      const note = get(m.ed.doc, 'note', noteId)!;
      expect(note).toMatchObject({ text: 'Gửi follow-up cho khách', segmentId: m.ids[0] });
      expect(clipOfNote(m.ed.doc, note)).not.toBeNull();
    });

    it('một câu cũ được tách thành nhiều câu thì câu thêm vào cùng topic', () => {
      const m = quick();
      refineSegments(m.ed, m.id, 0, 4200, [{ startMs: 1000, endMs: 2000, text: 'Được.' }, { startMs: 2000, endMs: 4000, text: 'Mình chốt ngân sách 20 triệu.' }]);
      const rows = segmentsOf(m.ed.doc);
      expect(rows).toHaveLength(5);
      expect(rows[0]!.topicId).toBe(rows[1]!.topicId);
    });

    it('câu vắt qua mép quãng đang thay thì phần nằm ngoài vẫn còn chữ, kể cả khi đã nhận vào ghi chú', () => {
      const m = recorded();
      const id = addSegment(m.ed, { recordingId: m.id, startMs: 1000, endMs: 9000, text: 'Anh Minh gửi báo giá kho cho khách.', written: true });
      const noteId = acceptSegment(m.ed, id, 'Minh gửi báo giá', 'next_step')!;
      refineSegments(m.ed, m.id, 0, 4000, [{ startMs: 1000, endMs: 4000, text: 'Anh Minh gửi' }]);
      expect(segmentsOf(m.ed.doc).map((row) => saidIn(m.ed.doc, row))).toEqual(['Anh Minh gửi', 'báo giá kho cho khách.']);
      const alive = segmentsOf(m.ed.doc);
      expect(alive.map((row) => row.review)).toEqual(['nhan', 'nhan']);
      expect(alive.map((row) => row.id)).toContain(get(m.ed.doc, 'note', noteId)!.segmentId);
      refineSegments(m.ed, m.id, 4000, 12_000, [{ startMs: 4000, endMs: 9000, text: 'báo giá kho cho khách trước thứ 6.' }]);
      expect(segmentsOf(m.ed.doc).map((row) => row.text)).toEqual(['Anh Minh gửi', 'báo giá kho cho khách trước thứ 6.']);
    });

    it('model không nghe ra gì thì giữ nguyên bản chép nhanh', () => {
      const m = quick();
      const before = segmentsOf(m.ed.doc);
      refineSegments(m.ed, m.id, 0, 10_000, []);
      expect(segmentsOf(m.ed.doc)).toEqual(before);
    });
  });
});
