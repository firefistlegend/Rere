import type { MeetingDoc, NextStep } from '@rere/core';
import { dueLabel, get } from '@rere/core';
import type { Edit } from './state.ts';

/** Một next step, tick được khi đã xong. Dùng cả trong buổi họp lẫn sau đó. */
export function NextStepLine({ doc, edit, step }: { doc: MeetingDoc; edit: Edit; step: NextStep }) {
  const owner = get(doc, 'person', step.ownerId)?.name;
  return (
    <label className={`viec${step.done ? ' xong' : ''}`}>
      <input type="checkbox" checked={step.done} onChange={(event) => edit((ed) => ed.set('nextStep', step.id, { done: event.target.checked }))} />
      <span>
        <b className={owner ? '' : 'thieu-nguoi'}>{owner ?? 'Chưa có người phụ trách'}</b> {step.text}
        <small>{step.due ? `hạn ${dueLabel(step.due, new Date())}` : 'chưa có hạn'}</small>
      </span>
    </label>
  );
}
