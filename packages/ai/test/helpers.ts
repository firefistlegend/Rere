import type { Editor } from '@rere/core';
import { addNote, addPerson, addTopic, Clock, goToTopic, list, newMeeting, startMeeting } from '@rere/core';
import type { Engine } from '../src/index.ts';
import { inputFor } from '../src/index.ts';

export const TODAY = new Date(2026, 0, 5, 9, 0);

/** Một buổi họp nhỏ đang diễn ra: hai topic, ba mục, ba người. */
export function meeting() {
  const ed = newMeeting(new Clock('thu'), { title: 'Họp thử', outcome: 'Có ngân sách' });
  for (const name of ['Hà', 'Lan', 'Minh']) addPerson(ed, name);
  addTopic(ed, { title: 'Ngân sách', minutes: 10, output: '', items: ['Tổng ngân sách là bao nhiêu?', 'Ai duyệt nếu vượt mức?'] });
  addTopic(ed, { title: 'Giao hàng', minutes: 10, output: '', items: ['Kho kịp giao trước ngày nào?'] });
  startMeeting(ed, TODAY.getTime());
  goToTopic(ed, list(ed.doc, 'topic').find((topic) => topic.title === 'Ngân sách')!.id, TODAY.getTime());
  return ed;
}

export const itemId = (ed: Editor, text: string) => list(ed.doc, 'item').find((item) => item.text.includes(text))!.id;
export const personId = (ed: Editor, name: string) => list(ed.doc, 'person').find((person) => person.name === name)!.id;

export function note(ed: Editor, text: string, focus: string | null = null) {
  const id = addNote(ed, text, focus);
  return { id, input: inputFor(ed.doc, id, TODAY)! };
}

/** AI giả: trả đúng những gì bài thử đưa vào và đếm số lần bị hỏi. */
export function fakeEngine(answer: (schema: unknown, user: string) => unknown): Engine & { asked: number } {
  return {
    asked: 0,
    async ask(prompt) {
      this.asked += 1;
      return answer(prompt.schema, prompt.user);
    },
  };
}
