import { mkdtempSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Change } from '@rere/core';
import { addNote, Clock, get, list, newMeeting } from '@rere/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { FileStore, MAX_FILE_BYTES } from '../../src/main/files.ts';
import { Store } from '../../src/main/store.ts';

const KEY = 'ab'.repeat(32);
let folder = '';
let path = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'rere-kho-'));
  path = join(folder, 'rere.db');
});

function sample(clock = new Clock('a')) {
  const ed = newMeeting(clock, { title: 'Họp kín', outcome: 'Có ngân sách' });
  const noteId = addNote(ed, 'Lan: 300 triệu');
  return { ed, noteId };
}

describe('Kho dữ liệu', () => {
  it('mở lại thì dữ liệu còn nguyên, và file trên đĩa không đọc được bằng mắt', () => {
    const { ed, noteId } = sample();
    const store = new Store(path, KEY);
    store.append(ed.changes);
    store.close();
    expect(readFileSync(path).includes(Buffer.from('300 triệu'))).toBe(false);
    const again = new Store(path, KEY);
    expect(get(again.load(ed.doc.id)!, 'note', noteId)?.text).toBe('Lan: 300 triệu');
    again.close();
    expect(() => new Store(path, 'cd'.repeat(32))).toThrow();
  });

  it('ghi lại cùng một thay đổi thì không nhân đôi', () => {
    const { ed } = sample();
    const store = new Store(path, KEY);
    expect(store.append(ed.changes)).toHaveLength(ed.changes.length);
    expect(store.append(ed.changes)).toHaveLength(0);
    expect(list(store.load(ed.doc.id)!, 'note')).toHaveLength(1);
  });

  it('không thao tác nào sửa được chữ của ghi chú gốc', () => {
    const { ed, noteId } = sample();
    const store = new Store(path, KEY);
    store.append(ed.changes);
    store.append([{ id: 'x', meetingId: ed.doc.id, entity: 'note', entityId: noteId, set: { text: 'đã bị sửa', status: 'sorted' }, at: ed.clock.now() }]);
    expect(get(store.load(ed.doc.id)!, 'note', noteId)).toMatchObject({ text: 'Lan: 300 triệu', status: 'sorted' });
  });

  it('xóa cuộc họp thì nội dung mất hẳn, chỉ còn dấu đã xóa', () => {
    const { ed } = sample();
    const store = new Store(path, null);
    store.append(ed.changes);
    store.erase(ed.doc.id, { id: 'xoa', meetingId: ed.doc.id, entity: 'meeting', entityId: ed.doc.id, set: { deleted: true }, at: ed.clock.now() });
    expect(store.summaries()).toEqual([]);
    expect(store.allChanges().map((change) => change.set)).toEqual([{ deleted: true }]);
    store.close();
    expect(readFileSync(path).includes(Buffer.from('300 triệu'))).toBe(false);
  });

  it('từ chối thay đổi sai khuôn, và không ghi nửa chừng', () => {
    const { ed } = sample();
    const store = new Store(path, KEY);
    const bad = { ...ed.changes[0]!, id: 'y', entity: 'khac' } as unknown as Change;
    expect(() => store.append([...ed.changes, bad])).toThrow('không đúng khuôn');
    expect(store.allChanges()).toHaveLength(0);
  });
});

describe('T3 Kho file', () => {
  it('sao file vào kho, từ chối file trên 100 MB', async () => {
    const files = new FileStore(join(folder, 'files'));
    const source = join(folder, 'Báo giá.PDF');
    writeFileSync(source, 'nội dung');
    const [added] = await files.add('hop-1', [source]);
    expect(added).toMatchObject({ title: 'Báo giá.PDF', size: Buffer.byteLength('nội dung') });
    expect(readFileSync(files.path('hop-1', added!.fileKey), 'utf8')).toBe('nội dung');
    truncateSync(source, MAX_FILE_BYTES + 1);
    await expect(files.add('hop-1', [source])).rejects.toThrow('lớn hơn 100 MB');
  });

  it('không cho đường dẫn thoát ra ngoài kho', () => {
    const files = new FileStore(join(folder, 'files'));
    expect(() => files.path('hop-1', '../../bi-mat')).toThrow();
    expect(() => files.path('../hop', 'a.txt')).toThrow();
  });
});
