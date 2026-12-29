import type { Attachment, MeetingDoc } from '@rere/core';
import { addAttachment, byOrder, list } from '@rere/core';
import { useState } from 'react';
import type { PickedFile } from '../../shared/api.ts';
import { sizeText } from './format.ts';
import type { Edit } from './state.ts';
import { api, attempt, toast } from './state.ts';
import { Button, Icon, IconButton } from './ui.tsx';

export async function openDocument(doc: MeetingDoc, id: string): Promise<void> {
  const problem = await attempt(api.openAttachment(doc.id, id));
  if (problem) toast(problem, 'loi');
}

/** Tài liệu của cuộc họp: tài liệu của topic đang bàn được đưa lên đầu. */
export function documentsOf(doc: MeetingDoc, currentTopicId: string | null): Attachment[] {
  const rows = list(doc, 'attachment').sort(byOrder);
  return [...rows.filter((row) => row.topicId === currentTopicId && currentTopicId), ...rows.filter((row) => row.topicId !== currentTopicId || !currentTopicId)];
}

export function DocumentList({ doc, topicId }: { doc: MeetingDoc; topicId: string | null }) {
  const rows = documentsOf(doc, topicId);
  if (rows.length === 0) return null;
  return (
    <ul className="tai-lieu">
      {rows.map((row) => (
        <li key={row.id}>
          <button type="button" onClick={() => void openDocument(doc, row.id)} title={row.url ?? row.title}>
            <Icon name={row.kind} />
            <span>{row.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Thêm, gắn topic và xóa tài liệu khi soạn cuộc họp. */
export function DocumentEditor({ doc, edit, broken }: { doc: MeetingDoc; edit: Edit; broken: ReadonlySet<string> }) {
  const [link, setLink] = useState('');
  const topics = list(doc, 'topic').sort(byOrder);
  const rows = list(doc, 'attachment').sort(byOrder);

  const addFiles = (files: PickedFile[] | undefined) => {
    if (!files?.length) return;
    edit((ed) => {
      for (const file of files) addAttachment(ed, { topicId: null, kind: 'file', url: null, ...file });
    });
  };
  const addLink = () => {
    const raw = link.trim();
    if (!raw) return;
    const url = /^[a-z][a-z+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    if (!URL.canParse(url) || !/^(https?|mailto):/i.test(url)) {
      toast('Link này không mở được. Hãy dán cả địa chỉ, ví dụ https://...', 'loi');
      return;
    }
    edit((ed) => addAttachment(ed, { topicId: null, kind: 'link', title: linkTitle(url), url, fileKey: null, size: null }));
    setLink('');
  };

  return (
    <section
      className="khung tha-file"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const files = [...event.dataTransfer.files];
        if (files.length > 0) void attempt(api.dropFiles(doc.id, files)).then(addFiles);
      }}
    >
      <h2>Tài liệu để mở khi họp</h2>
      <ul className="tai-lieu soan">
        {rows.map((row) => (
          <li key={row.id} className={broken.has(row.id) ? 'hong' : ''}>
            <button type="button" onClick={() => void openDocument(doc, row.id)} title={row.url ?? row.title}>
              <Icon name={row.kind} />
              <span>{row.title}</span>
              {row.size !== null && <small>{sizeText(row.size)}</small>}
            </button>
            {topics.length > 0 && (
              <select
                aria-label={`Topic dùng ${row.title}`}
                value={row.topicId ?? ''}
                onChange={(event) => edit((ed) => ed.set('attachment', row.id, { topicId: event.target.value || null }))}
              >
                <option value="">Cả buổi họp</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.title}
                  </option>
                ))}
              </select>
            )}
            <IconButton name="close" label={`Bỏ ${row.title}`} onClick={() => edit((ed) => ed.remove('attachment', row.id))} />
          </li>
        ))}
      </ul>
      <form
        className="hang"
        onSubmit={(event) => {
          event.preventDefault();
          addLink();
        }}
      >
        <input type="text" className="o" aria-label="Link" placeholder="Dán link" value={link} onChange={(event) => setLink(event.target.value)} />
        <Button type="submit" small disabled={!link.trim()}>
          Thêm link
        </Button>
      </form>
      <Button small onClick={() => void attempt(api.pickFiles(doc.id)).then(addFiles)}>
        Chọn file, hoặc kéo thả vào đây
      </Button>
    </section>
  );
}

function linkTitle(url: string): string {
  const { hostname, pathname, protocol } = new URL(url);
  if (protocol === 'mailto:') return pathname;
  const last = decodeURIComponent(pathname.split('/').filter(Boolean).at(-1) ?? '');
  const host = hostname.replace(/^www\./, '');
  return last && last.length <= 60 ? `${host}: ${last}` : host;
}
