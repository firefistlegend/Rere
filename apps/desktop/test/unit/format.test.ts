import { describe, expect, it } from 'vitest';
import { unsavedMeetings } from '../../src/renderer/src/format.ts';

const DAY = 86_400_000;
const now = 100 * DAY;

describe('Nhắc sao lưu', () => {
  it('chỉ nhắc khi có cuộc họp chưa sao lưu đã quá một tuần', () => {
    expect(unsavedMeetings([], null, now)).toBe(0);
    expect(unsavedMeetings([null, now - DAY], null, now)).toBe(0);
    expect(unsavedMeetings([now - 7 * DAY, now - DAY, null], null, now)).toBe(2);
  });

  it('không tính cuộc họp đã nằm trong bản sao lưu', () => {
    expect(unsavedMeetings([now - 30 * DAY], now - 20 * DAY, now)).toBe(0);
    expect(unsavedMeetings([now - 30 * DAY, now - 10 * DAY], now - 20 * DAY, now)).toBe(1);
  });
});
