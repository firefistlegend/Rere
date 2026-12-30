/**
 * Lượt chép kỹ trong app thật: bật trong Cài đặt, tải và giải nén model, chép lại bản ghi cũ và bản ghi mới.
 * Tải 516 MB nên không chạy cùng bộ kiểm thử thường.
 *
 *   npm run test:chep-ky
 *
 * Đã có sẵn file tải về thì đặt RERECHEPKY là đường dẫn tới nó, bài thử sẽ bỏ qua phần tải.
 */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { data, finish, launch, shots, stepper, temp } from './harness.ts';

const SAMPLE = resolve(import.meta.dirname, '../am-thanh/hop-mau.m4a');
const HEARING = { timeout: 60_000 };
/** Máy ảo chậm: nạp model gần 1 GB rồi nghe lại nửa phút âm thanh. */
const REFINING = { timeout: 180_000 };
const mic = join(temp, 'micro-gia.wav');

if (process.env.RERECHEPKY) {
  mkdirSync(join(data, 'models'), { recursive: true });
  copyFileSync(process.env.RERECHEPKY, join(data, 'models', 'chep-ky.tar.bz2'));
}

let { app, page } = await launch();
const step = stepper(() => page);
const settings = () => page.locator('.model li', { hasText: 'Cohere Transcribe' });
const lines = async () => {
  await page.getByRole('button', { name: 'Xem lời thoại' }).click();
  const rows = await page.locator('.loi-thoai li p').allInnerTexts();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  return rows;
};

try {
  await step('Chép nhanh trước, rồi nhận một câu vào ghi chú', async () => {
    await page.getByLabel('Chọn file ghi âm').setInputFiles(SAMPLE);
    await page.getByRole('button', { name: 'Xem lời thoại' }).waitFor(HEARING);
    await page.getByText('Đang chép lời').waitFor({ state: 'detached', ...HEARING });
    const rows = await lines();
    console.log(`        chép nhanh: ${rows.join(' / ')}`);
    assert.ok(rows.length > 2 && rows.every((row) => !/[.?!]$/.test(row)));
    assert.equal(await page.getByRole('button', { name: 'Chép kỹ', exact: true }).count(), 0, 'chưa bật thì không có nút');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.locator('.nghe').first().getByRole('button', { name: 'Ghi vào' }).click();
    await page.locator('.dong-go .ghi').first().getByRole('button', { name: 'Nghe lại đoạn này' }).waitFor();
    const root = join(data, 'du-lieu', 'files');
    const [folder] = readdirSync(root);
    copyFileSync(join(root, folder!, readdirSync(join(root, folder!)).find((name) => name.endsWith('.wav'))!), mic);
  });

  await step('Bật chép kỹ trong Cài đặt: tải, tạm dừng, tải tiếp, giải nén', async () => {
    await page.getByLabel('Về danh sách').click();
    await page.getByLabel('Cài đặt').click();
    await settings().getByRole('button', { name: 'Tải và bật' }).click();
    if (!process.env.RERECHEPKY) {
      await settings().getByText(/Đã tải \d+,\d MB/).waitFor({ timeout: 60_000 });
      await settings().getByRole('button', { name: 'Tạm dừng' }).click();
      await page.getByText('Đã tạm dừng tải').waitFor();
      await settings().getByRole('button', { name: 'Tải và bật' }).click();
    }
    await settings().getByText('Đang giải nén').waitFor({ timeout: 600_000 });
    await page.screenshot({ path: join(shots, 'ky-1-giai-nen.png') });
    const started = Date.now();
    await settings().getByText('Đang bật').waitFor({ timeout: 900_000 });
    console.log(`        giải nén mất ${Math.round((Date.now() - started) / 1000)} giây`);
    assert.equal(existsSync(join(data, 'models', 'chep-ky.tar.bz2')), false, 'file nén phải được dọn');
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  });

  await step('Chép kỹ bản ghi cũ: viết hoa tên và có dấu hỏi, ghi chú đã nhận giữ nguyên và vẫn nghe lại được', async () => {
    const id = await page.evaluate(async () => (await window.rere.listMeetings())[0]!.id);
    const before = await page.evaluate(async (meeting) => Object.values((await window.rere.openDoc(meeting))!.tables.note).map((row) => row.value.text), id);
    const started = Date.now();
    await page.evaluate(async (meeting) => {
      const doc = await window.rere.openDoc(meeting);
      await window.rere.fineRun(meeting, Object.keys(doc!.tables.recording)[0]!);
    }, id);
    await page.getByRole('button', { name: /hop-mau/ }).first().click();
    const refined = () => page.evaluate(async (meeting) => Object.values((await window.rere.openDoc(meeting))!.tables.recording).every((row) => row.value.fine === 'xong'), id);
    while (!(await refined())) {
      assert.ok(Date.now() - started < REFINING.timeout, `chưa chép kỹ xong: ${await page.evaluate(async () => JSON.stringify(await window.rere.fineStatus()))}`);
      await page.waitForTimeout(200);
    }
    console.log(`        nạp model và chép kỹ ${((Date.now() - started) / 1000).toFixed(0)} giây`);
    await page.getByRole('button', { name: 'Xem toàn bộ lời thoại' }).click();
    const rows = await page.locator('.loi-thoai li p').allInnerTexts();
    console.log(`        chép kỹ: ${rows.join(' / ')}`);
    await page.screenshot({ path: join(shots, 'ky-2-loi-thoai.png') });
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    // Bản chép nhanh không có dấu câu và không viết hoa tên, trừ tên người dự.
    const text = rows.join(' ');
    assert.match(text, /chốt ngân sách là 20 triệu/i);
    assert.match(text, /Anh Minh gửi báo giá/);
    assert.match(text, /miền Trung/);
    assert.match(text, /\?/);
    const after = await page.evaluate(async (meeting) => {
      const { note, segment } = (await window.rere.openDoc(meeting))!.tables;
      const alive = new Set(Object.values(segment).filter((row) => !row.value.deleted).map((row) => row.value.id));
      return Object.values(note).map((row) => ({ text: row.value.text, linked: alive.has(row.value.segmentId ?? '') }));
    }, id);
    assert.deepEqual(after.map((note) => note.text), before);
    assert.ok(after.every((note) => note.linked), 'ghi chú mất đoạn nghe lại');
  });

  await app.close();
  const unboxed = process.platform === 'darwin' ? ['--disable-features=AudioServiceSandbox'] : [];
  const fake = ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, ...unboxed];
  ({ app, page } = await launch(...fake));

  await step('Ghi xong thì tự chép kỹ; tắt app giữa chừng thì mở lại làm tiếp', async () => {
    if (process.platform === 'darwin') {
      await app.evaluate(({ systemPreferences }) => {
        systemPreferences.askForMediaAccess = async () => true;
      });
    }
    await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
    await page.getByLabel('Tên cuộc họp').fill('Họp chép kỹ');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.getByRole('button', { name: 'Ghi âm' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/đã đồng ý cho ghi âm/).check();
    await dialog.getByRole('button', { name: 'Bắt đầu ghi' }).click();
    await page.getByRole('group', { name: 'Đang ghi âm' }).waitFor();
    await page.waitForTimeout(14_000);
    assert.equal(await page.getByText('Đang chép kỹ').count(), 0, 'đang ghi thì phải nhường máy');
    await page.getByRole('button', { name: 'Dừng ghi' }).click();
    await page.getByText('Đang chép kỹ').waitFor(HEARING);
    await app.close();
    ({ app, page } = await launch(...fake));
    await page.getByRole('button', { name: /Họp chép kỹ/ }).first().click();
    await page.getByRole('button', { name: 'Kết thúc', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Kết thúc và xem recap' }).click();
    await page.getByText(/đã chép kỹ/).waitFor(REFINING);
    const rows = await lines();
    console.log(`        ${rows.join(' / ')}`);
    assert.match(rows.join(' '), /Anh Minh gửi báo giá/);
    await page.screenshot({ path: join(shots, 'ky-3-recap.png') });
  });

  await step('Tắt chép kỹ thì chỉ còn bản chép nhanh, lời thoại đã có vẫn giữ', async () => {
    await page.getByLabel('Về danh sách').click();
    await page.getByLabel('Cài đặt').click();
    await page.screenshot({ path: join(shots, 'ky-4-cai-dat.png') });
    await page.getByRole('button', { name: 'Tắt chép kỹ' }).click();
    await settings().getByRole('button', { name: 'Bật', exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await window.rere.fineStatus()).state), 'off');
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: /Họp chép kỹ/ }).first().click();
    assert.ok((await lines()).length > 0);
  });

  await step('Bản ghi có từ lúc chưa bật: bật lại không phải tải, rồi bấm Chép kỹ ngay trên bản ghi', async () => {
    await page.getByLabel(/Về danh sách/).click();
    await page.getByLabel('Chọn file ghi âm').setInputFiles(SAMPLE);
    await page.getByRole('button', { name: 'Xem lời thoại' }).waitFor(HEARING);
    await page.getByText('Đang chép lời').waitFor({ state: 'detached', ...HEARING });
    await page.getByLabel('Về danh sách').click();
    await page.getByLabel('Cài đặt').click();
    await settings().getByRole('button', { name: 'Bật', exact: true }).click();
    await settings().getByText('Đang bật').waitFor();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: /hop-mau.*Chưa có outcome/s }).click();
    await page.getByRole('button', { name: 'Chép kỹ', exact: true }).waitFor();
    await page.screenshot({ path: join(shots, 'ky-5-nut-chep-ky.png') });
    await page.getByRole('button', { name: 'Chép kỹ', exact: true }).click();
    await page.getByText(/đã chép kỹ/).waitFor(REFINING);
    assert.match((await lines()).join(' '), /Anh Minh gửi báo giá/);
  });
} finally {
  await app.close().catch(() => {});
  finish();
}
