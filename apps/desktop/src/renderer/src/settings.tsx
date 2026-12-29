import type { AiStatus } from '../../shared/api.ts';
import { sizeText } from './format.ts';
import { api, attempt, backUp, toast, useAi } from './state.ts';
import { Button, Modal } from './ui.tsx';

export function Settings({ onClose }: { onClose: () => void }) {
  const ai = useAi();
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
