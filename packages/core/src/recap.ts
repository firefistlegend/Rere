import type { MeetingDoc } from './doc.ts';
import { byAt, byOrder, get, list, meetingOf } from './doc.ts';
import { dueLabel } from './dates.ts';
import type { NextStep, Note, NoteKind } from './model.ts';
import type { ItemView } from './status.ts';
import { boardOf, remarksOf } from './status.ts';

export interface RecapLine {
  /** Mã cố định để lưu câu chữ người dùng sửa. */
  key: string;
  text: string;
  itemIds: string[];
  edited: boolean;
}

export interface RecapSection {
  key: 'da_chot' | 'co_next_step' | 'chua_giai_quyet' | 'chua_xu_ly' | 'next_step' | 'topic_chua_ban' | 'nghe_duoc' | 'ghi_chu';
  title: string;
  lines: RecapLine[];
}

export interface Recap {
  title: string;
  /** Ngày họp, thời lượng, người dự. */
  facts: string[];
  outcome: string;
  result: string;
  sections: RecapSection[];
  note: string;
}

/**
 * Bản nháp recap, dựng thẳng từ dữ liệu đã ghi: không cần AI, không cần mạng.
 * Mỗi mục của cuộc họp nằm ở đúng một dòng.
 */
export function buildRecap(doc: MeetingDoc, today: Date): Recap {
  const meeting = meetingOf(doc);
  const board = boardOf(doc);
  const name = (id: string | null) => get(doc, 'person', id)?.name ?? '';
  const edits = new Map(list(doc, 'recapEdit').map((edit) => [edit.id, edit.text]));
  const line = (key: string, text: string, itemIds: string[]): RecapLine => {
    const edit = edits.get(key);
    return { key, text: edit || text, itemIds, edited: !!edit };
  };

  const step = (entry: NextStep) => {
    const owner = name(entry.ownerId);
    const due = entry.due ? `hạn ${dueLabel(entry.due, today)}` : 'chưa có hạn';
    return `${owner || 'Chưa có người phụ trách'}: ${entry.text} (${due}${entry.done ? ', đã xong' : ''})`;
  };
  const opinion = (view: ItemView) => {
    const last = view.answers.at(-1);
    if (!last) return '';
    return `${name(last.personId) || 'Có ý kiến'}: ${last.text}, chưa chốt`;
  };
  const sentence = (...parts: string[]) =>
    parts
      .filter(Boolean)
      .map((part) => (/[.?!…]$/u.test(part) ? part : `${part}.`))
      .join(' ');

  const reached = [...board.topics.filter((topic) => topic.discussed).flatMap((topic) => topic.items), ...board.extra];
  const closed = reached.filter((view) => view.status === 'da_chot');
  const withStep = board.open.filter((view) => view.handling === 'next_step');
  const unresolved = board.open.filter((view) => view.handling === 'chua_giai_quyet');
  const shown = new Set(withStep.flatMap((view) => view.nextSteps.map((entry) => entry.id)));

  const remarks = new Set(remarksOf(doc).map((note) => note.id));
  const loose = list(doc, 'note')
    .filter((note) => note.status !== 'sorted' || note.kind === 'ghi_chu' || remarks.has(note.id))
    .sort(byAt);

  const sections: RecapSection[] = [
    {
      key: 'da_chot',
      title: 'Đã chốt',
      lines: closed.map((view) => {
        const entry = view.confirmation!;
        const answer = view.answers.find((candidate) => candidate.id === entry.answerId);
        return line(
          view.item.id,
          sentence(
            view.item.text,
            entry.answerText,
            `Trả lời: ${name(answer?.personId ?? null)}`,
            `Đồng ý: ${entry.agreed.map(name).filter(Boolean).join(', ')}`,
          ),
          [view.item.id],
        );
      }),
    },
    {
      key: 'co_next_step',
      title: 'Còn mở, đã có next step',
      lines: withStep.map((view) =>
        line(view.item.id, sentence(view.item.text, opinion(view), ...view.nextSteps.map(step)), [view.item.id]),
      ),
    },
    {
      key: 'chua_giai_quyet',
      title: 'Chưa giải quyết',
      lines: unresolved.map((view) =>
        line(
          view.item.id,
          sentence(view.item.text, opinion(view), view.item.unresolvedReason ? `Lý do: ${view.item.unresolvedReason}` : ''),
          [view.item.id],
        ),
      ),
    },
    {
      key: 'chua_xu_ly',
      title: 'Còn mở, chưa chọn cách xử lý',
      lines: board.unhandled.map((view) => line(view.item.id, sentence(view.item.text, opinion(view)), [view.item.id])),
    },
    {
      key: 'next_step',
      title: 'Next step khác',
      lines: list(doc, 'nextStep')
        .filter((entry) => !shown.has(entry.id))
        .sort(byAt)
        .map((entry) => line(entry.id, sentence(step(entry)), [])),
    },
    {
      key: 'topic_chua_ban',
      title: 'Topic chưa bàn',
      lines: board.untouched.map(({ topic, items }) =>
        line(topic.id, sentence(topic.title, ...items.map((view) => view.item.text)), items.map((view) => view.item.id)),
      ),
    },
    {
      key: 'nghe_duoc',
      title: 'Ý khác từ bản ghi âm',
      lines: loose.filter((note) => note.segmentId).map((note) => line(note.id, heardLine(note), [])),
    },
    {
      key: 'ghi_chu',
      title: 'Ghi chú khác',
      lines: loose.filter((note) => !note.segmentId).map((note) => line(note.id, note.text, [])),
    },
  ];

  const people = list(doc, 'person').sort(byOrder).map((person) => person.name);
  return {
    title: meeting.title,
    facts: [whenOf(doc), people.length ? `Người dự: ${people.join(', ')}` : ''].filter(Boolean),
    outcome: meeting.outcome,
    result: resultOf(board.open.length, board.untouched.length, closed.length),
    sections: sections.filter((section) => section.lines.length > 0),
    note: meeting.recapNote,
  };
}

function resultOf(open: number, untouched: number, closed: number): string {
  const left = [open ? `${open} mục mở` : '', untouched ? `${untouched} topic chưa bàn` : ''].filter(Boolean);
  if (left.length > 0) return `Chưa đạt, còn ${left.join(' và ')}.`;
  return closed ? `Đã chốt cả ${closed} mục.` : 'Chưa ghi nhận mục nào.';
}

const HEARD_LABEL: Partial<Record<NoteKind, string>> = { de_nghi_chot: 'Nghe là đã quyết', cau_hoi: 'Câu hỏi', van_de: 'Vấn đề', next_step: 'Việc cần làm' };

/** Câu nghe được mà chưa gắn vào mục nào thì ghi rõ là nghe được, không trình bày như một mục đã chốt. */
function heardLine(note: Note): string {
  const label = note.kind && HEARD_LABEL[note.kind];
  return label ? `${label}: ${note.text}` : note.text;
}

/** Cuộc họp dựng từ file ghi âm thì lấy giờ và thời lượng của file, không lấy lúc ngồi soạn lại. */
function whenOf(doc: MeetingDoc): string {
  const meeting = meetingOf(doc);
  const recordings = list(doc, 'recording');
  if (recordings.length > 0 && recordings.every((entry) => entry.source === 'file') && meeting.scheduledFor) {
    const start = new Date(meeting.scheduledFor).getTime();
    return when(start, start + recordings.reduce((sum, entry) => sum + (entry.durationMs ?? 0), 0));
  }
  return when(meeting.startedAt, meeting.endedAt);
}

function when(startedAt: number | null, endedAt: number | null): string {
  if (!startedAt) return '';
  const start = new Date(startedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${pad(start.getDate())}/${pad(start.getMonth() + 1)}/${start.getFullYear()}`;
  const clock = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  const minutes = endedAt ? Math.max(1, Math.round((endedAt - startedAt) / 60_000)) : null;
  return `Ngày ${date}, bắt đầu ${clock}${minutes ? `, họp ${minutes} phút` : ''}`;
}

export function recapText(recap: Recap): string {
  const blocks = [
    [`Recap: ${recap.title}`, ...recap.facts].join('\n'),
    `Outcome: ${recap.outcome}\n${recap.result}`,
    ...recap.sections.map((section) => [section.title, ...section.lines.map((line) => `- ${line.text}`)].join('\n')),
    recap.note ? `Ghi chú thêm\n${recap.note}` : '',
  ];
  return blocks.filter(Boolean).join('\n\n');
}

export function recapHtml(recap: Recap): string {
  const esc = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>');
  return [
    `<h2>Recap: ${esc(recap.title)}</h2>`,
    ...recap.facts.map((fact) => `<p>${esc(fact)}</p>`),
    `<p><b>Outcome:</b> ${esc(recap.outcome)}<br><i>${esc(recap.result)}</i></p>`,
    ...recap.sections.map(
      (section) => `<h3>${esc(section.title)}</h3><ul>${section.lines.map((line) => `<li>${esc(line.text)}</li>`).join('')}</ul>`,
    ),
    recap.note ? `<h3>Ghi chú thêm</h3><p>${esc(recap.note)}</p>` : '',
  ].join('\n');
}
