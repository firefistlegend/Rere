import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { Bar } from './bar.tsx';
import { boot } from './state.ts';

const barMeeting = new URLSearchParams(location.search).get('bar');
void boot().then(() => createRoot(document.getElementById('root')!).render(barMeeting ? <Bar id={barMeeting} /> : <App />));
