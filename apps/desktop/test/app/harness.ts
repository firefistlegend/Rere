import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ElectronApplication, Locator, Page } from 'playwright-core';
import { _electron } from 'playwright-core';

const root = resolve(import.meta.dirname, '../..');
export const shots = join(root, 'test-results');
export const temp = mkdtempSync(join(tmpdir(), 'rere-'));
export const data = join(temp, 'data');
export const failures: string[] = [];
mkdirSync(shots, { recursive: true });

export async function launch(...switches: string[]): Promise<{ app: ElectronApplication; page: Page }> {
  const packaged = process.env.REREAPP;
  const app = await _electron.launch({
    executablePath: packaged ?? (createRequire(import.meta.url)('electron') as unknown as string),
    args: [...(process.platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : []), ...switches, ...(packaged ? [] : [root])],
    env: { ...(process.env as Record<string, string>), REREDATA: data },
  });
  const page = await app.firstWindow();
  page.on('pageerror', (error) => failures.push(`Lỗi trên màn hình: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && failures.push(`Console: ${message.text()}`));
  page.setDefaultTimeout(8000);
  return { app, page };
}

/** Chụp cả màn hình máy, để thấy những thứ ảnh chụp trang không có: nút đóng của cửa sổ, kính của hệ điều hành. */
export async function shootScreen(app: ElectronApplication, name: string): Promise<void> {
  const png = await app.evaluate(async ({ desktopCapturer, screen }) => {
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size });
    return source?.thumbnail.toPNG().toString('base64');
  }).catch((error: Error) => console.log(`        không chụp được màn hình: ${error.message}`));
  if (png) writeFileSync(join(shots, name), png, 'base64');
}

/** Bấm nút đóng của thanh nổi. Cửa sổ có thể biến mất trước khi Playwright báo bấm xong, nên thứ cần chờ là cửa sổ đóng. */
export async function closeBar(bar: Page): Promise<void> {
  const closed = bar.waitForEvent('close');
  await bar.getByLabel(/Đóng thanh nổi/).click().catch((error: Error) => {
    if (!bar.isClosed()) throw error;
  });
  await closed;
}

let passed = 0;
export function stepper(page: () => Page) {
  return async (name: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
      passed += 1;
      console.log(`  đạt   ${name}`);
    } catch (error) {
      const reason = (error as Error).message.split('\n').slice(0, 8).join('\n        ');
      failures.push(`${name}\n        ${reason}`);
      // In ngay, kèm những gì đang hiện: ảnh chụp chỉ xem được sau khi tải về, còn bài thử có thể dừng giữa chừng.
      const screen = await page().evaluate(async () => `${JSON.stringify(await window.rere.recordStatus())}\n${document.body.innerText}`).catch((cause: Error) => `không đọc được: ${cause.message}`);
      console.log(`  HỎNG  ${name}\n        ${reason}\n        Màn hình: ${screen.replace(/\s*\n\s*/g, ' / ').slice(0, 1500)}`);
      await page().screenshot({ path: join(shots, `hong-${failures.length}.png`) }).catch(() => {});
    }
  };
}

export function finish(): void {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  console.log(`\n${passed} bước đạt, ${failures.length} hỏng`);
  for (const failure of failures) console.log(`\n- ${failure}`);
  process.exitCode = failures.length ? 1 : 0;
}

export const pasteInto = (box: Locator, text: string) =>
  box.evaluate((node, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
