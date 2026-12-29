import type { ClassifyInput } from '@rere/ai';
import { complete, inputFor } from '@rere/ai';
import type { MeetingDoc, Note, NoteKind } from '@rere/core';
import { addPerson, boardOf, get, NOTE_KINDS, readLine, removeNote, sortNote, list } from '@rere/core';
import { useState } from 'react';
import { clip, KIND_LABEL } from './format.ts';
import { NoteAudio } from './record.tsx';
import type { Edit } from './state.ts';
import { toast } from './state.ts';
import { Button, IconButton } from './ui.tsx';

/** Một dòng đã gõ, kèm cách app hiểu nó. Bấm vào nhãn để sửa. */
export function NoteRow({ doc, edit, note, expanded = false }: { doc: MeetingDoc; edit: Edit; note: Note; expanded?: boolean }) {
  const [open, setOpen] = useState(false);
  const item = get(doc, 'item', note.itemId);
  const unsure = note.status === 'unsure';
  const created = item?.noteId === note.id;
  const label =
    note.status === 'pending'
      ? 'Đang xếp…'
      : unsure
        ? 'Cần xếp'
        : `${KIND_LABEL[note.kind ?? 'ghi_chu']}${item && !created ? `: ${clip(item.text, 42)}` : ''}`;
  return (
    <li className={`ghi ${note.status}`}>
      <p>{note.text}</p>
      <NoteAudio doc={doc} note={note} />
      {!expanded && (
      <button type="button" className={`nhan loai-${unsure ? 'can' : (note.kind ?? 'cho')}`} aria-expanded={open || expanded} title="Bấm để sửa cách xếp" onClick={() => setOpen(!open)}>
        {label}
      </button>
      )}
      {(open || expanded) && <Sorter doc={doc} edit={edit} note={note} onDone={() => setOpen(false)} />}
      <UnknownName doc={doc} edit={edit} note={note} />
    </li>
  );
}

function Sorter({ doc, edit, note, onDone }: { doc: MeetingDoc; edit: Edit; note: Note; onDone: () => void }) {
  const items = boardOf(doc).all.filter((view) => view.status !== 'da_chot' && view.item.noteId !== note.id);
  const sort = (kind: NoteKind, itemId: string) => {
    const today = new Date();
    edit((ed) => {
      const input: ClassifyInput | null = inputFor(ed.doc, note.id, today);
      if (input) sortNote(ed, note.id, complete(input, kind, itemId, today), 'user', today);
    });
    onDone();
  };
  const current = get(doc, 'item', note.itemId);
  const linked = current && current.noteId !== note.id ? current.id : '';
  return (
    <div className="xep">
      {(['cau_tra_loi', 'next_step', 'de_nghi_chot'] as const).map((kind) => (
        <select
          key={kind} aria-label={`${KIND_LABEL[kind]} cho mục nào`} value={note.kind === kind && note.status === 'sorted' ? linked : ''}
          disabled={items.length === 0 && kind !== 'next_step'} onChange={(event) => event.target.value && sort(kind, event.target.value)}
        >
          <option value="">{KIND_LABEL[kind]} cho…</option>
          {kind === 'next_step' && <option value="moi">Việc riêng, không thuộc mục nào</option>}
          {items.map((view) => (
            <option key={view.item.id} value={view.item.id}>
              {clip(view.item.text, 70)}
            </option>
          ))}
        </select>
      ))}
      {NOTE_KINDS.filter((kind) => kind === 'cau_hoi' || kind === 'van_de' || kind === 'ghi_chu').map((kind) => (
        <Button key={kind} small aria-pressed={note.kind === kind && note.status === 'sorted'} onClick={() => sort(kind, 'moi')}>
          {KIND_LABEL[kind]}
        </Button>
      ))}
      <IconButton
        name="close" label="Xóa dòng này"
        onClick={() => {
          edit((ed) => removeNote(ed, note.id));
          onDone();
        }}
      />
    </div>
  );
}

/** Dòng nhắc tới người chưa có trong danh sách: thêm bằng một lần bấm rồi đọc lại dòng đó. */
function UnknownName({ doc, edit, note }: { doc: MeetingDoc; edit: Edit; note: Note }) {
  const name = readLine(note.text, list(doc, 'person'), new Date()).unknownName;
  if (!name || note.status === 'pending') return null;
  const add = () => {
    const today = new Date();
    edit((ed) => {
      addPerson(ed, name);
      const input = inputFor(ed.doc, note.id, today);
      if (input && note.status === 'sorted' && note.kind) {
        const created = get(ed.doc, 'item', note.itemId)?.noteId === note.id;
        sortNote(ed, note.id, complete(input, note.kind, created ? 'moi' : (note.itemId ?? 'moi'), today), 'user', today);
      }
    });
    toast(`Đã thêm ${name} vào cuộc họp`);
  };
  return (
    <button type="button" className="chu-link them-nguoi" onClick={add}>
      Thêm {name} vào cuộc họp
    </button>
  );
}
