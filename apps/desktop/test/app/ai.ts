/**
 * Thử AI trong app thật: tải model bằng nút trong Cài đặt, tạm dừng rồi tải tiếp, và xếp vài dòng.
 * Tải 3,1 GB nên không chạy cùng bộ kiểm thử thường.
 *
 *   npm run test:ai
 *
 * Máy ảo chậm: đặt REREAITIMEOUT (mili giây) để chờ AI lâu hơn mức 10 giây của app. Dòng nào quá 10 giây vẫn được ghi rõ.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { AI_TIMEOUT_MS } from '@rere/ai';
import { finish, launch, pasteInto, shots, stepper } from './harness.ts';

let { app, page } = await launch();
const step = stepper(() => page);
const patience = Number(process.env.REREAITIMEOUT) || AI_TIMEOUT_MS;
const model = () => page.locator('.model li', { hasText: 'Gemma 4 E2B' });

try {
  await step('Tải model, tạm dừng, mở lại app rồi tải tiếp từ chỗ dở', async () => {
    await page.getByLabel('Cài đặt').click();
    await model().getByRole('button', { name: 'Tải và dùng' }).click();
    await model().getByText(/Đã tải \d+,\d GB/).waitFor({ timeout: 300_000 });
    await model().getByRole('button', { name: 'Tạm dừng' }).click();
    await page.getByText('Đã tạm dừng tải').waitFor();
    await app.close();
    ({ app, page } = await launch());
    await page.getByLabel('Cài đặt').click();
    await page.getByText('Đã tạm dừng tải').waitFor();
    await model().getByRole('button', { name: 'Tải và dùng' }).click();
    await model().getByText(/Đã tải \d+,\d GB/).waitFor({ timeout: 15_000 });
    await model().getByText(/Đang chạy bằng/).waitFor({ timeout: 900_000 });
    console.log(`        ${await model().locator('.chay').innerText()}`);
    await page.screenshot({ path: join(shots, '12-ai.png') });
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  });

  await step('H2 AI xếp dòng mà quy tắc không xếp được', async () => {
    await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
    await page.getByLabel('Tên cuộc họp').fill('Thử AI');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Có ngân sách và ngày giao');
    await pasteInto(page.getByLabel('Thêm topic hoặc dán agenda'), 'Ngân sách | 10p\n - Tổng ngân sách là bao nhiêu?\nGiao hàng | 10p\n - Kho kịp giao trước ngày nào?');
    await page.getByLabel('Thêm người dự').fill('Hà, Lan');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    for (const [line, expected] of [
      ['chắc 300 củ là đủ', 'Câu trả lời: Tổng ngân sách'],
      // Bài này chỉ thử AI có chạy và có gắn đúng mục không; độ chính xác được đo riêng trong evals.
      ['Hà: sau tết mới có hàng đi được', ': Kho kịp giao'],
    ] as const) {
      const started = Date.now();
      await page.getByLabel('Ghi điều vừa nói').fill(line);
      await page.keyboard.press('Enter');
      const label = page.locator('.dong-go .ghi', { hasText: line }).locator('.nhan');
      await label.filter({ hasNotText: 'Đang xếp' }).waitFor({ timeout: patience + 10_000 });
      const got = await label.innerText();
      const took = Date.now() - started;
      const slow = took > AI_TIMEOUT_MS ? ', quá chậm: ở mức mặc định app sẽ đưa vào "Cần xếp"' : '';
      console.log(`        "${line}" → ${got} (${(took / 1000).toFixed(1)} giây${slow})`);
      assert.ok(got.includes(expected), `cần "${expected}", ra "${got}"`);
    }
    await page.screenshot({ path: join(shots, '13-ai-xep.png') });
  });
} finally {
  await app.close().catch(() => {});
  finish();
}
