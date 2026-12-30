import type { Heard } from '@rere/ai';
import { unrecorded } from '@rere/ai';
import type { Clip, MeetingDoc, Note, Recording, Segment } from '@rere/core';
import {
  acceptSegment, clipOfNote, clipOfSegment, dismissSegment, get, meetingOf, recordingsOf, restoreSegment, saidIn, segmentsOf, setMeeting,
} from '@rere/core';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { clip as shorten, clockText, dayText, sizeText } from './format.ts';
import { readInto, useReading } from './importer.ts';
import { SoundWave } from './level.tsx';
import { togglePlaying, usePlaying } from './player.ts';
import { microphones, startRecording, stopRecording, useRecorder } from './recorder.ts';
import type { Edit } from './state.ts';
import { api, attempt, toast, useFine, useNow, useRecordStatus } from './state.ts';
import { Button, IconButton, Modal, TextBox } from './ui.tsx';

const HEARD_LABEL: Record<Heard['kind'], string> = { de_nghi_chot: 'Nghe như đã quyết', cau_hoi: 'Câu hỏi', van_de: 'Vấn đề', next_step: 'Việc cần làm' };
const BYTES_PER_MS = 32;

/** Nút ở đầu màn hình họp. Đang ghi thì luôn thấy được đang ghi bao lâu và micro có nghe thấy gì không. */
export function RecordControl({ doc, edit }: { doc: MeetingDoc; edit: Edit }) {
  const recorder = useRecorder();
  const status = useRecordStatus();
  const [asking, setAsking] = useState(false);
  const mine = recorder.meetingId === doc.id;
  if (mine) {
    return (
      <div className="dang-ghi" role="group" aria-label="Đang ghi âm">
        <span className="cham" aria-hidden="true" />
        <LiveTime doc={doc} id={status?.live?.id ?? null} />
        <SoundWave level={recorder.level} />
        <Button small onClick={() => void attempt(stopRecording())}>
          Dừng ghi
        </Button>
      </div>
    );
  }
  const other = !!status?.live;
  return (
    <>
      <Button disabled={other || recorder.opening} title={other ? 'Một cuộc họp khác đang ghi âm' : undefined} onClick={() => setAsking(true)}>
        <span className="cham tat" aria-hidden="true" />
        Ghi âm
      </Button>
      {asking && <RecordDialog doc={doc} edit={edit} onClose={() => setAsking(false)} />}
    </>
  );
}

function LiveTime({ doc, id }: { doc: MeetingDoc; id: string | null }) {
  const now = useNow(1000);
  const entry = get(doc, 'recording', id);
  return <strong className="gio-ghi">{clockText(entry ? Math.max(0, now - entry.startedAt) : 0)}</strong>;
}

/** Hỏi trước mỗi lần ghi: thu tiếng gì, và mọi người đã đồng ý chưa. */
function RecordDialog({ doc, edit, onClose }: { doc: MeetingDoc; edit: Edit; onClose: () => void }) {
  const agreedBefore = !!meetingOf(doc).recordConsentAt;
  const [agreed, setAgreed] = useState(agreedBefore);
  const [system, setSystem] = useState(false);
  const [micId, setMicId] = useState('');
  const [mics, setMics] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const load = () => void microphones().then(setMics, () => {});
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  const start = async () => {
    if (!agreedBefore) edit((ed) => setMeeting(ed, { recordConsentAt: Date.now() }));
    if (await startRecording(doc.id, { micId: micId || null, system })) onClose();
  };
  return (
    <Modal title="Ghi âm cuộc họp" onClose={onClose}>
      <fieldset>
        <legend>Thu tiếng từ đâu?</legend>
        <label className="chon">
          <input type="radio" name="nguon" checked={!system} onChange={() => setSystem(false)} />
          <span>
            Micro
            <small>Mọi người ngồi cùng phòng</small>
          </span>
        </label>
        <label className="chon">
          <input type="radio" name="nguon" checked={system} onChange={() => setSystem(true)} />
          <span>
            Micro và âm thanh của máy
            <small>Họp online qua Zoom, Teams, Meet</small>
          </span>
        </label>
      </fieldset>
      <label className="dong">
        Micro
        <select value={micId} onChange={(event) => setMicId(event.target.value)}>
          <option value="">Micro mặc định của máy</option>
          {mics.map((mic) => (
            <option key={mic.id} value={mic.id}>
              {mic.name}
            </option>
          ))}
        </select>
      </label>
      <label className="chon">
        <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        <span>
          Mọi người trong cuộc họp đã đồng ý cho ghi âm
          <small>Ví dụ: “Em xin phép ghi âm để làm recap. Bản ghi chỉ nằm trên máy em, mọi người đồng ý không ạ?”</small>
        </span>
      </label>
      <footer>
        <p>Âm thanh và lời thoại chỉ nằm trên máy này. Mỗi giờ ghi tốn khoảng 115 MB.</p>
        <Button look="chinh" disabled={!agreed} onClick={() => void start()}>
          Bắt đầu ghi
        </Button>
      </footer>
    </Modal>
  );
}

/** Khối bên phải lúc họp: chứng tỏ app đang nghe, và những điều nghe thấy mà chưa ai ghi. */
export function LivePanel({ doc, edit }: { doc: MeetingDoc; edit: Edit }) {
  const recorder = useRecorder();
  const status = useRecordStatus();
  const [reading, setReading] = useState(false);
  const recordings = recordingsOf(doc);
  if (recordings.length === 0) return null;
  const live = recorder.meetingId === doc.id;
  const last = segmentsOf(doc).slice(-2);
  // Đang ghi thì lời thoại nằm trên cùng, để liếc qua là biết app có nghe thấy không.
  return (
    <>
      {!live && <HeardList doc={doc} edit={edit} />}
      <section>
        <h2>Lời thoại</h2>
        {live && recorder.quiet && <p className="loi">Micro chưa nghe thấy tiếng gì. Kiểm tra micro có bị tắt hoặc chọn nhầm không.</p>}
        {status?.engine === 'error' && <p className="loi">{status.message}</p>}
        <ul className="vua-nghe" aria-live="off">
          {last.map((segment) => (
            <li key={segment.id}>{saidIn(doc, segment)}</li>
          ))}
        </ul>
        {last.length === 0 && <p className="nhat">{live ? 'Đang nghe. Lời nói sẽ hiện ở đây sau vài giây.' : 'Chưa nghe được câu nào.'}</p>}
        <Hearing doc={doc} />
        {last.length > 0 && (
          <button type="button" className="chu-link" onClick={() => setReading(true)}>
            Xem toàn bộ lời thoại
          </button>
        )}
      </section>
      {live && <HeardList doc={doc} edit={edit} newestFirst />}
      {reading && <Transcript doc={doc} edit={edit} onClose={() => setReading(false)} />}
    </>
  );
}

const SHOWN = 6;

export function HeardList({ doc, edit, newestFirst = false }: { doc: MeetingDoc; edit: Edit; newestFirst?: boolean }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => unrecorded(doc, new Date()), [doc]);
  if (rows.length === 0) return null;
  const ordered = newestFirst ? rows.toReversed() : rows;
  return (
    <section>
      <h2>
        Nghe thấy, chưa ghi <b>{rows.length}</b>
      </h2>
      <ul className="nghe-ds">
        {(all ? ordered : ordered.slice(0, SHOWN)).map((entry) => (
          <HeardCard key={entry.segment.id} doc={doc} edit={edit} entry={entry} />
        ))}
      </ul>
      {!all && rows.length > SHOWN && (
        <button type="button" className="chu-link" onClick={() => setAll(true)}>
          Xem thêm {rows.length - SHOWN} câu
        </button>
      )}
    </section>
  );
}

function HeardCard({ doc, edit, entry: { segment, kind, text: said } }: { doc: MeetingDoc; edit: Edit; entry: Heard }) {
  const [edited, setText] = useState<string | null>(null);
  const text = edited ?? said;
  const skip = () => {
    edit((ed) => dismissSegment(ed, segment.id));
    toast(`Đã bỏ “${shorten(said, 40)}”`, 'thuong', { label: 'Lấy lại', run: () => edit((ed) => restoreSegment(ed, segment.id)) });
  };
  return (
    <li className="nghe">
      <header>
        <span className={`nhan-nghe loai-${kind}`}>{HEARD_LABEL[kind]}</span>
        <PlayButton doc={doc} clip={clipOfSegment(doc, segment)} label={`Nghe lại lúc ${timeOf(doc, segment)}`}>
          {timeOf(doc, segment)}
        </PlayButton>
      </header>
      <TextBox label="Câu nghe được, sửa được trước khi ghi" value={text} onSave={setText} />
      <footer>
        <Button small onClick={() => edit((ed) => acceptSegment(ed, segment.id, text, kind))}>
          Ghi vào
        </Button>
        <Button small look="nhe" onClick={skip}>
          Bỏ
        </Button>
      </footer>
    </li>
  );
}

export function PlayButton({ doc, clip, label, children }: { doc: MeetingDoc; clip: Clip | null; label: string; children?: ReactNode }) {
  const playing = usePlaying(clip);
  if (!clip) return children ? <span className="nhat">{children}</span> : null;
  return (
    <button type="button" className={`nghe-lai${playing ? ' dang' : ''}`} aria-label={playing ? 'Dừng phát' : label} title={playing ? 'Dừng phát' : label} onClick={() => togglePlaying(doc.id, clip)}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={playing ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M4.500 3v10l8-5z'} />
      </svg>
      {children}
    </button>
  );
}

/** Nghe lại quãng ngay trước lúc gõ dòng này. */
export function NoteAudio({ doc, note }: { doc: MeetingDoc; note: Note }) {
  const clip = clipOfNote(doc, note);
  return clip && <PlayButton doc={doc} clip={clip} label="Nghe lại đoạn này" />;
}

/** Giờ trong ngày với bản ghi trực tiếp; mốc trong file với file đưa vào, vì giờ của file chỉ là ước lượng. */
function timeOf(doc: MeetingDoc, segment: Segment): string {
  const recording = get(doc, 'recording', segment.recordingId);
  if (!recording || recording.source === 'file') return clockText(segment.startMs);
  const date = new Date(recording.startedAt + segment.startMs);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function Hearing({ doc }: { doc: MeetingDoc }) {
  const status = useRecordStatus();
  const fine = useFine();
  const waiting = recordingsOf(doc).filter((entry) => entry.durationMs !== null && !entry.heardAt && entry.fileKey);
  if (waiting.length === 0 || status?.engine === 'error') {
    const next = recordingsOf(doc).filter((entry) => entry.fine === 'cho' && entry.fileKey);
    if (next.length === 0 || fine?.state !== 'ready') return null;
    const length = next.reduce((sum, entry) => sum + entry.durationMs!, 0);
    const done = next.reduce((sum, entry) => sum + Math.min(fine.doneMs[entry.id] ?? 0, entry.durationMs!), 0);
    return (
      <p className="tien-do">
        Đang chép kỹ
        <progress max={1} value={length > 0 ? done / length : 0} />
      </p>
    );
  }
  const total = waiting.reduce((sum, entry) => sum + entry.durationMs!, 0);
  const heard = waiting.reduce((sum, entry) => sum + Math.min(status?.heardMs[entry.id] ?? 0, entry.durationMs!), 0);
  return (
    <p className="tien-do">
      Đang chép lời
      <progress max={1} value={total > 0 ? heard / total : 0} />
    </p>
  );
}

function Transcript({ doc, edit, onClose }: { doc: MeetingDoc; edit: Edit; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const fine = useFine();
  const segments = segmentsOf(doc);
  const wanted = search.trim().toLocaleLowerCase('vi');
  const rows = wanted ? segments.filter((segment) => segment.text.toLocaleLowerCase('vi').includes(wanted)) : segments;
  return (
    <Modal title="Lời thoại" onClose={onClose} wide>
      <p className="nhat">Máy tự chép nên có thể sai chữ, nhất là tên riêng và tiếng Anh. Nghe lại trước khi dựa vào một câu quan trọng.</p>
      {fine?.state === 'off' && fine.enoughRam && (
        <p className="nhat">
          Muốn đúng hơn với tiếng Anh và tên riêng?{' '}
          <button type="button" className="chu-link" onClick={() => void attempt(api.fineUse(true)).then(() => !fine.installed && toast('Đang tải bộ chép kỹ. Xem tiến độ trong Cài đặt'))}>
            {fine.installed ? 'Bật chép kỹ' : `Bật chép kỹ, tải ${sizeText(fine.totalBytes)}`}
          </button>
        </p>
      )}
      <input type="search" className="o" aria-label="Tìm trong lời thoại" placeholder="Tìm trong lời thoại" value={search} onChange={(event) => setSearch(event.target.value)} />
      <ul className="loi-thoai">
        {rows.map((segment) => (
          <li key={segment.id}>
            <PlayButton doc={doc} clip={clipOfSegment(doc, segment)} label={`Nghe từ ${timeOf(doc, segment)}`}>
              {timeOf(doc, segment)}
            </PlayButton>
            <p>{saidIn(doc, segment)}</p>
            {segment.review === 'nhan' ? (
              <small>Đã ghi</small>
            ) : (
              <Button small look="nhe" onClick={() => edit((ed) => acceptSegment(ed, segment.id, saidIn(doc, segment)))}>
                Ghi vào
              </Button>
            )}
          </li>
        ))}
        {rows.length === 0 && <li className="nhat">Không có câu nào khớp.</li>}
      </ul>
    </Modal>
  );
}

/** Danh sách bản ghi của cuộc họp, dùng khi soạn và ở recap. */
export function RecordingBox({ doc, edit }: { doc: MeetingDoc; edit: Edit }) {
  const status = useRecordStatus();
  const reading = useReading(doc.id);
  const [transcript, setTranscript] = useState(false);
  const recordings = recordingsOf(doc);
  const said = segmentsOf(doc).length;
  return (
    <section className="khung ban-ghi">
      <h2>Ghi âm</h2>
      {recordings.length === 0 && !reading && <p className="nhat">Có sẵn file ghi âm, ví dụ ghi bằng điện thoại, thì thêm vào đây để chép lời và đối chiếu.</p>}
      <ul>
        {recordings.map((entry) => (
          <RecordingRow key={entry.id} doc={doc} entry={entry} />
        ))}
      </ul>
      {reading && (
        <p className="tien-do">
          Đang đọc “{shorten(reading.name, 28)}”
          <progress max={1} value={reading.done} />
        </p>
      )}
      <Hearing doc={doc} />
      {status?.engine === 'error' && recordings.length > 0 && <p className="loi">{status.message}</p>}
      <div className="hang">
        <AudioPicker disabled={!!reading} onPick={(file) => void readInto(doc.id, file)}>
          Thêm file ghi âm
        </AudioPicker>
        {said > 0 && <Button onClick={() => setTranscript(true)}>Xem lời thoại</Button>}
      </div>
      {transcript && <Transcript doc={doc} edit={edit} onClose={() => setTranscript(false)} />}
    </section>
  );
}

function RecordingRow({ doc, entry }: { doc: MeetingDoc; entry: Recording }) {
  const fine = useFine();
  const name = entry.source === 'file' ? entry.title : dayText(entry.startedAt);
  const length = entry.durationMs;
  const remove = async () => {
    const both = !entry.fileKey;
    const question = both
      ? `Xóa hẳn lời thoại của “${name}”? Ghi chú và recap vẫn được giữ.`
      : `Xóa âm thanh của “${name}”? Lời thoại, ghi chú và recap vẫn được giữ, nhưng không nghe lại được nữa.`;
    if (confirm(question)) await attempt(api.removeRecording(doc.id, entry.id, both));
  };
  return (
    <li>
      <PlayButton doc={doc} clip={entry.fileKey && length !== 0 ? { recordingId: entry.id, startMs: 0, endMs: null } : null} label={`Nghe “${name}”`} />
      <span>
        {name}
        <small>
          {length === null ? 'Đang ghi' : `${clockText(length)}, ${entry.fileKey ? sizeText(length * BYTES_PER_MS) : 'đã xóa âm thanh'}${entry.fine === 'xong' ? ', đã chép kỹ' : ''}`}
        </small>
      </span>
      {fine?.state === 'ready' && entry.heardAt && entry.fileKey && !entry.fine && (
        <Button small onClick={() => void attempt(api.fineRun(doc.id, entry.id))}>
          Chép kỹ
        </Button>
      )}
      {length !== null && <IconButton name="close" label={entry.fileKey ? `Xóa âm thanh của ${name}` : `Xóa lời thoại của ${name}`} onClick={() => void remove()} />}
    </li>
  );
}

/** Nút chọn một file âm thanh. File video cũng được, app chỉ lấy phần tiếng. */
export function AudioPicker({ children, disabled, onPick }: { children: ReactNode; disabled?: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input} type="file" hidden aria-label="Chọn file ghi âm" accept="audio/*,video/mp4,video/quicktime,video/webm,.m4a,.mp3,.wav,.ogg,.opus,.flac,.aac,.mp4,.mov,.webm,.mkv"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onPick(file);
        }}
      />
    </>
  );
}
