/**
 * Họp online: micro im lặng, tiếng chỉ phát ra loa của máy. App phải nghe được tiếng đó.
 * Cần máy có thiết bị âm thanh thật hoặc ảo, nên chạy riêng:
 *
 *   npm run test:tieng-may
 */
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { finish, launch, shots, stepper } from './harness.ts';

const SAMPLE = resolve(import.meta.dirname, '../am-thanh/hop-mau.m4a');
const { app, page } = await launch();
const step = stepper(() => page);

try {
  await step('Thu được tiếng đang phát ra loa của máy', async () => {
    await page.getByLabel('Chọn file ghi âm').setInputFiles(SAMPLE);
    await page.getByRole('button', { name: 'Xem lời thoại' }).waitFor({ timeout: 45_000 });
    const url = await page.evaluate(async () => {
      const [meeting] = await window.rere.listMeetings();
      const doc = await window.rere.openDoc(meeting!.id);
      return `rere-am://nghe/${meeting!.id}/${Object.keys(doc!.tables.recording)[0]}`;
    });
    await page.getByLabel('Về danh sách').click();
    await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
    await page.getByLabel('Tên cuộc họp').fill('Họp online');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.getByRole('button', { name: 'Ghi âm' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Micro và âm thanh của máy/).check();
    await dialog.getByLabel(/đã đồng ý cho ghi âm/).check();
    await dialog.getByRole('button', { name: 'Bắt đầu ghi' }).click();
    await page.getByRole('group', { name: 'Đang ghi âm' }).waitFor({ timeout: 20_000 });
    assert.equal(await page.getByText('Chưa thu được âm thanh của máy').count(), 0, 'hệ điều hành không cho thu âm thanh của máy');
    await page.evaluate((source) => void new Audio(source).play(), url);
    await page.waitForFunction(() => /ngân sách/i.test(document.querySelector('.vua-nghe')?.textContent ?? ''), null, { timeout: 30_000 });
    console.log(`        ${(await page.locator('.vua-nghe').innerText()).replace(/\n+/g, ' / ')}`);
    await page.screenshot({ path: join(shots, 'ghi-8-hop-online.png') });
    await page.getByRole('button', { name: 'Dừng ghi' }).click();
  });
} finally {
  await app.close().catch(() => {});
  finish();
}
