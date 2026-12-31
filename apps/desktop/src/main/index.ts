import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Change } from '@rere/core';
import { buildRecap, Clock, get, isoDate, list, meetingOf, recapHtml, recapText } from '@rere/core';
import type { BrowserWindowConstructorOptions, IpcMainInvokeEvent } from 'electron';
import {
  app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, nativeTheme, powerSaveBlocker, protocol, screen, session, shell, systemPreferences,
} from 'electron';
import type { BackupResult, RereApi } from '../shared/api.ts';
import { Ai } from './ai.ts';
import { recapDocx, recapPdf } from './export.ts';
import { FileStore } from './files.ts';
import { databaseKey } from './key.ts';
import { Fine } from './fine.ts';
import { Recordings } from './recordings.ts';
import { check, Store } from './store.ts';

const BAR_SHORTCUT = 'CommandOrControl+Shift+Space';
const BAR_SIZE = { width: 560, height: 132 };
/**
 * Thanh nổi đè lên slide, nên trên macOS dùng tấm kính của chính hệ điều hành để thấy được slide phía sau.
 * Windows thì không: tắt hiệu ứng trong suốt hay chạy qua Remote Desktop là kính acrylic thành một mảng xám, nên dùng nền của app.
 */
const SYSTEM_GLASS: BrowserWindowConstructorOptions | null =
  process.platform === 'darwin' ? { vibrancy: 'popover', visualEffectState: 'active' } : null;
/** Màu lót lúc màn hình chưa vẽ xong, khớp với `--nen` trong styles.css. */
const wash = () => (nativeTheme.shouldUseDarkColors ? '#0a2027' : '#d3e4e5');
/** Nút đóng, thu nhỏ của hệ điều hành nằm thẳng trên nền của app. */
const windowButtons = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#e8f2f2' : '#0d2329', height: 36 });

// Cho phép bộ kiểm thử dùng một thư mục dữ liệu riêng.
if (process.env.REREDATA) app.setPath('userData', process.env.REREDATA);
app.setName('Rere');
// Ô chọn ngày hiện theo kiểu ngày/tháng/năm.
app.commandLine.appendSwitch('lang', 'vi');
// Đường riêng để phát lại bản ghi, tua được mà không phải nạp cả file.
protocol.registerSchemesAsPrivileged([{ scheme: 'rere-am', privileges: { standard: true, secure: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  void app
    .whenReady()
    .then(main)
    .catch((error: Error) => {
      dialog.showErrorBox('Rere chưa mở được', `${error.message}\n\nDữ liệu của bạn vẫn còn nguyên trong ${app.getPath('userData')}.`);
      app.exit(1);
    });
}

async function main() {
  // Bộ kiểm chính tả của Chromium tự tải từ điển từ mạng và gạch đỏ tiếng Việt, nên tắt hẳn.
  session.defaultSession.setSpellCheckerLanguages([]);
  session.defaultSession.setSpellCheckerEnabled(false);

  const base = join(app.getPath('userData'), 'du-lieu');
  mkdirSync(base, { recursive: true });
  const store = new Store(join(base, 'rere.db'), await databaseKey(join(base, 'khoa')));
  const files = new FileStore(join(base, 'files'));

  let device = store.setting('device');
  if (!device) store.setSetting('device', (device = randomUUID().slice(0, 8)));
  const clock = new Clock(`${device}-nen`);
  const latest = store.latestStamp();
  if (latest) clock.observe(latest);

  let mainWindow: BrowserWindow | null = null;
  let bar: BrowserWindow | null = null;
  let barMeeting: string | null = null;

  const windows = () => [mainWindow, bar].filter((window): window is BrowserWindow => !!window && !window.isDestroyed());
  const broadcast = (channel: string, payload: unknown, except?: number) => {
    for (const window of windows()) if (window.webContents.id !== except) window.webContents.send(channel, payload);
  };
  const save = (changes: readonly Change[], from?: number) => {
    const fresh = store.append(changes);
    if (fresh.length === 0) return;
    for (const change of fresh) clock.observe(change.at);
    broadcast('changes', fresh, from);
    broadcast('list-changed', null);
    ai.watch(fresh);
  };

  const ai = new Ai({
    store,
    clock,
    modelsDir: join(app.getPath('userData'), 'models'),
    workerPath: join(import.meta.dirname, 'ai-worker.js'),
    save: (changes) => save(changes),
    publish: (status) => broadcast('ai-status', status),
  });

  const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'tai-nguyen');
  const recordings = new Recordings({
    store,
    clock,
    files,
    modelDirs: { tinyasr: join(resources, 'tinyasr'), vietasr: join(resources, 'chep-loi') },
    workerPath: join(import.meta.dirname, 'asr-worker.js'),
    save: (changes) => save(changes),
    publish: (status) => {
      keepAwake(!!status.live);
      broadcast('record-status', status);
      fine.wake();
    },
    heard: (meetingId, id) => fine.add(meetingId, id),
  });
  const fine = new Fine({
    store,
    clock,
    files,
    modelsDir: join(app.getPath('userData'), 'models'),
    workerPath: join(import.meta.dirname, 'fine-worker.js'),
    busy: () => recordings.busy,
    save: (changes) => save(changes),
    publish: (status) => broadcast('fine-status', status),
  });
  /** Đang ghi âm thì máy không được tự ngủ. */
  let awake: number | null = null;
  const keepAwake = (on: boolean) => {
    if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  };

  const recapOf = (meetingId: string) => {
    const doc = store.load(meetingId);
    if (!doc) throw new Error('Không thấy cuộc họp');
    return buildRecap(doc, new Date());
  };

  type Handlers = { [K in keyof RereApi as K extends `on${string}` | 'dropFiles' ? never : K]: RereApi[K] } & {
    addFiles: (meetingId: string, paths: string[]) => ReturnType<RereApi['dropFiles']>;
  };
  const handlers = (event: IpcMainInvokeEvent): Handlers => ({
    boot: async () => ({ device: `${device}-${event.sender.id}`, platform: process.platform }),
    listMeetings: async () => store.summaries(),
    openDoc: async (id) => {
      const doc = store.load(id);
      return doc && get(doc, 'meeting', id) ? doc : null;
    },
    commit: async (changes) => save(changes, event.sender.id),
    deleteMeeting: async (id) => {
      if (barMeeting === id) closeBar();
      recordings.forget(id);
      fine.forget(id);
      const tombstone = { id: randomUUID(), meetingId: id, entity: 'meeting', entityId: id, set: { deleted: true }, at: clock.now() } as const;
      store.erase(id, tombstone);
      await files.remove(id);
      broadcast('changes', [tombstone]);
      broadcast('list-changed', null);
    },
    pickFiles: async (meetingId) => {
      const picked = await dialog.showOpenDialog(owner(event), { title: 'Chọn file cho buổi họp', properties: ['openFile', 'multiSelections'] });
      return picked.canceled ? [] : files.add(meetingId, picked.filePaths);
    },
    addFiles: (meetingId, paths) => files.add(meetingId, paths),
    copyFiles: async (from, to) => {
      const doc = store.load(to);
      if (doc) await files.copy(from, to, list(doc, 'attachment').flatMap((file) => file.fileKey ?? []));
    },
    openAttachment: async (meetingId, attachmentId) => {
      const doc = store.load(meetingId);
      const file = doc && get(doc, 'attachment', attachmentId);
      if (!file) return 'Không thấy tài liệu này';
      if (file.kind === 'link') return openLink(file.url ?? '');
      if (!file.fileKey || !(await files.readable(meetingId, file.fileKey))) return `Không mở được "${file.title}"`;
      return (await shell.openPath(files.path(meetingId, file.fileKey))) || null;
    },
    brokenAttachments: async (meetingId) => {
      const doc = store.load(meetingId);
      const broken: string[] = [];
      for (const file of doc ? list(doc, 'attachment') : []) {
        const fine = file.kind === 'link' ? safeUrl(file.url ?? '') !== null : !!file.fileKey && (await files.readable(meetingId, file.fileKey));
        if (!fine) broken.push(file.id);
      }
      return broken;
    },
    copyRecap: async (meetingId) => {
      const recap = recapOf(meetingId);
      await clipboard.write([new ClipboardItem({ 'text/plain': recapText(recap), 'text/html': recapHtml(recap) })]);
    },
    exportRecap: async (meetingId, format) => {
      const recap = recapOf(meetingId);
      const target = await dialog.showSaveDialog(owner(event), {
        defaultPath: join(app.getPath('documents'), `${fileName(`Recap ${recap.title}`)}.${format}`),
        filters: [format === 'docx' ? { name: 'Word', extensions: ['docx'] } : { name: 'PDF', extensions: ['pdf'] }],
      });
      if (target.canceled || !target.filePath) return null;
      writeFileSync(target.filePath, format === 'docx' ? await recapDocx(recap) : await recapPdf(recap));
      return target.filePath;
    },
    showBar: async (meetingId) => {
      barMeeting = meetingId;
      openBar(meetingId);
    },
    hideBar: async () => {
      closeBar();
      mainWindow?.show();
      mainWindow?.focus();
    },
    resizeBar: async (height) => {
      if (bar) bar.setSize(bar.getSize()[0] ?? BAR_SIZE.width, Math.round(Math.min(Math.max(height, 80), 560)));
    },
    aiStatus: async () => ai.status(),
    aiUse: (modelId) => ai.use(modelId),
    aiPause: async () => ai.pause(),
    aiPickFile: async () => {
      const picked = await dialog.showOpenDialog(owner(event), {
        title: 'Chọn file model', properties: ['openFile'], filters: [{ name: 'Model GGUF', extensions: ['gguf'] }],
      });
      if (picked.filePaths[0]) await ai.use(picked.filePaths[0]);
    },
    recordStatus: async () => recordings.status(),
    recordUse: async (model) => recordings.use(model),
    recordAllow: async () => {
      if (process.platform !== 'darwin') return null;
      if (await systemPreferences.askForMediaAccess('microphone')) return null;
      return 'macOS đang chặn Rere dùng micro. Mở Cài đặt hệ thống, mục Quyền riêng tư và bảo mật, Micro, rồi bật Rere.';
    },
    recordBegin: (meetingId, fields) => recordings.begin(meetingId, fields),
    recordWrite: async (id, chunk) => recordings.write(id, chunk),
    recordEnd: async (id) => recordings.end(id),
    recordStop: async () => mainWindow?.webContents.send('record-stop'),
    removeRecording: (meetingId, id, withText) => {
      fine.drop(id);
      return recordings.remove(meetingId, id, withText);
    },
    fineStatus: async () => fine.status(),
    fineUse: async (on) => fine.use(on),
    finePause: async () => fine.pause(),
    fineRun: async (meetingId, id) => fine.add(meetingId, id),
    backup: async () => {
      const picked = await dialog.showOpenDialog(owner(event), {
        title: 'Chọn nơi lưu bản sao, nên là ổ ngoài', buttonLabel: 'Sao lưu vào đây', properties: ['openDirectory', 'createDirectory'],
      });
      return picked.filePaths[0] ? backupTo(picked.filePaths[0]) : null;
    },
    backupAt: async () => Number(store.setting('backup-at')) || null,
    restore: async () => {
      const picked = await dialog.showOpenDialog(owner(event), { title: 'Chọn thư mục bản sao lưu Rere', properties: ['openDirectory'] });
      return picked.filePaths[0] ? restoreFrom(picked.filePaths[0]) : null;
    },
  });

  for (const name of Object.keys(handlers({} as IpcMainInvokeEvent)) as (keyof Handlers)[]) {
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      // Chỉ nhận lời gọi từ hai cửa sổ của app.
      if (!windows().some((window) => window.webContents.id === event.sender.id)) throw new Error('Nguồn gọi không hợp lệ');
      return (handlers(event)[name] as (...values: unknown[]) => unknown)(...args);
    });
  }

  function owner(event: IpcMainInvokeEvent): BrowserWindow {
    return BrowserWindow.fromWebContents(event.sender) ?? mainWindow!;
  }

  async function backupTo(parent: string): Promise<BackupResult> {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const folder = join(parent, `Rere sao lưu ${isoDate(now)} ${time}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'du-lieu.json'), JSON.stringify({ version: 1, changes: store.allChanges() }));
    if (existsSync(join(base, 'files'))) await cp(join(base, 'files'), join(folder, 'files'), { recursive: true });
    store.setSetting('backup-at', String(now.getTime()));
    broadcast('list-changed', null);
    return { folder, meetings: store.summaries().length };
  }

  async function restoreFrom(folder: string): Promise<BackupResult> {
    const source = join(folder, 'du-lieu.json');
    if (!existsSync(source)) throw new Error('Thư mục này không phải bản sao lưu của Rere');
    const { changes } = JSON.parse(readFileSync(source, 'utf8')) as { changes: Change[] };
    const checked = changes.map(check);
    if (existsSync(join(folder, 'files'))) await cp(join(folder, 'files'), join(base, 'files'), { recursive: true, force: false });
    const ids = [...new Set(checked.map((change) => change.meetingId))];
    const deletedInBackup = new Set(checked.filter((change) => change.entity === 'meeting' && change.set.deleted === true).map((change) => change.meetingId));
    // Gộp vào dữ liệu đang có, không ghi đè: thay đổi nào đã có thì bỏ qua.
    save(checked);
    // Cuộc họp bị xóa sau lần sao lưu thì được đưa trở lại, vì đó là điều người dùng đang yêu cầu.
    save(
      ids
        .filter((id) => !deletedInBackup.has(id) && store.load(id)?.tables.meeting[id]?.value.deleted)
        .map((id) => ({ id: randomUUID(), meetingId: id, entity: 'meeting', entityId: id, set: { deleted: false }, at: clock.now() })),
    );
    return { folder, meetings: ids.length - deletedInBackup.size };
  }

  const webPreferences = { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false };
  const show = (window: BrowserWindow, query: Record<string, string>) => {
    const dev = process.env.ELECTRON_RENDERER_URL;
    if (dev) void window.loadURL(`${dev}?${new URLSearchParams(query)}`);
    else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query });
  };

  function openMain(): void {
    mainWindow = new BrowserWindow({
      width: 1280, height: 820, minWidth: 940, minHeight: 620, show: false, title: 'Rere', backgroundColor: wash(),
      titleBarStyle: 'hidden', titleBarOverlay: process.platform === 'darwin' ? { height: 36 } : windowButtons(), trafficLightPosition: { x: 14, y: 11 },
      // Cửa sổ này thu âm, nên vẫn phải chạy đều khi bị che hay thu nhỏ.
      webPreferences: { ...webPreferences, backgroundThrottling: false },
    });
    mainWindow.on('close', (event) => {
      if (!recordings.status().live) return;
      const choice = dialog.showMessageBoxSync(mainWindow!, {
        type: 'question', message: 'Đang ghi âm cuộc họp', detail: 'Đóng cửa sổ này thì việc ghi âm dừng lại. Phần đã ghi vẫn được giữ.',
        buttons: ['Ghi tiếp', 'Dừng ghi và đóng'], defaultId: 0, cancelId: 0,
      });
      if (choice === 0) event.preventDefault();
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    mainWindow.on('closed', () => {
      mainWindow = null;
      const { live } = recordings.status();
      if (live) recordings.end(live.id);
      closeBar();
    });
    show(mainWindow, {});
  }
  if (process.platform !== 'darwin') nativeTheme.on('updated', () => mainWindow?.setTitleBarOverlay(windowButtons()));

  /** Thanh nổi nằm trên cả slide đang trình chiếu toàn màn hình. */
  function openBar(meetingId: string): void {
    if (bar) {
      bar.show();
      return;
    }
    const area = screen.getDisplayMatching(mainWindow!.getBounds()).workArea;
    bar = new BrowserWindow({
      ...BAR_SIZE, x: area.x + area.width - BAR_SIZE.width - 24, y: area.y + 24, minWidth: 420, maxWidth: 900,
      frame: false, resizable: true, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
      title: 'Rere', ...(SYSTEM_GLASS ? { ...SYSTEM_GLASS, backgroundColor: '#00000000' } : { backgroundColor: wash() }), webPreferences,
    });
    bar.setAlwaysOnTop(true, 'screen-saver');
    bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    globalShortcut.register(BAR_SHORTCUT, () => {
      bar?.show();
      bar?.focus();
      bar?.webContents.send('focus-input');
    });
    bar.on('closed', () => {
      bar = null;
      barMeeting = null;
      globalShortcut.unregister(BAR_SHORTCUT);
    });
    show(bar, { bar: meetingId, ...(SYSTEM_GLASS && { kinh: 'may' }) });
  }

  function closeBar(): void {
    bar?.close();
  }

  app.on('web-contents-created', (_, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      openLink(url);
      return { action: 'deny' };
    });
  });
  // Chỉ cửa sổ chính được dùng micro và âm thanh của máy. Camera, vị trí và mọi quyền khác luôn bị từ chối.
  session.defaultSession.setPermissionRequestHandler((contents, permission, decide, details) => {
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
    const sound = permission === 'display-capture' || (permission === 'media' && !types.includes('video'));
    decide(sound && contents.id === mainWindow?.webContents.id);
  });
  // Thu âm thanh của máy phải đi kèm một nguồn hình. Dùng hình của chính cửa sổ này nên không đụng tới màn hình của người dùng.
  session.defaultSession.setDisplayMediaRequestHandler((_, answer) => {
    if (mainWindow) answer({ video: mainWindow.webContents.mainFrame, audio: 'loopback' });
    else answer({});
  });
  protocol.handle('rere-am', (request) => {
    const [, meetingId = '', id = ''] = new URL(request.url).pathname.split('/');
    const path = files.path(meetingId, `${id}.wav`);
    if (!existsSync(path)) return new Response(null, { status: 404 });
    const size = statSync(path).size;
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, {
      status: range ? 206 : 200,
      headers: {
        'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-length': String(end - start + 1),
        ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
      },
    });
  });
  app.on('second-instance', () => {
    mainWindow?.restore();
    mainWindow?.focus();
  });
  app.on('activate', () => {
    if (!mainWindow) openMain();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    ai.dispose();
    recordings.dispose();
    fine.dispose();
    store.close();
  });

  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  openMain();
  ai.start();
  recordings.start();
  fine.start();
}

function safeUrl(url: string): string | null {
  const parsed = URL.parse(url);
  return parsed && ['http:', 'https:', 'mailto:'].includes(parsed.protocol) ? parsed.href : null;
}

function openLink(url: string): string | null {
  const safe = safeUrl(url);
  if (!safe) return 'Link này không mở được. Link cần bắt đầu bằng http:// hoặc https://';
  void shell.openExternal(safe);
  return null;
}

function fileName(text: string): string {
  return text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Recap';
}
