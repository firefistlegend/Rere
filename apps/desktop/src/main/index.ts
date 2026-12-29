import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import type { Change } from '@rere/core';
import { buildRecap, Clock, get, isoDate, list, meetingOf, recapHtml, recapText } from '@rere/core';
import type { IpcMainInvokeEvent } from 'electron';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, screen, session, shell } from 'electron';
import type { BackupResult, RereApi } from '../shared/api.ts';
import { Ai } from './ai.ts';
import { recapDocx, recapPdf } from './export.ts';
import { FileStore } from './files.ts';
import { databaseKey } from './key.ts';
import { check, Store } from './store.ts';

const BAR_SHORTCUT = 'CommandOrControl+Shift+Space';
const BAR_SIZE = { width: 560, height: 132 };

// Cho phép bộ kiểm thử dùng một thư mục dữ liệu riêng.
if (process.env.REREDATA) app.setPath('userData', process.env.REREDATA);
app.setName('Rere');
// Ô chọn ngày hiện theo kiểu ngày/tháng/năm.
app.commandLine.appendSwitch('lang', 'vi');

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
      width: 1280, height: 820, minWidth: 940, minHeight: 620, show: false, title: 'Rere', backgroundColor: '#f2f4f7', webPreferences,
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    mainWindow.on('closed', () => {
      mainWindow = null;
      closeBar();
    });
    show(mainWindow, {});
  }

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
      title: 'Rere', backgroundColor: '#ffffff', webPreferences,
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
    show(bar, { bar: meetingId });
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
  session.defaultSession.setPermissionRequestHandler((_, __, decide) => decide(false));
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
    store.close();
  });

  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  openMain();
  ai.start();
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
