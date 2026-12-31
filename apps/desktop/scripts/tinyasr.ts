/**
 * Dựng bộ chép lời TinyASR vào `tai-nguyen/tinyasr` để đóng vào bộ cài: lấy mã nguồn và model của đúng một phiên bản,
 * rồi biên dịch cho máy đang đóng gói. Cần có Rust. Đã có đủ thì không làm lại.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { download } from './tai.ts';
import { softenVad } from './tzf.ts';

const REPO = 'https://github.com/dkaraush/tinyasr';
/** Bản đầu tiên theo giấy phép Apache 2.0. Các bản trước, kể cả bản trên crates.io, theo GPL. */
const COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const RAW = `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}/models`;
const MODEL = { url: `${RAW}/vi.tzf.gz`, sha256: '3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb' };
const VAD = { url: `${RAW}/silero_vad.onnx.gz`, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' };

const crate = resolve(import.meta.dirname, '../native/tinyasr');
const target = resolve(import.meta.dirname, '../tai-nguyen/tinyasr');
const stamp = join(target, 'phien-ban.txt');
const own = ['Cargo.toml', 'Cargo.lock', 'build.rs', '.cargo/config.toml', 'src/lib.rs', '../../scripts/tinyasr.ts', '../../scripts/tzf.ts'];
const version = `${COMMIT} ${process.platform}-${process.arch} ${createHash('sha256').update(own.map((name) => readFileSync(join(crate, name), 'utf8').replaceAll('\r\n', '\n')).join('\0')).digest('hex')}\n`;

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) {
  console.log('Đã có TinyASR');
} else {
  const work = `${target}.dang-lam`;
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  source();
  console.log('Đang tải model TinyASR (39 MB) và biên dịch…');
  const [model, vad] = await Promise.all([MODEL, VAD].map(download));
  writeFileSync(join(work, 'vi.tzf'), softenVad(gunzipSync(model!)));
  writeFileSync(join(work, 'silero_vad.onnx'), gunzipSync(vad!));
  execFileSync('cargo', ['build', '--release', '--locked'], { cwd: crate, stdio: 'inherit', env: { ...process.env, MACOSX_DEPLOYMENT_TARGET: '12.0' } });
  const built = { win32: 'rere_tinyasr.dll', darwin: 'librere_tinyasr.dylib' }[process.platform as string] ?? 'librere_tinyasr.so';
  copyFileSync(join(crate, 'target/release', built), join(work, 'tinyasr.node'));
  writeFileSync(join(work, 'phien-ban.txt'), version);
  rmSync(target, { recursive: true, force: true });
  renameSync(work, target);
  console.log(`Đã đặt TinyASR vào ${target}: ${readdirSync(target).join(', ')}`);
}

/** Kho mã nguồn nặng hơn 1 GB vì chứa model của mọi thứ tiếng, nên chỉ lấy đúng phần mã của phiên bản cần dùng. */
function source(): void {
  const folder = join(crate, 'nguon');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: ['ignore', 'inherit', 'inherit'] });
  git('init', '-q');
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', REPO, COMMIT);
  git('remote', 'add', 'origin', REPO);
  git('config', 'remote.origin.promisor', 'true');
  git('config', 'remote.origin.partialclonefilter', 'blob:none');
  git('sparse-checkout', 'set', '--no-cone', '/src/', '/Cargo.toml', '/LICENSE', '/README.md');
  git('-c', 'advice.detachedHead=false', 'checkout', '-q', COMMIT);
}
