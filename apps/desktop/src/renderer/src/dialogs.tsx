import type { CloseInput, ItemView, MeetingDoc } from '@rere/core';
import { addAnswer, addNextStep, addPerson, byOrder, closeItem, findDue, findPerson, get, list, markUnresolved, meetingOf, reopenItem } from '@rere/core';
import { useState } from 'react';
import type { Edit } from './state.ts';
import { plain, toast } from './state.ts';
import { Button, Modal } from './ui.tsx';

interface DialogProps {
  doc: MeetingDoc;
  edit: Edit;
  view: ItemView;
  onClose: () => void;
}

/** Hộp chốt: chọn câu trả lời, người trả lời và những người đồng ý. Nơi duy nhất một mục được chốt. */
export function CloseDialog({ doc, edit, view, onClose }: DialogProps) {
  const people = list(doc, 'person').sort(byOrder);
  const { hostId } = meetingOf(doc);
  const latest = view.answers.at(-1);
  const [answerId, setAnswerId] = useState(latest?.id ?? 'moi');
  const [text, setText] = useState('');
  const picked = view.answers.find((answer) => answer.id === answerId);
  const [personId, setPersonId] = useState(latest?.personId ?? '');
  const [agreed, setAgreed] = useState<ReadonlySet<string>>(new Set());

  const choose = (id: string) => {
    setAnswerId(id);
    setPersonId(view.answers.find((answer) => answer.id === id)?.personId ?? '');
  };
  const problem = !hostId
    ? 'Cuộc họp cần có người chủ trì để chốt.'
    : answerId === 'moi' && !text.trim()
      ? 'Ghi phương án chốt.'
      : !personId
        ? 'Chọn người trả lời.'
        : agreed.size === 0
          ? 'Chọn ít nhất một người đồng ý.'
          : null;

  const close = () => {
    try {
      edit((ed) => {
        const id = answerId === 'moi' ? addAnswer(ed, view.item.id, text, personId) : answerId;
        const input: CloseInput = { answerId: id!, personId, closedBy: hostId!, agreed: [...agreed] };
        closeItem(ed, view.item.id, input);
      });
      onClose();
    } catch (error) {
      toast(plain(error), 'loi');
    }
  };
  const everyone = agreed.size === people.length;

  return (
    <Modal title={`Chốt: ${view.item.text}`} onClose={onClose}>
      <fieldset>
        <legend>Phương án chốt</legend>
        {view.answers.toReversed().map((answer) => (
          <label key={answer.id} className="chon">
            <input type="radio" name="answer" checked={answerId === answer.id} onChange={() => choose(answer.id)} />
            <span>
              {answer.text}
              {get(doc, 'person', answer.personId) && <small>{get(doc, 'person', answer.personId)?.name}</small>}
            </span>
          </label>
        ))}
        <label className="chon">
          {view.answers.length > 0 && <input type="radio" name="answer" checked={answerId === 'moi'} onChange={() => choose('moi')} />}
          <input
            type="text" className="o" aria-label="Phương án khác" placeholder={view.answers.length > 0 ? 'Phương án khác' : 'Phương án chốt là gì?'}
            autoFocus={view.answers.length === 0} value={text}
            onFocus={() => answerId !== 'moi' && choose('moi')} onChange={(event) => setText(event.target.value)}
          />
        </label>
      </fieldset>
      <PersonSelect doc={doc} edit={edit} label="Người trả lời" value={personId} onChange={setPersonId} missing={!!picked && !picked.personId} />
      <fieldset>
        <legend>Ai đồng ý</legend>
        <div className="dong-y">
          <Button small look={everyone ? 'chot' : 'vien'} onClick={() => setAgreed(new Set(everyone ? [] : people.map((person) => person.id)))}>
            Mọi người đồng ý
          </Button>
          {people.map((person) => (
            <label key={person.id} className="tick">
              <input
                type="checkbox" checked={agreed.has(person.id)}
                onChange={(event) => {
                  const next = new Set(agreed);
                  if (event.target.checked) next.add(person.id);
                  else next.delete(person.id);
                  setAgreed(next);
                }}
              />
              {person.name}
            </label>
          ))}
        </div>
      </fieldset>
      <footer>
        <p>{problem ?? `Người chốt: ${get(doc, 'person', hostId)?.name}`}</p>
        <Button look="chot" disabled={!!problem} onClick={close}>
          Chốt
        </Button>
      </footer>
    </Modal>
  );
}

export function PersonSelect(props: {
  doc: MeetingDoc;
  edit: Edit;
  label: string;
  value: string;
  onChange: (id: string) => void;
  missing?: boolean;
}) {
  const { doc, edit, label, value, onChange } = props;
  const [adding, setAdding] = useState(false);
  const people = list(doc, 'person').sort(byOrder);
  if (adding || people.length === 0) {
    return (
      <label className="dong">
        {label}
        <input
          type="text" className="o" placeholder="Tên người" autoFocus={adding}
          onBlur={(event) => {
            const id = edit((ed) => addPerson(ed, event.target.value));
            setAdding(false);
            if (id) onChange(id);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
      </label>
    );
  }
  return (
    <label className="dong">
      {label}
      <select value={value} className={props.missing && !value ? 'can' : ''} onChange={(event) => (event.target.value === '+' ? setAdding(true) : onChange(event.target.value))}>
        <option value="">Chọn người</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
        <option value="+">Thêm người khác…</option>
      </select>
    </label>
  );
}

export function StepDialog({ doc, edit, view, onClose }: DialogProps) {
  // Ghi chú đã xếp thành next step nhưng thiếu người: điền nốt vào đúng việc đó, không tạo việc thứ hai.
  const draft = view.nextSteps.find((step) => !step.ownerId && !step.done);
  const [text, setText] = useState(draft?.text ?? '');
  const [ownerId, setOwnerId] = useState('');
  const [due, setDue] = useState(draft?.due ?? '');

  const readText = (value: string) => {
    setText(value);
    const found = findDue(value, new Date());
    if (found && !due) setDue(found.due);
    if (!ownerId) {
      const named = findPerson(/@([\p{L}]+)\s$/u.exec(value)?.[1] ?? '', list(doc, 'person'));
      if (named) setOwnerId(named.id);
    }
  };
  const save = () => {
    edit((ed) => {
      if (draft) ed.set('nextStep', draft.id, { text: text.trim(), ownerId, due: due || null, at: ed.clock.now() });
      else addNextStep(ed, { itemId: view.item.id, text, ownerId, due: due || null });
    });
    onClose();
  };
  return (
    <Modal title={`Next step: ${view.item.text}`} onClose={onClose}>
      <label className="dong">
        Việc phải làm
        <input type="text" className="o" autoFocus value={text} onChange={(event) => readText(event.target.value)} />
      </label>
      <PersonSelect doc={doc} edit={edit} label="Người phụ trách" value={ownerId} onChange={setOwnerId} />
      <label className="dong">
        Hạn
        <input type="date" className="o" value={due} onChange={(event) => setDue(event.target.value)} />
      </label>
      <footer>
        <p>{!text.trim() ? 'Ghi việc phải làm.' : !ownerId ? 'Chọn người phụ trách.' : due ? '' : 'Chưa có hạn, vẫn lưu được.'}</p>
        <Button look="chinh" disabled={!text.trim() || !ownerId} onClick={save}>
          Lưu next step
        </Button>
      </footer>
    </Modal>
  );
}

export function UnresolvedDialog({ edit, view, onClose }: DialogProps) {
  const [reason, setReason] = useState(view.item.unresolvedReason);
  const save = () => {
    edit((ed) => markUnresolved(ed, view.item.id, reason));
    onClose();
  };
  return (
    <Modal title={`Chưa giải quyết: ${view.item.text}`} onClose={onClose}>
      <label className="dong">
        Lý do, không bắt buộc
        <input
          type="text" className="o" autoFocus placeholder="Ví dụ: chờ số liệu từ kế toán" value={reason}
          onChange={(event) => setReason(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && save()}
        />
      </label>
      <footer>
        <p>App vẫn nhắc mục này khi còn 10 phút và mang sang buổi sau.</p>
        <Button look="chinh" onClick={save}>
          Đánh dấu chưa giải quyết
        </Button>
      </footer>
    </Modal>
  );
}

export function ReopenDialog({ edit, view, onClose }: DialogProps) {
  const reopen = (keep: boolean) => {
    edit((ed) => reopenItem(ed, view.item.id, keep));
    onClose();
  };
  return (
    <Modal title={`Mở lại: ${view.item.text}`} onClose={onClose}>
      <p>Phương án đang chốt: “{view.confirmation?.answerText}”</p>
      <footer>
        <Button onClick={() => reopen(false)}>Bỏ phương án này</Button>
        <Button look="chinh" onClick={() => reopen(true)}>
          Giữ lại, chờ chốt lần nữa
        </Button>
      </footer>
    </Modal>
  );
}
