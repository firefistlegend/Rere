import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { Bar } from './bar.tsx';
import { boot } from './state.ts';

const query = new URLSearchParams(location.search);
const barMeeting = query.get('bar');
// Cửa sổ này đã là tấm kính của hệ điều hành, nên phần nền của app phải trong suốt.
if (query.get('kinh') === 'may') document.documentElement.classList.add('kinh-may');
void boot().then(() => createRoot(document.getElementById('root')!).render(barMeeting ? <Bar id={barMeeting} /> : <App />));
