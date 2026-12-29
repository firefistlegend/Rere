import { describe, expect, it } from 'vitest';
import {
  addAnswer, addNextStep, boardOf, canEnd, closeItem, endMeeting, get, goToTopic, itemsToRemind, list, markAllUnresolved,
  markUnresolved, meetingOf, rejectAnswer, reminderRule, reopenItem, tenMinuteDue, timingOf, viewItem,
} from '../src/index.ts';
import { meeting, T0 } from './helpers.ts';

const BUDGET = 'Tổng ngân sách';

describe('Bảng trạng thái', () => {
  it('Mở khi chưa có câu trả lời', () => {
    expect(meeting().view(BUDGET).status).toBe('mo');
  });

  it('có câu trả lời thì sang Chờ chốt', () => {
    const m = meeting();
    addAnswer(m.ed, m.item(BUDGET), '300 triệu', m.lan);
    expect(m.view(BUDGET).status).toBe('cho_chot');
  });

  it('câu trả lời bị bác thì quay về Mở', () => {
    const m = meeting();
    const answer = addAnswer(m.ed, m.item(BUDGET), '300 triệu', m.lan)!;
    rejectAnswer(m.ed, answer);
    expect(m.view(BUDGET).status).toBe('mo');
    expect(m.view(BUDGET).rejected.map((entry) => entry.text)).toEqual(['300 triệu']);
  });

  it('H4: chủ trì bấm chốt thì sang Đã chốt, lưu ai chốt, ai đồng ý và lúc nào', () => {
    const m = meeting();
    const id = m.item(BUDGET);
    const answerId = addAnswer(m.ed, id, '300 triệu', m.lan)!;
    m.tick();
    closeItem(m.ed, id, { answerId, personId: m.lan, closedBy: m.lan, agreed: [m.lan, m.minh, m.minh] });
    const view = m.view(BUDGET);
    expect(view.status).toBe('da_chot');
    expect(view.confirmation).toMatchObject({ closedBy: m.lan, agreed: [m.lan, m.minh], answerText: '300 triệu' });
    expect(Number(view.confirmation!.at.slice(0, 13))).toBe(T0 + 1000);
  });

  it('thiếu câu trả lời, người trả lời, người chốt hoặc người đồng ý thì không chốt được', () => {
    const m = meeting();
    const id = m.item(BUDGET);
    const answerId = addAnswer(m.ed, id, '300 triệu', null)!;
    const full = { answerId, personId: m.lan, closedBy: m.lan, agreed: [m.lan] };
    expect(() => closeItem(m.ed, id, { ...full, answerId: 'khac' })).toThrow('câu trả lời');
    expect(() => closeItem(m.ed, id, { ...full, personId: '' })).toThrow('người trả lời');
    expect(() => closeItem(m.ed, id, { ...full, closedBy: '' })).toThrow('người chốt');
    expect(() => closeItem(m.ed, id, { ...full, agreed: [] })).toThrow('đồng ý');
    expect(m.view(BUDGET).status).toBe('cho_chot');
    closeItem(m.ed, id, full);
    expect(m.view(BUDGET).status).toBe('da_chot');
  });

  it('sửa câu trả lời của mục đã chốt thì về Chờ chốt', () => {
    const m = closed();
    m.ed.set('answer', m.answerId, { text: '320 triệu' });
    expect(m.view(BUDGET).status).toBe('cho_chot');
    expect(get(m.ed.doc, 'confirmation', list(m.ed.doc, 'confirmation')[0]!.id)!.answerText).toBe('300 triệu');
  });

  it('có ý kiến mới sau khi chốt thì về Chờ chốt', () => {
    const m = closed();
    addAnswer(m.ed, m.item(BUDGET), '350 triệu', m.minh);
    expect(m.view(BUDGET).status).toBe('cho_chot');
  });

  it('mở lại mục đã chốt: bỏ câu trả lời thì về Mở, giữ câu trả lời thì về Chờ chốt', () => {
    const drop = closed();
    reopenItem(drop.ed, drop.item(BUDGET), false);
    expect(drop.view(BUDGET).status).toBe('mo');
    const keep = closed();
    reopenItem(keep.ed, keep.item(BUDGET), true);
    expect(keep.view(BUDGET).status).toBe('cho_chot');
  });

  it('next step cần đủ việc và người phụ trách; thiếu hạn vẫn được', () => {
    const m = meeting();
    const id = m.item(BUDGET);
    expect(() => addNextStep(m.ed, { itemId: id, text: ' ', ownerId: m.minh, due: null })).toThrow('việc');
    expect(() => addNextStep(m.ed, { itemId: id, text: 'gửi báo giá', ownerId: '', due: null })).toThrow('phụ trách');
    addNextStep(m.ed, { itemId: id, text: 'gửi báo giá', ownerId: m.minh, due: null });
    expect(m.view(BUDGET)).toMatchObject({ status: 'mo', handling: 'next_step' });
  });

  it('next step hoặc chưa giải quyết hết hiệu lực khi có câu trả lời mới', () => {
    const m = meeting();
    const id = m.item(BUDGET);
    addNextStep(m.ed, { itemId: id, text: 'gửi báo giá', ownerId: m.minh, due: null });
    addAnswer(m.ed, id, '300 triệu', m.lan);
    expect(m.view(BUDGET)).toMatchObject({ status: 'cho_chot', handling: null });
    markUnresolved(m.ed, id);
    expect(m.view(BUDGET)).toMatchObject({ status: 'cho_chot', handling: 'chua_giai_quyet' });
    addAnswer(m.ed, id, '310 triệu', m.lan);
    expect(m.view(BUDGET)).toMatchObject({ status: 'cho_chot', handling: null });
  });

  it('next step đã xong mà mục chưa chốt thì mục lại cần xử lý', () => {
    const m = meeting();
    const step = addNextStep(m.ed, { itemId: m.item(BUDGET), text: 'gửi báo giá', ownerId: m.minh, due: null });
    m.ed.set('nextStep', step, { done: true });
    expect(m.view(BUDGET).handling).toBeNull();
  });
});

describe('Bảng nhắc nhở', () => {
  const rows = [
    ['Mở', { status: 'mo', handling: null }, 'nhac', 'nhac', 'phai_chon'],
    ['Chờ chốt', { status: 'cho_chot', handling: null }, 'nhac', 'nhac', 'phai_chon'],
    ['Chưa giải quyết', { status: 'mo', handling: 'chua_giai_quyet' }, 'khong_nhac', 'nhac', 'hien_danh_sach'],
    ['Có next step', { status: 'mo', handling: 'next_step' }, 'khong_nhac', 'khong_nhac', 'hien_danh_sach'],
    ['Đã chốt', { status: 'da_chot', handling: null }, 'khong_nhac', 'khong_nhac', 'khong_hien'],
  ] as const;

  it.each(rows)('%s', (_, view, onLeave, onTen, onEnd) => {
    expect(reminderRule(view, 'chuyen_topic')).toBe(onLeave);
    expect(reminderRule(view, 'con_10_phut')).toBe(onTen);
    expect(reminderRule(view, 'ket_thuc')).toBe(onEnd);
  });

  it('H6: khi chuyển topic chỉ nhắc mục của topic vừa rời', () => {
    const m = meeting();
    const [budget, launch] = boardOf(m.ed.doc).topics;
    goToTopic(m.ed, launch!.topic.id, m.tick());
    const board = boardOf(m.ed.doc);
    expect(itemsToRemind(board, 'chuyen_topic', budget!.topic.id).map((view) => view.item.text)).toEqual([
      'Tổng ngân sách là bao nhiêu?',
      'Có gồm quảng cáo không?',
    ]);
  });

  it('mục có next step hoặc chưa giải quyết vẫn tính là còn mở', () => {
    const m = meeting();
    addNextStep(m.ed, { itemId: m.item(BUDGET), text: 'gửi báo giá', ownerId: m.minh, due: null });
    markUnresolved(m.ed, m.item('quảng cáo'));
    expect(boardOf(m.ed.doc).open).toHaveLength(2);
    expect(boardOf(m.ed.doc).unhandled).toHaveLength(0);
  });

  it('còn mục chưa xử lý thì chưa kết thúc được; đánh dấu tất cả thì kết thúc được', () => {
    const m = meeting();
    expect(canEnd(boardOf(m.ed.doc))).toBe(false);
    expect(() => endMeeting(m.ed, m.tick())).toThrow('chưa chọn cách xử lý');
    expect(markAllUnresolved(m.ed)).toBe(2);
    endMeeting(m.ed, m.tick());
    expect(meetingOf(m.ed.doc).endedAt).toBeGreaterThan(T0);
  });
});

describe('Thời gian', () => {
  it('H6: tính thời gian còn lại và biết khi topic quá giờ', () => {
    const m = meeting();
    const at = (minutes: number) => timingOf(m.ed.doc, T0 + minutes * 60_000);
    expect(at(1)).toMatchObject({ plannedMs: 25 * 60_000, leftMs: 24 * 60_000, topicOver: false });
    expect(at(16).topicOver).toBe(true);
  });

  it('nhắc một lần khi còn 10 phút', () => {
    const m = meeting();
    expect(tenMinuteDue(m.ed.doc, T0 + 14 * 60_000)).toBe(false);
    expect(tenMinuteDue(m.ed.doc, T0 + 15 * 60_000)).toBe(true);
    m.ed.set('meeting', m.ed.doc.id, { tenMinuteReminderAt: T0 });
    expect(tenMinuteDue(m.ed.doc, T0 + 16 * 60_000)).toBe(false);
  });

  it('quay lại một topic thì cộng dồn thời gian đã dùng', () => {
    const m = meeting();
    const [budget, launch] = boardOf(m.ed.doc).topics.map((entry) => entry.topic.id);
    goToTopic(m.ed, launch!, T0 + 60_000);
    goToTopic(m.ed, budget!, T0 + 90_000);
    expect(timingOf(m.ed.doc, T0 + 100_000).topicSpentMs).toBe(70_000);
  });
});

function closed() {
  const m = meeting();
  const id = m.item(BUDGET);
  const answerId = addAnswer(m.ed, id, '300 triệu', m.lan)!;
  closeItem(m.ed, id, { answerId, personId: m.lan, closedBy: m.lan, agreed: [m.lan] });
  expect(viewItem(m.ed.doc, get(m.ed.doc, 'item', id)!).status).toBe('da_chot');
  return { ...m, answerId };
}
