import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { RereApi } from '../shared/api.ts';

const call = (name: string) => (...args: unknown[]) => ipcRenderer.invoke(name, ...args);
const listen = (channel: string) => (listener: (payload: never) => void) => {
  const handler = (_: unknown, ...payload: unknown[]) => listener(payload[0] as never);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const names = [
  'boot', 'listMeetings', 'openDoc', 'commit', 'deleteMeeting', 'pickFiles', 'copyFiles', 'openAttachment', 'brokenAttachments',
  'copyRecap', 'exportRecap', 'showBar', 'hideBar', 'resizeBar', 'aiStatus', 'aiUse', 'aiPause', 'aiPickFile', 'recordStatus', 'recordUse', 'recordAllow', 'recordBegin',
  'recordWrite', 'recordEnd', 'recordStop', 'removeRecording', 'fineStatus', 'fineUse', 'finePause', 'fineRun', 'backup', 'backupAt', 'restore',
] as const;

contextBridge.exposeInMainWorld('rere', {
  ...(Object.fromEntries(names.map((name) => [name, call(name)])) as object),
  dropFiles: (meetingId: string, files: File[]) =>
    ipcRenderer.invoke('addFiles', meetingId, files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  onChanges: listen('changes'),
  onListChanged: listen('list-changed'),
  onAiStatus: listen('ai-status'),
  onRecordStatus: listen('record-status'),
  onFineStatus: listen('fine-status'),
  onRecordStop: listen('record-stop'),
  onFocusInput: listen('focus-input'),
} as unknown as RereApi);
