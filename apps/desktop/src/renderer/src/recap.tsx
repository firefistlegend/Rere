import type { CarryRow, MeetingDoc, RecapLine } from '@rere/core';
import { boardOf, buildRecap, byAt, carryRows, copyPlan, list, meetingOf, nextMeeting, setMeeting } from '@rere/core';
import { useState } from 'react';
import { Glass } from './glass.tsx';
import { Level } from './level.tsx';
import { HeardList, RecordingBox } from './record.tsx';
import { NextStepLine } from './step.tsx';
import type { Edit } from './state.ts';
import { api, attempt, commit, theClock, toast } from './state.ts';
import { Button, IconButton, Modal, TextBox } from './ui.tsx';

export function RecapView(props: { doc: MeetingDoc; edit: Edit; onBack: () => void; onOpen: (id: string) => void }) {
  const { doc, edit, onBack, onOpen } = props;
  const [carrying, setCarrying] = useState(false);
  const recap = buildRecap(doc, new Date());
  const board = boardOf(doc);
  const steps = list(doc, 'nextStep').sort(byAt);

  // Rời ô đang sửa trước, để bản chép ra có cả câu vừa gõ.
  const settle = async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    await new Promise((resolve) => setTimeout(resolve, 50));
  };
  const copy = async () => {
    await settle();
    await attempt(api.copyRecap(doc.id).then(() => toast('Đã copy recap, dán vào chat hoặc email được ngay')));
  };
  const save = async (format: 'docx' | 'pdf') => {
    await settle();
    const path = await attempt(api.exportRecap(doc.id, format));
    if (path) toast(`Đã lưu ${path}`);
  };
  const template = async () => {
    const id = await commit(copyPlan(doc, theClock(), 'template'));
    await attempt(api.copyFiles(doc.id, id));
    toast('Đã lưu agenda thành mẫu');
  };

  return (
    <main className="recap">
      <header className="thanh">
        <Glass className="cum">
          <IconButton name="back" label="Về danh sách" onClick={onBack} />
          <span className="thanh-ten">Recap</span>
        </Glass>
        <Glass className="cum">
          <Button onClick={() => void template()}>Lưu thành mẫu</Button>
          <Button onClick={() => void save('docx')}>Lưu Word</Button>
          <Button onClick={() => void save('pdf')}>Lưu PDF</Button>
          <Button look="chinh" onClick={() => void copy()}>
            Copy recap
          </Button>
        </Glass>
      </header>

      <div className="recap-hai">
        <article className="to">
          <h1>{recap.title}</h1>
          {recap.facts.map((fact) => (
            <p key={fact} className="nhat">
              {fact}
            </p>
          ))}
          <p className="to-outcome">
            <span>Outcome</span>
            {recap.outcome}
          </p>
          <p className={`ket-qua${board.open.length + board.untouched.length > 0 ? ' chua' : ''}`}>
            <Level done={board.all.length - board.open.length} total={board.all.length + board.untouched.length} />
            {recap.result}
          </p>
          {recap.sections.map((section) => (
            <section key={section.key} className={`phan ${section.key}`}>
              <h2>{section.title}</h2>
              <ul>
                {section.lines.map((line) => (
                  <Line key={line.key} line={line} edit={edit} />
                ))}
              </ul>
            </section>
          ))}
          <section className="phan">
            <h2>Ghi chú thêm</h2>
            <TextBox
              label="Ghi chú thêm" placeholder="Điều muốn nhắn thêm cho người nhận recap" value={meetingOf(doc).recapNote}
              onSave={(recapNote) => edit((ed) => setMeeting(ed, { recapNote }))}
            />
          </section>
        </article>

        <aside className="recap-ben">
          <HeardList doc={doc} edit={edit} />
          <section className="khung">
            <h2>Next step</h2>
            {steps.length === 0 && <p className="nhat">Buổi này không giao việc nào.</p>}
            {steps.map((step) => (
              <NextStepLine key={step.id} doc={doc} edit={edit} step={step} />
            ))}
          </section>
          <RecordingBox doc={doc} edit={edit} />
          <section className="khung">
            <h2>Buổi tiếp theo</h2>
            <p>Mục chưa chốt và next step chưa xong được đưa sang buổi sau.</p>
            <Button look="chinh" onClick={() => setCarrying(true)}>
              Tạo buổi tiếp theo
            </Button>
          </section>
        </aside>
      </div>

      {carrying && <CarryDialog doc={doc} onClose={() => setCarrying(false)} onOpen={onOpen} />}
    </main>
  );
}

function Line({ line, edit }: { line: RecapLine; edit: Edit }) {
  const save = (text: string) =>
    edit((ed) => {
      // Xóa trắng nghĩa là lấy lại câu gốc của app.
      ed.set('recapEdit', line.key, { text: text.trim() });
    });
  return (
    <li>
      <TextBox label="Dòng recap" className="chu" value={line.text} onSave={save} />
      {line.edited && (
        <button type="button" className="chu-link" onClick={() => save('')}>
          Lấy lại câu gốc
        </button>
      )}
    </li>
  );
}

const CARRY_LABEL: Record<CarryRow['kind'], string> = { item: 'Mục còn mở', nextStep: 'Next step', topic: 'Topic chưa bàn' };

function CarryDialog({ doc, onClose, onOpen }: { doc: MeetingDoc; onClose: () => void; onOpen: (id: string) => void }) {
  const today = new Date();
  const rows = carryRows(doc, today);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const keep = new Set(rows.map((row) => row.id).filter((id) => !dropped.has(id)));
  const create = async () => {
    const id = await attempt(commit(nextMeeting(doc, theClock(), keep, today)));
    if (id) onOpen(id);
  };
  return (
    <Modal title="Tạo buổi tiếp theo" onClose={onClose} wide>
      {rows.length === 0 ? (
        <p>Không còn việc dở dang. Buổi mới sẽ giữ tên, context và người dự.</p>
      ) : (
        <ul className="mang-sang">
          {rows.map((row) => (
            <li key={row.id}>
              <label className="chon">
                <input
                  type="checkbox" checked={!dropped.has(row.id)}
                  onChange={(event) => {
                    const next = new Set(dropped);
                    if (event.target.checked) next.delete(row.id);
                    else next.add(row.id);
                    setDropped(next);
                  }}
                />
                <span>
                  {row.text}
                  <small>{[CARRY_LABEL[row.kind], row.kind === 'nextStep' ? '' : row.note].filter(Boolean).join('. ')}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <footer>
        <p>{rows.length > 0 && `Mang sang ${keep.size}/${rows.length} dòng.`}</p>
        <Button look="chinh" onClick={() => void create()}>
          Tạo cuộc họp
        </Button>
      </footer>
    </Modal>
  );
}
