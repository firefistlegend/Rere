import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ModelInfo } from './models.ts';

export interface DownloadOptions {
  signal: AbortSignal;
  onProgress: (receivedBytes: number, totalBytes: number) => void;
  /** Cho phép dùng fetch của Electron để theo cài đặt proxy của hệ điều hành. */
  fetch?: typeof fetch;
}

/**
 * Tải model từ Docker Hub. Dừng giữa chừng thì lần sau tải tiếp từ chỗ dở.
 * File chỉ được đưa vào dùng khi khớp mã sha256 đã ghi sẵn trong app.
 */
export async function downloadModel(model: ModelInfo, target: string, options: DownloadOptions): Promise<void> {
  const get = options.fetch ?? fetch;
  const part = `${target}.part`;
  await mkdir(dirname(target), { recursive: true });

  let have = await sizeOf(part);
  if (have > model.bytes) {
    await rm(part);
    have = 0;
  }
  if (have < model.bytes) {
    const token = await pullToken(get, model.repo, options.signal);
    const response = await get(`https://registry-1.docker.io/v2/${model.repo}/blobs/sha256:${model.sha256}`, {
      headers: { authorization: `Bearer ${token}`, ...(have ? { range: `bytes=${have}-` } : {}) },
      signal: options.signal,
    });
    if (!response.ok || !response.body) throw new Error(`Máy chủ tải model trả lỗi ${response.status}`);
    const resumed = response.status === 206;
    let received = resumed ? have : 0;
    const body = Readable.fromWeb(response.body as never);
    body.on('data', (chunk: Uint8Array) => {
      received += chunk.length;
      options.onProgress(received, model.bytes);
    });
    await pipeline(body, createWriteStream(part, { flags: resumed ? 'a' : 'w' }), { signal: options.signal });
  }

  if ((await sha256(part)) !== model.sha256) {
    await rm(part, { force: true });
    throw new Error('File tải về không khớp mã kiểm tra, hãy tải lại');
  }
  await rename(part, target);
}

async function pullToken(get: typeof fetch, repo: string, signal: AbortSignal): Promise<string> {
  const response = await get(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`, { signal });
  if (!response.ok) throw new Error(`Không xin được quyền tải (${response.status})`);
  return ((await response.json()) as { token: string }).token;
}

async function sizeOf(path: string): Promise<number> {
  return stat(path).then(
    (info) => info.size,
    () => 0,
  );
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}
