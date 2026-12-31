import { FINE_SPEECH } from '@rere/ai';
import type { AiStatus, FineStatus, RecordStatus } from '../../shared/api.ts';
import { sizeText } from './format.ts';
import { api, attempt, backUp, toast, useAi, useFine, useRecordStatus } from './state.ts';
import { Button, Modal } from './ui.tsx';

export function Settings({ onClose }: { onClose: () => void }) {
  const ai = useAi();
  const fine = useFine();
  const record = useRecordStatus();
  const restore = async () => {
    const result = await attempt(api.restore());
    if (result) toast(`Đã nhận lại ${result.meetings} cuộc họp`);
  };
  return (
    <Modal title="Cài đặt" onClose={onClose} wide>
      <section>
        <h3>AI trên máy</h3>
        <p>
          AI đọc dòng bạn gõ và xếp vào đúng mục. Model mã nguồn mở được tải một lần từ Docker Hub, sau đó chạy ngay trên máy này:
          miễn phí, không cần mạng, ghi chú không rời khỏi máy.
        </p>
        {ai && <Models ai={ai} />}
      </section>
      <section>
        <h3>Chép lời trong lúc họp</h3>
        <p>Hai bộ đều đi kèm app và chạy ngay trên máy này. Bộ được chọn dùng cho các bản ghi từ lúc này trở đi.</p>
        {record && <QuickModels record={record} />}
      </section>
      <section>
        <h3>Chép kỹ lời thoại</h3>
        <p>
          Trong lúc họp, app chép nhanh để chữ hiện ra ngay. Bật mục này thì ghi xong app nghe lại lần nữa bằng model lớn hơn rồi thay chữ:
          đúng hơn nhiều ở từ tiếng Anh và tên nước ngoài, hơn một chút ở tiếng Việt thường, có viết hoa và dấu hỏi. Tất cả vẫn chạy trên máy này.
        </p>
        {fine && <FineModel fine={fine} />}
      </section>
      <section>
        <h3>Sao lưu</h3>
        <p>Dữ liệu chỉ nằm trên máy này. Bản sao lưu không mã hóa, nên hãy để ở nơi chỉ bạn mở được.</p>
        <div className="hang">
          <Button onClick={() => void backUp()}>Sao lưu ra thư mục</Button>
          <Button onClick={() => void restore()}>Lấy lại từ bản sao lưu</Button>
        </div>
      </section>
    </Modal>
  );
}

const QUICK = [
  { id: 'tinyasr', name: 'TinyASR', tag: 'Đang thử', note: 'Tự viết hoa và chấm câu, đúng hơn ở tên riêng và từ nước ngoài. Chỗ không nghe rõ thì để trống.' },
  { id: 'vietasr', name: 'VietASR', tag: null, note: 'Bộ cũ. Nghe nhanh hơn, không có dấu câu, hay viết sai từ nước ngoài.' },
] as const;

function QuickModels({ record }: { record: RecordStatus }) {
  return (
    <>
      <ul className="model">
        {QUICK.map(({ id, name, tag, note }) => (
          <li key={id} className={record.model === id ? 'dang' : ''}>
            <div>
              <strong>
                {name} {tag && <em>{tag}</em>}
              </strong>
              <span>{note}</span>
              {record.model === id && <small className="chay">Đang dùng</small>}
            </div>
            {record.model !== id && (
              <Button small onClick={() => void attempt(api.recordUse(id))}>
                Dùng {name}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {record.refused && <p className="loi">TinyASR không chạy được trên máy này ({record.refused}), nên app đang dùng VietASR.</p>}
    </>
  );
}

function FineModel({ fine }: { fine: FineStatus }) {
  const on = fine.state !== 'off';
  const loading = fine.state === 'downloading' || fine.state === 'unpacking';
  return (
    <>
      <ul className="model">
        <li className={on ? 'dang' : ''}>
          <div>
            <strong>{FINE_SPEECH.name}</strong>
            <span>Một giờ ghi âm cần nghe lại khoảng 7 đến 15 phút, tùy máy. App tự nhường máy khi bạn ghi cuộc họp khác.</span>
            <small>
              Tải {sizeText(FINE_SPEECH.bytes)}, chiếm {sizeText(FINE_SPEECH.diskBytes)} trên ổ đĩa, cần máy từ {FINE_SPEECH.minRamGb} GB RAM. Giấy phép{' '}
              <a href={FINE_SPEECH.licenseUrl} target="_blank" rel="noreferrer">
                {FINE_SPEECH.license}
              </a>
            </small>
            {fine.state === 'downloading' && (
              <>
                <progress value={fine.receivedBytes / fine.totalBytes} />
                <small>
                  Đã tải {sizeText(fine.receivedBytes)} / {sizeText(fine.totalBytes)}. App vẫn dùng được trong lúc tải.
                </small>
              </>
            )}
            {fine.state === 'unpacking' && (
              <>
                <progress />
                <small>Đang giải nén, mất vài phút.</small>
              </>
            )}
            {fine.state === 'ready' && <small className="chay">Đang bật. Bản ghi mới sẽ được chép kỹ sau khi ghi xong</small>}
          </div>
          {fine.state === 'downloading' ? (
            <Button small onClick={() => void api.finePause()}>
              Tạm dừng
            </Button>
          ) : fine.state === 'ready' || loading ? null : (
            <Button small look="chinh" disabled={!fine.enoughRam} onClick={() => void attempt(api.fineUse(true))}>
              {!fine.enoughRam ? 'Máy thiếu RAM' : fine.installed ? 'Bật' : 'Tải và bật'}
            </Button>
          )}
        </li>
      </ul>
      {fine.message && <p className="loi">{fine.message}</p>}
      {on && (
        <div className="hang">
          <Button small onClick={() => void attempt(api.fineUse(false))}>
            Tắt chép kỹ
          </Button>
        </div>
      )}
    </>
  );
}

function Models({ ai }: { ai: AiStatus }) {
  const own = ai.modelId !== null && !ai.models.some((model) => model.id === ai.modelId);
  const done = ai.totalBytes ? ai.receivedBytes / ai.totalBytes : 0;
  const state = (active: boolean): string => {
    if (!active) return '';
    if (ai.state === 'ready') return ai.device === 'cpu' ? 'Đang chạy bằng CPU' : `Đang chạy bằng GPU (${ai.device})`;
    if (ai.state === 'loading') return 'Đang mở model, có thể mất nửa phút';
    return '';
  };
  return (
    <>
      <ul className="model">
        {ai.models.map((model) => {
          const active = ai.modelId === model.id;
          const downloading = active && ai.state === 'downloading';
          const small = ai.ramGb + 1 < model.minRamGb;
          return (
            <li key={model.id} className={active ? 'dang' : ''}>
              <div>
                <strong>
                  {model.name} {model.recommended && <em>Hợp với máy này</em>}
                </strong>
                <span>{model.note}</span>
                <small>
                  Tải {sizeText(model.bytes)}, cần máy từ {model.minRamGb} GB RAM. Giấy phép{' '}
                  <a href={model.licenseUrl} target="_blank" rel="noreferrer">
                    {model.license}
                  </a>
                </small>
                {downloading && (
                  <>
                    <progress value={done} />
                    <small>
                      Đã tải {sizeText(ai.receivedBytes)} / {sizeText(ai.totalBytes)}. App vẫn dùng được trong lúc tải.
                    </small>
                  </>
                )}
                {state(active) && <small className="chay">{state(active)}</small>}
              </div>
              {downloading ? (
                <Button small onClick={() => void api.aiPause()}>
                  Tạm dừng
                </Button>
              ) : active && (ai.state === 'ready' || ai.state === 'loading') ? null : (
                <Button small look={model.recommended ? 'chinh' : 'vien'} disabled={small} onClick={() => void attempt(api.aiUse(model.id))}>
                  {small ? 'Máy thiếu RAM' : model.installed ? 'Dùng' : 'Tải và dùng'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {ai.message && <p className="loi">{ai.message}</p>}
      {own && <p className="nhat">Đang dùng file model của bạn: {ai.modelId}. {state(true)}</p>}
      <div className="hang">
        <Button small onClick={() => void attempt(api.aiPickFile())}>
          Dùng file GGUF có sẵn
        </Button>
        {ai.modelId !== null && (
          <Button small onClick={() => void api.aiUse(null)}>
            Tắt AI
          </Button>
        )}
      </div>
    </>
  );
}
