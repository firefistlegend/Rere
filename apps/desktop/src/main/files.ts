import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { PickedFile } from '../shared/api.ts';

export const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** Kho file đính kèm: mỗi cuộc họp một thư mục. File được sao vào đây nên đổi tên hay xóa bản gốc không ảnh hưởng. */
export class FileStore {
  constructor(private readonly root: string) {}

  private folder(meetingId: string): string {
    if (!/^[\w-]{1,100}$/.test(meetingId)) throw new Error('Mã cuộc họp không hợp lệ');
    return join(this.root, meetingId);
  }

  path(meetingId: string, fileKey: string): string {
    if (basename(fileKey) !== fileKey || fileKey.startsWith('.')) throw new Error('Tên file không hợp lệ');
    return join(this.folder(meetingId), fileKey);
  }

  async add(meetingId: string, sources: readonly string[]): Promise<PickedFile[]> {
    const added: PickedFile[] = [];
    for (const source of sources) {
      const info = await stat(source);
      const title = basename(source);
      if (!info.isFile()) throw new Error(`"${title}" không phải là file`);
      if (info.size > MAX_FILE_BYTES) throw new Error(`"${title}" lớn hơn 100 MB`);
      const fileKey = `${randomUUID()}${extname(source).toLowerCase()}`;
      await mkdir(this.folder(meetingId), { recursive: true });
      await copyFile(source, this.path(meetingId, fileKey));
      added.push({ title, fileKey, size: info.size });
    }
    return added;
  }

  /** Tạo sẵn thư mục của cuộc họp để ghi âm vào. */
  async prepare(meetingId: string): Promise<void> {
    await mkdir(this.folder(meetingId), { recursive: true });
  }

  async readable(meetingId: string, fileKey: string): Promise<boolean> {
    return access(this.path(meetingId, fileKey), constants.R_OK).then(
      () => true,
      () => false,
    );
  }

  async copy(from: string, to: string, fileKeys: readonly string[]): Promise<void> {
    await mkdir(this.folder(to), { recursive: true });
    for (const key of fileKeys) if (await this.readable(from, key)) await copyFile(this.path(from, key), this.path(to, key));
  }

  async remove(meetingId: string): Promise<void> {
    await rm(this.folder(meetingId), { recursive: true, force: true });
  }
}
