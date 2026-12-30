import { boardOf, get, list, meetingOf, timingOf } from '@rere/core';
import { useEffect, useRef, useState } from 'react';
import { Backdrop } from './backdrop.tsx';
import { documentsOf, openDocument } from './docs.tsx';
import { clip, clockText } from './format.ts';
import { Level } from './level.tsx';
import { NoteInput, TimeLeft } from './live.tsx';
import { api, useDoc, useNow, useRecordStatus } from './state.ts';
import { Button, Icon, IconButton, Toasts } from './ui.tsx';

type Panel = 'mo' | 'tai-lieu' | null;

/** Thanh nhỏ luôn nằm trên cùng, dùng khi đang trình chiếu. */
export function Bar({ id }: { id: string }) {
  const { doc, edit } = useDoc(id);
  const now = useNow(1000);
  const live = useRecordStatus()?.live;
  const [panel, setPanel] = useState<Panel>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => api.onFocusInput(() => input.current?.focus()), []);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => entry && void api.resizeBar(entry.borderBoxSize[0]!.blockSize));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [!doc]);

  const over = doc === null || (doc && meetingOf(doc).endedAt);
  useEffect(() => {
    if (over) void api.hideBar();
  }, [over]);
  if (!doc || over) return null;

  const meeting = meetingOf(doc);
  const board = boardOf(doc);
  const timing = timingOf(doc, now);
  const topic = get(doc, 'topic', meeting.currentTopicId);
  const documents = documentsOf(doc, meeting.currentTopicId);
  const recording = live?.meetingId === doc.id ? get(doc, 'recording', live.id) : null;
  const focused = board.open.find((view) => view.item.id === focusId) ?? null;
  const last = list(doc, 'note').reduce<{ text: string; at: string; status: string } | null>((max, note) => (!max || note.at > max.at ? note : max), null);
  const toggle = (next: Panel) => setPanel(panel === next ? null : next);

  return (
    <main className="noi" ref={box}>
      <Backdrop />
      <header className="keo">
        <strong title={meeting.outcome}>{meeting.outcome}</strong>
        <TimeLeft timing={timing} />
        <IconButton name="close" label="Đóng thanh nổi, về cửa sổ chính" onClick={() => void api.hideBar()} />
      </header>
      <NoteInput edit={edit} input={input} focused={focused} onClear={() => setFocusId(null)} />
      <div className="noi-nut">
        <Button small aria-expanded={panel === 'mo'} className={board.open.length ? 'con' : ''} onClick={() => toggle('mo')}>
          <Level done={board.all.length - board.open.length} total={board.all.length} />
          {board.open.length} mục mở
        </Button>
        {documents.length > 0 && (
          <Button small aria-expanded={panel === 'tai-lieu'} onClick={() => toggle('tai-lieu')}>
            {documents.length} tài liệu
          </Button>
        )}
        {recording && (
          <button type="button" className="noi-ghi" title="Bấm để dừng ghi âm" aria-label="Đang ghi âm, bấm để dừng" onClick={() => void api.recordStop()}>
            <span className="cham" aria-hidden="true" />
            {clockText(Math.max(0, now - recording.startedAt))}
          </button>
        )}
        <span className="nhat">{last ? `Vừa ghi: ${clip(last.text, 44)}` : (topic?.title ?? 'Phát sinh')}</span>
      </div>
      {panel === 'mo' && (
        <ul className="noi-ds">
          {board.open.map((view) => (
            <li key={view.item.id}>
              <button
                type="button"
                onClick={() => {
                  setFocusId(view.item.id);
                  setPanel(null);
                  input.current?.focus();
                }}
              >
                {view.item.text}
              </button>
            </li>
          ))}
          {board.open.length === 0 && <li className="nhat">Không còn mục nào mở.</li>}
        </ul>
      )}
      {panel === 'tai-lieu' && (
        <ul className="noi-ds">
          {documents.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => void openDocument(doc, row.id)}>
                <Icon name={row.kind} /> {row.title}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Toasts />
    </main>
  );
}
