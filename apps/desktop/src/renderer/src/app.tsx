import { meetingOf } from '@rere/core';
import { useState } from 'react';
import { Backdrop } from './backdrop.tsx';
import { Home } from './home.tsx';
import { Live } from './live.tsx';
import { Prep } from './prep.tsx';
import { RecapView } from './recap.tsx';
import { Settings } from './settings.tsx';
import { useDoc } from './state.ts';
import { Button, Toasts } from './ui.tsx';

export function App() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  return (
    <>
      <Backdrop />
      {openId ? (
        <Meeting key={openId} id={openId} onBack={() => setOpenId(null)} onOpen={setOpenId} onSettings={() => setSettings(true)} />
      ) : (
        <Home onOpen={setOpenId} onSettings={() => setSettings(true)} />
      )}
      {settings && <Settings onClose={() => setSettings(false)} />}
      <Toasts />
    </>
  );
}

function Meeting(props: { id: string; onBack: () => void; onOpen: (id: string) => void; onSettings: () => void }) {
  const { doc, edit } = useDoc(props.id);
  if (doc === undefined) return null;
  if (doc === null) {
    return (
      <main className="trong">
        <p>Cuộc họp này đã bị xóa.</p>
        <Button onClick={props.onBack}>Về danh sách</Button>
      </main>
    );
  }
  const meeting = meetingOf(doc);
  if (meeting.endedAt) return <RecapView doc={doc} edit={edit} onBack={props.onBack} onOpen={props.onOpen} />;
  if (meeting.startedAt) return <Live doc={doc} edit={edit} onBack={props.onBack} onSettings={props.onSettings} />;
  return <Prep doc={doc} edit={edit} onBack={props.onBack} onOpen={props.onOpen} />;
}
