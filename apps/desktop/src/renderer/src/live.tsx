import type { Board, ItemView, MeetingDoc, ReminderTrigger, Timing } from '@rere/core';
import {
  addNote, addTopic, boardOf, byAt, endMeeting, get, goToTopic, itemsToRemind, list, markAllUnresolved, meetingOf, parseTopic,
  rejectAnswer, remarksOf, setMeeting, tenMinuteDue, timingOf,
} from '@rere/core';
import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { CloseDialog, ReopenDialog, StepDialog, UnresolvedDialog } from './dialogs.tsx';
import { DocumentList } from './docs.tsx';
import { clip, clockText, HANDLING_LABEL, minutesLeft, STATUS_LABEL } from './format.ts';
import { Glass } from './glass.tsx';
import { Level } from './level.tsx';
import { NoteRow } from './notes.tsx';
import { LivePanel, RecordControl } from './record.tsx';
import { stopRecording, useRecorder } from './recorder.ts';
import { NextStepLine } from './step.tsx';
import type { Edit } from './state.ts';
import { api, attempt, toast, useAi, useNow } from './state.ts';
import { Button, IconButton, Modal } from './ui.tsx';

type Asking = { what: 'chot' | 'next' | 'chua' | 'mo-lai'; itemId: string };
type Ask = (what: Asking['what'], itemId: string) => void;
type Reminder = { why: ReminderTrigger | 'qua_gio'; topicId: string | null };

export function Live({ doc, edit, onBack, onSettings }: { doc: MeetingDoc; edit: Edit; onBack: () => void; onSettings: () => void }) {
  const now = useNow(1000);
  const meeting = meetingOf(doc);
  const board = boardOf(doc);
  const timing = timingOf(doc, now);
  const current = board.topics.find((view) => view.topic.id === meeting.currentTopicId) ?? null;
  const items = current ? current.items : board.extra;
  const [focusId, setFocusId] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [ending, setEnding] = useState(false);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const overtime = useRef(new Set<string>());
  const input = useRef<HTMLInputElement>(null);
  const focused = board.open.find((view) => view.item.id === focusId) ?? null;

  const go = (topicId: string | null) => {
    const leaving = meeting.currentTopicId;
    if (leaving === topicId) return;
    const left = leaving ? itemsToRemind(board, 'chuyen_topic', leaving) : [];
    edit((ed) => goToTopic(ed, topicId, Date.now()));
    setFocusId(null);
    setReminder((shown) => (shown?.why === 'con_10_phut' ? shown : left.length > 0 ? { why: 'chuyen_topic', topicId: leaving } : null));
    input.current?.focus();
  };
  const jump = (view: ItemView) => {
    const known = view.item.topicId && get(doc, 'topic', view.item.topicId) ? view.item.topicId : null;
    if (known !== meeting.currentTopicId) edit((ed) => goToTopic(ed, known, Date.now()));
    setFocusId(view.item.id);
    input.current?.focus();
  };
  const ask: Ask = (what, itemId) => setAsking({ what, itemId });

  const due = tenMinuteDue(doc, now);
  useEffect(() => {
    if (!due) return;
    edit((ed) => setMeeting(ed, { tenMinuteReminderAt: Date.now() }));
    if (itemsToRemind(boardOf(doc), 'con_10_phut').length > 0) setReminder({ why: 'con_10_phut', topicId: null });
    else toast('Còn 10 phút. Không còn mục nào chờ xử lý.');
    // Chỉ chạy đúng lúc chuyển sang "còn 10 phút".
  }, [due]);

  const overTopic = timing.topicOver && current?.items.some((view) => view.status !== 'da_chot' && !view.handling) ? current.topic.id : null;
  useEffect(() => {
    if (!overTopic || overtime.current.has(overTopic)) return;
    overtime.current.add(overTopic);
    // Lời nhắc "sắp hết giờ" đã gồm mọi mục, nên không bị lời nhắc này che mất.
    setReminder((shown) => (shown?.why === 'con_10_phut' ? shown : { why: 'qua_gio', topicId: overTopic }));
  }, [overTopic]);

  const asked = asking && board.all.find((view) => view.item.id === asking.itemId);
  const dialog = asked && { doc, edit, view: asked, onClose: () => setAsking(null) };
  const unsure = list(doc, 'note').filter((note) => note.status === 'unsure').sort(byAt);
  const notes = list(doc, 'note').filter((note) => note.topicId === (current?.topic.id ?? null)).sort(byAt);
  const looseSteps = list(doc, 'nextStep').filter((step) => !step.itemId && step.topicId === (current?.topic.id ?? null)).sort(byAt);

  return (
    <main className="hop-man">
      <Glass as="nav" className="cot-trai" aria-label="Agenda">
        <div className="dau-outcome">
          <IconButton name="back" label="Về danh sách, cuộc họp vẫn chạy" onClick={onBack} />
          <span>{meeting.title}</span>
          <strong>{meeting.outcome}</strong>
        </div>
        <ol>
          {board.topics.map(({ topic, items: rows, discussed }) => (
            <TopicRow
              key={topic.id} title={topic.title} rows={rows} rest={topic.minutes ? `${topic.minutes} phút` : ''} quiet={!discussed}
              current={topic.id === current?.topic.id} onGo={() => go(topic.id)}
            />
          ))}
          <TopicRow title="Phát sinh" rows={board.extra} rest={board.extra.length > 0 ? '' : 'Ngoài agenda'} current={!current} onGo={() => go(null)} />
        </ol>
        <NewTopic edit={edit} />
      </Glass>

      <header className="dau">
        <Glass className="cum so">
          <TimeLeft timing={timing} />
          <span className={`dau-so${board.open.length ? ' con' : ''}`}>
            <Level done={board.all.length - board.open.length} total={board.all.length} />
            <span>
              <strong>{board.open.length}</strong> mục mở
            </span>
          </span>
        </Glass>
        <Glass className="cum">
          <RecordControl doc={doc} edit={edit} />
          <Button onClick={() => void attempt(api.showBar(doc.id))} title="Thanh nhỏ nằm trên slide đang trình chiếu">
            Thanh nổi
          </Button>
          <Button look="chinh" onClick={() => setEnding(true)}>
            Kết thúc
          </Button>
        </Glass>
      </header>

      <section className="cot-giua">
        {reminder && <ReminderBand reminder={reminder} doc={doc} board={board} ask={ask} jump={jump} onClose={() => setReminder(null)} />}
        <header className="topic-dang">
          <h1>{current ? current.topic.title : 'Phát sinh'}</h1>
          {current && (
            <span className={timing.topicOver ? 'qua' : ''}>
              {clockText(timing.topicSpentMs)}
              {current.topic.minutes ? ` / ${current.topic.minutes} phút` : ''}
            </span>
          )}
          {current?.topic.output && <p>Output: {current.topic.output}</p>}
        </header>
        <ul className="muc">
          {items.map((view) => (
            <ItemCard key={view.item.id} doc={doc} edit={edit} view={view} focused={view.item.id === focusId} ask={ask} onFocus={() => jump(view)} />
          ))}
          {items.length === 0 && (
            <li className="muc-trong">{current ? 'Topic này chưa có mục cần chốt. Gõ một câu hỏi để thêm.' : 'Câu hỏi và vấn đề ngoài agenda sẽ nằm ở đây.'}</li>
          )}
        </ul>
        {looseSteps.length > 0 && (
          <div className="viec-rieng">
            <h2>Next step riêng</h2>
            {looseSteps.map((step) => (
              <NextStepLine key={step.id} doc={doc} edit={edit} step={step} />
            ))}
          </div>
        )}
        <Glass className="soan-dong">
          <NoteFeed doc={doc} edit={edit} notes={notes} />
          <NoteInput edit={edit} input={input} focused={focused} onClear={() => setFocusId(null)} onSettings={onSettings} />
        </Glass>
      </section>

      <aside className="cot-phai">
        <section>
          <h2>
            Cần xử lý <b>{board.unhandled.length}</b>
          </h2>
          {board.unhandled.length === 0 ? (
            <p className="nhat">Mọi mục đã chốt hoặc đã có cách xử lý.</p>
          ) : (
            <ul className="can-xu-ly">
              {board.unhandled.map((view) => (
                <li key={view.item.id}>
                  <button type="button" onClick={() => jump(view)}>
                    <span>{view.item.text}</span>
                    <small>{view.status === 'cho_chot' ? 'Có câu trả lời, chờ chốt' : 'Chưa có câu trả lời'}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {unsure.length > 0 && (
          <section>
            <h2>
              Cần xếp <b>{unsure.length}</b>
            </h2>
            <ul className="ghi-ds">
              {unsure.map((note) => (
                <NoteRow key={note.id} doc={doc} edit={edit} note={note} expanded />
              ))}
            </ul>
          </section>
        )}
        <LivePanel doc={doc} edit={edit} />
        {list(doc, 'attachment').length > 0 && (
          <section>
            <h2>Tài liệu</h2>
            <DocumentList doc={doc} topicId={current?.topic.id ?? null} />
          </section>
        )}
        {meeting.context && (
          <section>
            <h2>Context</h2>
            <p className="context">{meeting.context}</p>
          </section>
        )}
      </aside>

      {ending && <EndDialog doc={doc} edit={edit} board={board} ask={ask} unsorted={unsure.length} onClose={() => setEnding(false)} />}
      {dialog && asking.what === 'chot' && <CloseDialog {...dialog} />}
      {dialog && asking.what === 'next' && <StepDialog {...dialog} />}
      {dialog && asking.what === 'chua' && <UnresolvedDialog {...dialog} />}
      {dialog && asking.what === 'mo-lai' && <ReopenDialog {...dialog} />}
    </main>
  );
}

function TopicRow(props: { title: string; rows: ItemView[]; rest: string; quiet?: boolean; current: boolean; onGo: () => void }) {
  const { title, rows, rest, quiet, current, onGo } = props;
  const closed = rows.filter((view) => view.status === 'da_chot').length;
  return (
    <li>
      <button type="button" aria-current={current} className={quiet ? '' : 'da-ban'} onClick={onGo}>
        <Level done={closed} total={rows.length} />
        <span>
          {title}
          <small>{[rows.length > 0 && `${closed}/${rows.length} chốt`, rest].filter(Boolean).join(', ')}</small>
        </span>
      </button>
    </li>
  );
}

export function TimeLeft({ timing }: { timing: Timing }) {
  if (timing.leftMs === null) return <span className="dau-gio">{clockText(timing.elapsedMs)}</span>;
  const tone = timing.leftMs < 0 ? ' qua' : timing.leftMs <= 600_000 ? ' gap' : '';
  return <span className={`dau-gio${tone}`}>{minutesLeft(timing.leftMs)}</span>;
}

function ReminderBand(props: { reminder: Reminder; doc: MeetingDoc; board: Board; ask: Ask; jump: (view: ItemView) => void; onClose: () => void }) {
  const { reminder, doc, board, ask, jump, onClose } = props;
  const topic = get(doc, 'topic', reminder.topicId)?.title ?? '';
  const rows =
    reminder.why === 'con_10_phut' ? itemsToRemind(board, 'con_10_phut') : itemsToRemind(board, 'chuyen_topic', reminder.topicId);
  if (rows.length === 0) return null;
  const title = {
    chuyen_topic: `“${topic}” còn ${rows.length} mục chưa xử lý`,
    qua_gio: `“${topic}” đã quá giờ, còn ${rows.length} mục chưa xử lý`,
    con_10_phut: `Sắp hết giờ, còn ${rows.length} mục chưa chốt được`,
    ket_thuc: '',
  }[reminder.why];
  return (
    <Glass as="section" className="nhac" role="alert">
      <header>
        <strong>{title}</strong>
        <IconButton name="close" label="Để sau" onClick={onClose} />
      </header>
      <OpenRows rows={rows} ask={ask} jump={jump} />
    </Glass>
  );
}

function OpenRows({ rows, ask, jump }: { rows: ItemView[]; ask: Ask; jump?: (view: ItemView) => void }) {
  return (
    <ul className="dong-mo">
      {rows.map((view) => (
        <li key={view.item.id}>
          {jump ? (
            <button type="button" className="dong-ten" onClick={() => jump(view)}>
              {view.item.text}
            </button>
          ) : (
            <span className="dong-ten">{view.item.text}</span>
          )}
          <ItemActions view={view} ask={ask} />
        </li>
      ))}
    </ul>
  );
}

function ItemActions({ view, ask }: { view: ItemView; ask: Ask }) {
  return (
    <span className="muc-nut">
      <Button small look={view.closeProposed ? 'chot' : 'vien'} className={view.closeProposed ? 'sang' : ''} onClick={() => ask('chot', view.item.id)}>
        Chốt
      </Button>
      <Button small onClick={() => ask('next', view.item.id)}>
        Next step
      </Button>
      <Button small aria-pressed={view.handling === 'chua_giai_quyet'} onClick={() => ask('chua', view.item.id)}>
        Chưa giải quyết
      </Button>
    </span>
  );
}

function ItemCard(props: { doc: MeetingDoc; edit: Edit; view: ItemView; focused: boolean; ask: Ask; onFocus: () => void }) {
  const { doc, edit, view, focused, ask, onFocus } = props;
  const { item, answers, confirmation, nextSteps } = view;
  const name = (id: string | null) => get(doc, 'person', id)?.name;
  const chosen = confirmation ? answers.filter((answer) => answer.id === confirmation.answerId) : answers;
  return (
    <li className={`the ${view.status}${focused ? ' chon' : ''}`}>
      <div className="the-dau">
        <button type="button" className="the-ten" aria-pressed={focused} title="Chọn mục này, dòng gõ tiếp theo sẽ ưu tiên gắn vào đây" onClick={onFocus}>
          {item.text}
        </button>
        <span className={`trang-thai ${view.status}`}>{STATUS_LABEL[view.status]}</span>
        {view.handling && <span className={`trang-thai ${view.handling}`}>{HANDLING_LABEL[view.handling]}</span>}
      </div>
      {item.carriedNote && !confirmation && <p className="buoi-truoc">Buổi trước: {item.carriedNote}</p>}
      {chosen.length > 0 && (
        <ul className="tra-loi">
          {chosen.map((answer) => (
            <li key={answer.id}>
              <b>{name(answer.personId) ?? 'Chưa rõ ai'}</b> {answer.text}
              {!confirmation && <IconButton name="close" label={`Bỏ câu trả lời “${clip(answer.text, 40)}”`} onClick={() => edit((ed) => rejectAnswer(ed, answer.id))} />}
            </li>
          ))}
        </ul>
      )}
      {remarksOf(doc, item.id).map((note) => (
        <p key={note.id} className="ghi-them">
          Ghi thêm: {note.text}
        </p>
      ))}
      {view.handling === 'chua_giai_quyet' && item.unresolvedReason && <p className="ly-do">Lý do: {item.unresolvedReason}</p>}
      {nextSteps.map((step) => (
        <NextStepLine key={step.id} doc={doc} edit={edit} step={step} />
      ))}
      {confirmation ? (
        <p className="da-dong-y">
          <span>
            {name(confirmation.closedBy)} chốt lúc {timeOf(confirmation.at)}. Đồng ý: {confirmation.agreed.map(name).filter(Boolean).join(', ')}
          </span>
          <Button small look="nhe" onClick={() => ask('mo-lai', item.id)}>
            Mở lại
          </Button>
        </p>
      ) : (
        <ItemActions view={view} ask={ask} />
      )}
    </li>
  );
}

function timeOf(stamp: string): string {
  const date = new Date(Number(stamp.slice(0, 13)));
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function NoteFeed({ doc, edit, notes }: { doc: MeetingDoc; edit: Edit; notes: ReturnType<typeof list<'note'>> }) {
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [notes.length]);
  if (notes.length === 0) return null;
  return (
    <ul ref={box} className="ghi-ds dong-go" aria-label="Các dòng đã gõ">
      {notes.map((note) => (
        <NoteRow key={note.id} doc={doc} edit={edit} note={note} />
      ))}
    </ul>
  );
}

const SYMBOLS = [
  ['?', 'hỏi'],
  ['=', 'trả lời'],
  ['>', 'next step'],
] as const;

export function NoteInput(props: {
  edit: Edit;
  input: RefObject<HTMLInputElement | null>;
  focused: ItemView | null;
  onClear: () => void;
  onSettings?: () => void;
}) {
  const { edit, input, focused, onClear, onSettings } = props;
  const [text, setText] = useState('');
  const ai = useAi();
  const send = () => {
    if (!text.trim()) return;
    edit((ed) => addNote(ed, text.trim(), focused?.item.id ?? null));
    setText('');
  };
  /** Đặt ký hiệu đầu dòng, đổi sang ký hiệu khác, hoặc bỏ đi nếu bấm lại. */
  const mark = (symbol: string) => {
    const body = text.trimStart();
    const bare = /^[?=>]/.test(body) ? body.slice(1).trimStart() : body;
    setText(body.startsWith(symbol) ? bare : `${symbol} ${bare}`);
    input.current?.focus();
  };
  const tag = () => {
    setText(`${text}${!text || text.endsWith(' ') ? '' : ' '}@`);
    input.current?.focus();
  };
  return (
    <div className="go">
      {focused && (
        <p className="dang-chon">
          Đang ghi cho: <b>{clip(focused.item.text, 80)}</b>
          <IconButton name="close" label="Bỏ chọn mục" onClick={onClear} />
        </p>
      )}
      <input
        ref={input} type="text" className="o" autoFocus aria-label="Ghi điều vừa nói" placeholder="Ghi điều vừa nói rồi Enter" value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') send();
          else if (event.key === 'Escape' && focused) onClear();
        }}
      />
      <div className="phim">
        <span role="group" aria-label="Ký hiệu đầu dòng">
          {SYMBOLS.map(([symbol, name]) => (
            <button key={symbol} type="button" aria-pressed={text.trimStart().startsWith(symbol)} title={`Bấm hoặc gõ ${symbol} ở đầu dòng`} onClick={() => mark(symbol)}>
              <kbd>{symbol}</kbd> {name}
            </button>
          ))}
          <button type="button" title="Bấm hoặc gõ @ rồi tên người" onClick={tag}>
            <kbd>@</kbd> người
          </button>
        </span>
        {ai && onSettings && (
          <button type="button" className="chu-link" onClick={onSettings}>
            {ai.state === 'ready' ? 'AI trên máy đang bật' : ai.state === 'loading' ? 'Đang mở AI…' : ai.state === 'downloading' ? 'Đang tải AI…' : 'AI đang tắt'}
          </button>
        )}
      </div>
    </div>
  );
}

function NewTopic({ edit }: { edit: Edit }) {
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    edit((ed) => addTopic(ed, parseTopic(text)));
    setText('');
  };
  return (
    <input
      type="text" className="o" aria-label="Thêm topic" placeholder="Thêm topic" value={text} onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && add()}
    />
  );
}

function EndDialog(props: { doc: MeetingDoc; edit: Edit; board: Board; ask: Ask; unsorted: number; onClose: () => void }) {
  const { doc, edit, board, ask, unsorted, onClose } = props;
  const must = itemsToRemind(board, 'ket_thuc');
  const handled = board.open.filter((view) => view.handling);
  const recording = useRecorder().meetingId === doc.id;
  const finish = async () => {
    if (recording) await attempt(stopRecording());
    void api.hideBar();
    edit((ed) => endMeeting(ed, Date.now()));
  };
  return (
    <Modal title={must.length > 0 ? `Còn ${must.length} mục phải chọn cách xử lý` : 'Kết thúc cuộc họp'} onClose={onClose} wide>
      {must.length > 0 && (
        <>
          <OpenRows rows={must} ask={ask} />
          <Button onClick={() => edit((ed) => markAllUnresolved(ed))}>Đánh dấu tất cả là chưa giải quyết</Button>
        </>
      )}
      {handled.length > 0 && (
        <section>
          <h3>Vẫn còn mở, sẽ mang sang buổi sau</h3>
          <ul className="con-mo">
            {handled.map((view) => (
              <li key={view.item.id}>
                {view.item.text} <span className={`trang-thai ${view.handling}`}>{HANDLING_LABEL[view.handling!]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {board.untouched.length > 0 && (
        <section>
          <h3>Topic chưa bàn</h3>
          <ul className="con-mo">
            {board.untouched.map(({ topic }) => (
              <li key={topic.id}>{topic.title}</li>
            ))}
          </ul>
        </section>
      )}
      {unsorted > 0 && <p>{unsorted} dòng chưa xếp sẽ nằm nguyên văn trong phần Ghi chú khác của recap.</p>}
      {must.length === 0 && board.open.length === 0 && board.untouched.length === 0 && <p>Mọi mục của “{meetingOf(doc).title}” đã chốt.</p>}
      <footer>
        <Button onClick={onClose}>Họp tiếp</Button>
        {recording && <p>Kết thúc thì app cũng dừng ghi âm.</p>}
        <Button look="chinh" disabled={must.length > 0} onClick={() => void finish()}>
          Kết thúc và xem recap
        </Button>
      </footer>
    </Modal>
  );
}
