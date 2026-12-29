/**
 * Lấy bộ chép lời tiếng Việt về `tai-nguyen/chep-loi` để đóng vào bộ cài. Đã có đủ thì không tải lại.
 * File được ghim mã kiểm tra: khác một byte là dừng.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { extract } from 'tar';
import unbzip2 from 'unbzip2-stream';

const RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models';
const SPEECH = { url: `${RELEASE}/sherpa-onnx-zipformer-vi-int8-2025-04-20.tar.bz2`, sha256: '48d0fdc9b3515eb9b00c4dfec2883207ee5ebe5c95b1959e7afce87fc3391938' };
const RENAME: Record<string, string> = {
  'encoder-epoch-12-avg-8.int8.onnx': 'encoder.onnx',
  'decoder-epoch-12-avg-8.onnx': 'decoder.onnx',
  'joiner-epoch-12-avg-8.int8.onnx': 'joiner.onnx',
  'tokens.txt': 'tokens.txt',
};

const target = resolve(import.meta.dirname, '../tai-nguyen/chep-loi');
const stamp = join(target, 'phien-ban.txt');
const version = `${SPEECH.sha256}\n`;

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) {
  console.log('Đã có bộ chép lời');
} else {
  const work = `${target}.dang-tai`;
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  console.log('Đang tải bộ chép lời tiếng Việt (60 MB)…');
  const speech = await download(SPEECH);
  await extract({ input: await unpack(speech), cwd: work, strip: 1, filter: (path: string) => Object.hasOwn(RENAME, path.split('/').at(-1)!) });
  for (const [from, to] of Object.entries(RENAME)) if (from !== to) renameSync(join(work, from), join(work, to));
  writeFileSync(join(work, 'phien-ban.txt'), version);
  rmSync(target, { recursive: true, force: true });
  renameSync(work, target);
  console.log(`Đã đặt bộ chép lời vào ${target}`);
}

/** Giải nén bằng JavaScript để máy nào cũng đóng gói được, không cần cài thêm bzip2. */
function unpack(archive: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    const stream = unbzip2();
    stream.on('data', (part: Buffer) => parts.push(part));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(parts)));
    stream.end(archive);
  });
}

async function download({ url, sha256 }: { url: string; sha256: string }): Promise<Buffer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`máy chủ trả lỗi ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(body).digest('hex') !== sha256) throw new Error('file tải về không khớp mã kiểm tra');
      return body;
    } catch (error) {
      if (attempt === 4) throw new Error(`Chưa tải được ${url}: ${(error as Error).message}`);
      await new Promise((resume) => setTimeout(resume, attempt * 3000));
    }
  }
}
