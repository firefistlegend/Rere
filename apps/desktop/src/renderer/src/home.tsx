import { copyPlan, newMeeting } from '@rere/core';
import type { MeetingSummary } from '../../shared/api.ts';
import { clip, dayText, unsavedMeetings } from './format.ts';
import { Glass } from './glass.tsx';
import { meetingFromFile } from './importer.ts';
import { Level } from './level.tsx';
import { AudioPicker } from './record.tsx';
import { api, attempt, backUp, commit, theClock, toast, useAi, useBackupAt, useMeetings } from './state.ts';
import { Button, Icon, IconButton } from './ui.tsx';

export function Home({ onOpen, onSettings }: { onOpen: (id: string) => void; onSettings: () => void }) {
  const rows = useMeetings();
  const ai = useAi();
  const backupAt = useBackupAt();
  const create = async () => onOpen(await commit(newMeeting(theClock())));

  const fromTemplate = async (id: string) => {
    const doc = await attempt(api.openDoc(id));
    if (!doc) return;
    const next = await commit(copyPlan(doc, theClock(), 'meeting'));
    await attempt(api.copyFiles(id, next));
    onOpen(next);
  };

  const meetings = rows?.filter((row) => row.kind === 'meeting') ?? [];
  const live = meetings.filter((row) => row.startedAt && !row.endedAt);
  const planned = meetings
    .filter((row) => !row.startedAt)
    .sort((a, b) => (a.scheduledFor ?? '9').localeCompare(b.scheduledFor ?? '9') || b.createdAt - a.createdAt);
  const past = meetings.filter((row) => row.endedAt).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  const templates = rows?.filter((row) => row.kind === 'template') ?? [];
  const unsaved = backupAt === undefined ? 0 : unsavedMeetings(past.map((row) => row.endedAt), backupAt, Date.now());
  const row = (summary: MeetingSummary) => <Row key={summary.id} row={summary} onOpen={() => onOpen(summary.id)} />;

  return (
    <main className="nha">
      <header className="nha-dau">
        <h1>Cuộc họp</h1>
        <Glass className="cum">
          <IconButton name="gear" label="Cài đặt" onClick={onSettings} />
          <AudioPicker onPick={(file) => void meetingFromFile(file).then(onOpen)}>Mở file ghi âm</AudioPicker>
          <Button look="chinh" onClick={() => void create()}>
            Cuộc họp mới
          </Button>
        </Glass>
      </header>

      {ai && ai.modelId === null && ai.state === 'off' && meetings.length > 0 && (
        <p className="goi-y">
          Dòng gõ đang được xếp bằng quy tắc, nên nhiều dòng sẽ cần bạn tự xếp.{' '}
          <button type="button" className="chu-link" onClick={onSettings}>
            Bật AI trên máy
          </button>
        </p>
      )}

      {unsaved > 0 && (
        <p className="goi-y">
          {unsaved} cuộc họp chưa được sao lưu. Dữ liệu chỉ nằm trên máy này, mất máy là mất hết.{' '}
          <button type="button" className="chu-link" onClick={() => void backUp()}>
            Sao lưu ra thư mục
          </button>
        </p>
      )}

      {rows && meetings.length === 0 && (
        <section className="mo-dau">
          <h2>Chưa có cuộc họp nào</h2>
          <p>Tạo cuộc họp, ghi outcome cần đạt và dán agenda. Trong buổi họp, app giữ mọi mục trước mắt cho đến khi chốt.</p>
          <ul>
            <li>
              <Level done={0} total={3} large /> Còn mở
            </li>
            <li>
              <Level done={2} total={4} large /> Đang chốt dần
            </li>
            <li>
              <Level done={3} total={3} large /> Chốt hết
            </li>
          </ul>
          <p className="nhat">Mỗi cuộc họp và mỗi topic có một bình nước. Chốt được bao nhiêu mục, nước dâng bấy nhiêu.</p>
        </section>
      )}
      {live.length > 0 && <Group title="Đang họp" live>{live.map(row)}</Group>}
      {planned.length > 0 && <Group title="Đã soạn">{planned.map(row)}</Group>}
      {templates.length > 0 && (
        <Group title="Mẫu">
          {templates.map((template) => (
            <li key={template.id} className="cuoc">
              <span className="binh mau" aria-hidden="true">
                <Icon name="file" />
              </span>
              <button type="button" className="cuoc-mo" onClick={() => onOpen(template.id)}>
                <strong>{template.title || 'Mẫu chưa đặt tên'}</strong>
                <span>{clip(template.outcome, 120)}</span>
              </button>
              <Button small onClick={() => void fromTemplate(template.id)}>
                Tạo cuộc họp từ mẫu
              </Button>
              <Remove row={template} />
            </li>
          ))}
        </Group>
      )}
      {past.length > 0 && <Group title="Đã họp">{past.map(row)}</Group>}
    </main>
  );
}

function Group({ title, live, children }: { title: string; live?: boolean; children: React.ReactNode }) {
  return (
    <section className={`nhom${live ? ' dang-hop' : ''}`}>
      <h2>{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

function Row({ row, onOpen }: { row: MeetingSummary; onOpen: () => void }) {
  const when = row.startedAt ?? (row.scheduledFor ? new Date(row.scheduledFor).getTime() : null);
  return (
    <li className="cuoc">
      <Level done={row.closed} total={row.startedAt ? row.open + row.closed : 0} large />
      <button type="button" className="cuoc-mo" onClick={onOpen}>
        <strong>{row.title || 'Cuộc họp chưa đặt tên'}</strong>
        <span>{row.outcome ? clip(row.outcome, 120) : 'Chưa có outcome'}</span>
      </button>
      <span className="cuoc-so">
        {row.startedAt && (
          <>
            {row.open > 0 && <b className="mo">{row.open} còn mở</b>}
            {row.closed > 0 && <b className="chot">{row.closed} đã chốt</b>}
          </>
        )}
      </span>
      <time>{when ? dayText(when) : 'Chưa đặt giờ'}</time>
      <Remove row={row} />
    </li>
  );
}

function Remove({ row }: { row: MeetingSummary }) {
  const remove = async () => {
    const name = row.title || 'cuộc họp này';
    if (!confirm(`Xóa "${name}"? Toàn bộ ghi chú, recap, bản ghi âm và file đính kèm sẽ bị xóa hẳn, không lấy lại được.`)) return;
    await attempt(api.deleteMeeting(row.id));
    toast(`Đã xóa "${name}"`);
  };
  return <IconButton name="close" label={`Xóa ${row.title || 'cuộc họp'}`} onClick={() => void remove()} />;
}
