import type { ItemView, MeetingDoc, MissingField, TopicView } from '@rere/core';
import {
  addAgenda, addItem, addPerson, boardOf, byOrder, copyPlan, get, list, meetingOf, missingToStart, move, parseAgenda, plannedMinutes, removeItem,
  removePerson, removeTopic, setMeeting, startMeeting,
} from '@rere/core';
import { useEffect, useRef, useState } from 'react';
import { DocumentEditor } from './docs.tsx';
import { Glass } from './glass.tsx';
import { RecordingBox } from './record.tsx';
import type { Edit } from './state.ts';
import { api, attempt, commit, theClock, toast } from './state.ts';
import { Button, IconButton, TextBox, TextField } from './ui.tsx';

export function Prep({ doc, edit, onBack, onOpen }: { doc: MeetingDoc; edit: Edit; onBack: () => void; onOpen: (id: string) => void }) {
  const meeting = meetingOf(doc);
  const board = boardOf(doc);
  const isTemplate = meeting.kind === 'template';
  const [missing, setMissing] = useState<MissingField[]>([]);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const files = list(doc, 'attachment').length;
  useEffect(() => {
    void api.brokenAttachments(doc.id).then((ids) => setBroken(new Set(ids)));
  }, [doc.id, files]);

  const start = () => {
    // Rời ô đang gõ để nội dung vừa gõ kịp được lưu.
    (document.activeElement as HTMLElement | null)?.blur();
    requestAnimationFrame(() => {
      const left = edit((ed) => {
        const fields = missingToStart(ed.doc);
        if (fields.length === 0) startMeeting(ed, Date.now());
        return fields;
      });
      setMissing(left);
      if (left[0]) document.getElementById(left[0])?.focus();
    });
  };
  const saveAsTemplate = async () => {
    const id = await commit(copyPlan(doc, theClock(), 'template'));
    await attempt(api.copyFiles(doc.id, id));
    toast('Đã lưu thành mẫu');
  };
  const useTemplate = async () => {
    const id = await commit(copyPlan(doc, theClock(), 'meeting'));
    await attempt(api.copyFiles(doc.id, id));
    onOpen(id);
  };

  const total = plannedMinutes(doc);
  const noOutput = board.topics.filter(({ topic, items }) => !topic.output.trim() && items.length === 0);
  const brokenNames = [...broken].map((id) => get(doc, 'attachment', id)?.title).filter(Boolean);

  return (
    <main className="soan">
      <header className="thanh">
        <Glass className="cum">
          <IconButton name="back" label="Về danh sách" onClick={onBack} />
          <span className="thanh-ten">{isTemplate ? 'Mẫu' : 'Soạn cuộc họp'}</span>
        </Glass>
        <Glass className="cum">
          {isTemplate ? (
            <Button look="chinh" onClick={() => void useTemplate()}>
              Tạo cuộc họp từ mẫu
            </Button>
          ) : (
            <>
              <Button onClick={() => void saveAsTemplate()}>Lưu thành mẫu</Button>
              <Button look="chinh" onClick={start}>
                Bắt đầu họp
              </Button>
            </>
          )}
        </Glass>
      </header>

      <div className="soan-hai">
        <div className="soan-chinh">
          <div className={missing.includes('title') && !meeting.title.trim() ? 'thieu' : ''}>
            <TextField
              id="title" label="Tên cuộc họp" className="ten-hop" placeholder="Tên cuộc họp" autoFocus={!meeting.title}
              value={meeting.title} onSave={(title) => edit((ed) => setMeeting(ed, { title }))}
              onEnter={() => document.getElementById('outcome')?.focus()}
            />
            <p className="nhac-thieu">Cuộc họp cần có tên.</p>
          </div>

          <div className={`o-outcome${missing.includes('outcome') && !meeting.outcome.trim() ? ' thieu' : ''}`}>
            <label htmlFor="outcome">Outcome bắt buộc</label>
            <TextBox
              id="outcome" label="Outcome bắt buộc" placeholder="Họp xong phải có được điều gì?"
              value={meeting.outcome} onSave={(outcome) => edit((ed) => setMeeting(ed, { outcome }))}
            />
            <p className="nhac-thieu">Ghi ít nhất một outcome thì mới bắt đầu họp được.</p>
          </div>

          <div>
            <label htmlFor="context">Context</label>
            <TextBox
              id="context" label="Context" placeholder="Vì sao họp, đang ở đâu, ràng buộc nào cần nhớ"
              value={meeting.context} onSave={(context) => edit((ed) => setMeeting(ed, { context }))}
            />
          </div>

          <section className="agenda">
            <h2>Agenda</h2>
            {board.topics.map((view, index) => (
              <TopicEditor key={view.topic.id} view={view} edit={edit} first={index === 0} last={index === board.topics.length - 1} />
            ))}
            {board.extra.length > 0 && (
              <div className="topic-soan">
                <strong>Ngoài topic</strong>
                <ItemRows items={board.extra} edit={edit} topicId={null} />
              </div>
            )}
            <AgendaBox edit={edit} />
          </section>
        </div>

        <aside className="soan-ben">
          <section className="khung">
            <h2>Thời gian</h2>
            <div className="hang">
              <input
                type="datetime-local" className="o" aria-label="Ngày giờ họp" value={meeting.scheduledFor ?? ''}
                onChange={(event) => edit((ed) => setMeeting(ed, { scheduledFor: event.target.value || null }))}
              />
              <span className="o-phut">
                <TextField
                  label="Tổng số phút" placeholder={total ? String(total) : '0'} value={meeting.plannedMinutes ? String(meeting.plannedMinutes) : ''}
                  onSave={(value) => edit((ed) => setMeeting(ed, { plannedMinutes: wholeMinutes(value) }))}
                />
                phút
              </span>
            </div>
          </section>
          <People doc={doc} edit={edit} />
          <DocumentEditor doc={doc} edit={edit} broken={broken} />
          {!isTemplate && <RecordingBox doc={doc} edit={edit} />}
          {(noOutput.length > 0 || brokenNames.length > 0) && (
            <section className="khung kiem-tra">
              <h2>Kiểm tra trước khi họp</h2>
              <ul>
                {noOutput.map(({ topic }) => (
                  <li key={topic.id}>Topic “{topic.title}” chưa có output hay mục cần chốt.</li>
                ))}
                {brokenNames.map((name) => (
                  <li key={name}>Không mở được “{name}”.</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

function wholeMinutes(value: string): number | null {
  const minutes = Number.parseInt(value, 10);
  return minutes > 0 && minutes <= 1440 ? minutes : null;
}

function AgendaBox({ edit }: { edit: Edit }) {
  const [text, setText] = useState('');
  const add = (source: string) => {
    const topics = parseAgenda(source);
    if (topics.length === 0) return;
    edit((ed) => addAgenda(ed, topics));
    setText('');
    const items = topics.reduce((sum, topic) => sum + topic.items.length, 0);
    if (topics.length > 1 || items > 0) toast(`Đã thêm ${topics.length} topic, ${items} mục cần chốt`);
  };
  return (
    <div className="agenda-moi">
      <textarea
        className="o" rows={text.includes('\n') ? 6 : 2} aria-label="Thêm topic hoặc dán agenda" value={text}
        placeholder={'Thêm topic, hoặc dán cả agenda vào đây.\nVí dụ: Ngân sách Q1 | 15p | output: con số chốt'}
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData('text/plain');
          if (text.trim() || !pasted.trim().includes('\n')) return;
          event.preventDefault();
          add(pasted);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          add(text);
        }}
      />
      <p>Mỗi dòng là một topic, dòng thụt vào là một mục cần chốt. Enter để thêm.</p>
    </div>
  );
}

function TopicEditor({ view: { topic, items }, edit, first, last }: { view: TopicView; edit: Edit; first: boolean; last: boolean }) {
  return (
    <div className="topic-soan">
      <div className="topic-dau">
        <TextField label="Tên topic" className="topic-ten" value={topic.title} onSave={(title) => edit((ed) => ed.set('topic', topic.id, { title }))} />
        <span className="o-phut">
          <TextField
            label={`Số phút cho ${topic.title}`} placeholder="0" value={topic.minutes ? String(topic.minutes) : ''}
            onSave={(value) => edit((ed) => ed.set('topic', topic.id, { minutes: wholeMinutes(value) }))}
          />
          phút
        </span>
        <span className="topic-nut">
          <IconButton name="up" label={`Đưa ${topic.title} lên`} disabled={first} onClick={() => edit((ed) => move(ed, 'topic', topic.id, -1))} />
          <IconButton name="down" label={`Đưa ${topic.title} xuống`} disabled={last} onClick={() => edit((ed) => move(ed, 'topic', topic.id, 1))} />
          <IconButton name="close" label={`Xóa topic ${topic.title}`} onClick={() => edit((ed) => removeTopic(ed, topic.id))} />
        </span>
      </div>
      <label className="topic-output">
        Output
        <TextField
          label={`Output của ${topic.title}`} placeholder="Bàn xong phải có gì?" value={topic.output}
          onSave={(output) => edit((ed) => ed.set('topic', topic.id, { output }))}
        />
      </label>
      <ItemRows items={items} edit={edit} topicId={topic.id} />
    </div>
  );
}

function ItemRows({ items, edit, topicId }: { items: ItemView[]; edit: Edit; topicId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    edit((ed) => addItem(ed, { topicId, text, kind: 'point', source: 'agenda' }));
    setText('');
    input.current?.focus();
  };
  return (
    <ul className="muc-soan">
      {items.map(({ item }) => (
        <li key={item.id}>
          <TextField label="Mục cần chốt" value={item.text} onSave={(value) => value.trim() && edit((ed) => ed.set('item', item.id, { text: value.trim() }))} />
          <IconButton name="close" label={`Bỏ mục ${item.text}`} onClick={() => edit((ed) => removeItem(ed, item.id))} />
          {item.carriedNote && <p>Buổi trước: {item.carriedNote}</p>}
        </li>
      ))}
      <li>
        <input
          ref={input} type="text" className="o" aria-label="Thêm mục cần chốt" placeholder="Thêm mục cần chốt" value={text}
          onChange={(event) => setText(event.target.value)} onBlur={add}
          onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && add()}
        />
      </li>
    </ul>
  );
}

function People({ doc, edit }: { doc: MeetingDoc; edit: Edit }) {
  const [name, setName] = useState('');
  const people = list(doc, 'person').sort(byOrder);
  const { hostId } = meetingOf(doc);
  const add = () => {
    const names = name.split(/[,;\n]/).filter((part) => part.trim());
    if (names.length === 0) return;
    edit((ed) => names.forEach((part) => addPerson(ed, part)));
    setName('');
  };
  return (
    <section className="khung">
      <h2>Người dự</h2>
      <ul className="nguoi">
        {people.map((person) => (
          <li key={person.id}>
            {person.name}
            <IconButton name="close" label={`Bỏ ${person.name}`} onClick={() => edit((ed) => removePerson(ed, person.id))} />
          </li>
        ))}
      </ul>
      <input
        type="text" className="o" aria-label="Thêm người dự" placeholder="Gõ tên, cách nhau bằng dấu phẩy" value={name}
        onChange={(event) => setName(event.target.value)} onBlur={add}
        onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && add()}
      />
      {people.length > 0 && (
        <label className="hang chu-tri">
          Người chủ trì
          <select value={hostId ?? ''} onChange={(event) => edit((ed) => setMeeting(ed, { hostId: event.target.value }))}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
