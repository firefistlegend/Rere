import type { Editor } from '../src/index.ts';
import { addAgenda, addPerson, boardOf, Clock, list, newMeeting, parseAgenda, setMeeting, startMeeting } from '../src/index.ts';

/** Thứ Ba 05/01/2027, 9 giờ sáng. */
export const TODAY = new Date(2027, 0, 5, 9, 0);
export const T0 = TODAY.getTime();

export const AGENDA = `Ngân sách Q1 | 15p | output: con số chốt
  Tổng ngân sách là bao nhiêu?
  Có gồm quảng cáo không?
Lịch ra mắt | 10p | output: ngày ra mắt
  Kho kịp giao trước ngày nào?`;

export interface Fixture {
  ed: Editor;
  tick: (ms?: number) => number;
  lan: string;
  minh: string;
  ha: string;
  item: (text: string) => string;
  view: (text: string) => ReturnType<typeof boardOf>['all'][number];
}

/** Buổi họp minh họa trong spec: "Họp ra mắt Q1". */
export function meeting(start = true): Fixture {
  let now = T0;
  let serial = 0;
  const clock = new Clock('pc', () => now);
  const ed = newMeeting(clock, { title: 'Họp ra mắt Q1' }, () => `id${++serial}`);
  setMeeting(ed, { outcome: 'chốt ngân sách và ngày ra mắt Q1' });
  const lan = addPerson(ed, 'Lan')!;
  const minh = addPerson(ed, 'Minh')!;
  const ha = addPerson(ed, 'Hà')!;
  addAgenda(ed, parseAgenda(AGENDA));
  if (start) startMeeting(ed, now);
  const find = (text: string) => {
    const found = list(ed.doc, 'item').find((item) => item.text.includes(text));
    if (!found) throw new Error(`Không có mục "${text}"`);
    return found.id;
  };
  return {
    ed, lan, minh, ha,
    tick: (ms = 1000) => (now += ms),
    item: find,
    view: (text) => boardOf(ed.doc).all.find((view) => view.item.id === find(text))!,
  };
}
