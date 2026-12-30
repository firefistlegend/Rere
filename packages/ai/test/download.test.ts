import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { downloadModel, downloadUrl } from '../src/download.ts';
import type { ModelInfo } from '../src/models.ts';

const content = randomBytes(200_000);
const model = {
  id: 'thu', name: 'Thử', note: '', repo: 'ai/thu', license: '', licenseUrl: '', minRamGb: 1,
  bytes: content.length, sha256: createHash('sha256').update(content).digest('hex'),
} satisfies ModelInfo;

let target = '';
let ranges: (string | null)[] = [];
beforeEach(() => {
  target = join(mkdtempSync(join(tmpdir(), 'rere-tai-')), 'models', 'thu.gguf');
  ranges = [];
});

const server = (body: Buffer = content, honourRange = true) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith('https://auth.docker.io/')) return Response.json({ token: 'tam' });
    expect(String(url)).toBe(`https://registry-1.docker.io/v2/ai/thu/blobs/sha256:${model.sha256}`);
    const range = new Headers(init?.headers).get('range');
    ranges.push(range);
    const from = honourRange && range ? Number(/\d+/.exec(range)![0]) : 0;
    return new Response(new Uint8Array(body.subarray(from)), { status: from ? 206 : 200 });
  }) as typeof fetch;

const run = (get: typeof fetch, onProgress = (_: number) => {}) =>
  downloadModel(model, target, { signal: new AbortController().signal, onProgress, fetch: get });

it('tải đủ, đúng mã kiểm tra thì mới đưa vào dùng', async () => {
  let last = 0;
  await run(server(), (received) => (last = received));
  expect(readFileSync(target).equals(content)).toBe(true);
  expect(last).toBe(content.length);
  expect(existsSync(`${target}.part`)).toBe(false);
});

it('đang tải dở thì lần sau tải tiếp từ chỗ dở', async () => {
  await run(server()).catch(() => {});
  writeFileSync(`${target}.part`, content.subarray(0, 50_000));
  await run(server());
  expect(ranges).toEqual([null, 'bytes=50000-']);
  expect(readFileSync(target).equals(content)).toBe(true);
});

it('máy chủ không cho tải tiếp thì tải lại từ đầu, không nối nhầm', async () => {
  await run(server());
  writeFileSync(`${target}.part`, content.subarray(0, 50_000));
  await run(server(content, false));
  expect(readFileSync(target).equals(content)).toBe(true);
});

it('file sai mã kiểm tra bị bỏ, không bao giờ được dùng', async () => {
  await expect(run(server(randomBytes(content.length)))).rejects.toThrow('không khớp mã kiểm tra');
  expect(existsSync(target)).toBe(false);
  expect(existsSync(`${target}.part`)).toBe(false);
});

it('file công khai: tải theo địa chỉ, cũng tải tiếp được và cũng phải khớp mã kiểm tra', async () => {
  const file = { url: 'https://github.com/thu/bo-chep.tar.bz2', bytes: content.length, sha256: model.sha256 };
  const seen: string[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    seen.push(`${url} ${new Headers(init?.headers).get('range')}`);
    return new Response(new Uint8Array(content.subarray(50_000)), { status: 206 });
  }) as typeof fetch;
  await run(server()).catch(() => {});
  writeFileSync(`${target}.part`, content.subarray(0, 50_000));
  await downloadUrl(file, target, { signal: new AbortController().signal, onProgress: () => {}, fetch: get });
  expect(seen).toEqual([`${file.url} bytes=50000-`]);
  expect(readFileSync(target).equals(content)).toBe(true);
});
