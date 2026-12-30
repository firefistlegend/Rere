/**
 * Chạy app thật qua một cuộc họp trọn vẹn, từ soạn tới recap và buổi tiếp theo.
 * AI không bật nên kết quả không phụ thuộc model. Phần có AI nằm ở ai.ts.
 *
 *   npm run test:app                      máy không có màn hình thì đặt xvfb-run phía trước
 *   REREAPP=/duong/dan/app-da-dong-goi    thử bản đã đóng gói thay vì bản đang phát triển
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeBar, data, failures, finish, launch, pasteInto, shootScreen, shots, stepper, temp } from './harness.ts';

const AGENDA = `Ngân sách Q1 | 15p | output: con số ngân sách được duyệt
  - Tổng ngân sách là bao nhiêu?
  - Ai duyệt nếu vượt mức?
Kế hoạch giao hàng | 20p | output: ngày giao đầu tiên
  - Kho kịp giao trước ngày nào?
Tuyển người | 10p`;

let { app, page } = await launch();
const step = stepper(() => page);
const card = (text: string) => page.locator('.the', { hasText: text });
const type = async (text: string) => {
  await page.getByLabel('Ghi điều vừa nói').fill(text);
  await page.keyboard.press('Enter');
};
const answerDialog = async (method: string, ...paths: string[]) =>
  app.evaluate(
    ({ dialog }, [name, files]) => {
      const reply = name === 'showSaveDialog' ? { canceled: false, filePath: files[0] } : { canceled: false, filePaths: files };
      (dialog as unknown as Record<string, unknown>)[name as string] = async () => reply;
    },
    [method, paths] as const,
  );

try {
  await step('T1 Thiếu outcome thì không bắt đầu được, app chỉ đúng ô thiếu', async () => {
    await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
    await page.getByLabel('Tên cuộc họp').fill('Chốt kế hoạch Q1');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.getByText('Ghi ít nhất một outcome').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'outcome');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách và ngày giao hàng đầu tiên của quý 1');
    await page.getByRole('textbox', { name: 'Context' }).fill('Quý trước vượt chi 12%. Khách lớn đang chờ ngày giao.');
  });

  await step('T2 Dán agenda tạo đủ topic, mục, thời lượng và output trong một lần', async () => {
    await pasteInto(page.getByLabel('Thêm topic hoặc dán agenda'), AGENDA);
    await page.getByText('Đã thêm 3 topic, 3 mục cần chốt').waitFor();
    assert.equal(await page.getByLabel('Tên topic').count(), 3);
    assert.equal(await page.getByLabel('Số phút cho Ngân sách Q1').inputValue(), '15');
    assert.equal(await page.getByLabel('Output của Kế hoạch giao hàng').inputValue(), 'ngày giao đầu tiên');
    assert.equal(await page.getByLabel('Tổng số phút').getAttribute('placeholder'), '45');
  });

  await step('Thêm người dự, người đầu tiên là chủ trì', async () => {
    await page.getByLabel('Thêm người dự').fill('Hà, Lan, Minh');
    await page.keyboard.press('Enter');
    await page.getByLabel('Người chủ trì').waitFor();
    assert.equal(await page.locator('.nguoi li').count(), 3);
  });

  await step('T3 Lưu link và file, file mở được sau khi bản gốc bị xóa', async () => {
    const source = join(temp, 'Báo giá.txt');
    writeFileSync(source, 'báo giá mẫu');
    await page.getByRole('textbox', { name: 'Link', exact: true }).fill('docs.example.com/so-lieu');
    await page.keyboard.press('Enter');
    await answerDialog('showOpenDialog', source);
    await page.getByRole('button', { name: /Chọn file/ }).click();
    await page.getByRole('button', { name: /Báo giá.txt/ }).first().waitFor();
    rmSync(source);
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { opened });
      shell.openPath = async (path) => (opened.push(path), '');
      shell.openExternal = async (url) => void opened.push(url);
    });
    await page.getByRole('button', { name: /Báo giá.txt/ }).first().click();
    await page.getByRole('button', { name: /docs.example.com/ }).first().click();
    await page.waitForTimeout(200);
    const opened = await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
    assert.equal(opened.length, 2);
    assert.equal(readFileSync(opened[0]!, 'utf8'), 'báo giá mẫu');
    assert.equal(opened[1], 'https://docs.example.com/so-lieu');
  });

  await step('T4 Kiểm tra trước khi họp chỉ ra topic chưa có output', async () => {
    await page.getByText('Topic “Tuyển người” chưa có output').waitFor();
    await page.screenshot({ path: join(shots, '1-soan.png') });
    // Ô ngày giờ rộng hẹp tùy cách ghi giờ của từng máy, nên không được để thứ gì lòi ra khỏi tấm chứa nó.
    const spilled = await page.evaluate(() =>
      [...document.querySelectorAll('.khung')].flatMap((card) =>
        [...card.querySelectorAll('*')].filter((child) => child.getBoundingClientRect().right > card.getBoundingClientRect().right).map((child) => child.outerHTML.slice(0, 80))));
    assert.deepEqual(spilled, [], 'có thứ tràn khỏi tấm chứa nó');
  });

  await step('T6 Lưu thành mẫu', async () => {
    await page.getByRole('button', { name: 'Lưu thành mẫu' }).click();
    await page.getByText('Đã lưu thành mẫu').waitFor();
  });

  await step('H6 Outcome và thời gian còn lại luôn hiện', async () => {
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.locator('.dau-outcome strong', { hasText: 'Chốt ngân sách' }).waitFor();
    await page.locator('.dau-gio', { hasText: 'còn 45 phút' }).waitFor();
  });

  await step('H1, H2 Dòng gõ hiện ngay và được xếp đúng', async () => {
    await type('Lan: tổng ngân sách 300 triệu, gồm cả quảng cáo');
    await card('Tổng ngân sách là bao nhiêu?').locator('.tra-loi', { hasText: '300 triệu' }).waitFor();
    assert.match(await card('Tổng ngân sách là bao nhiêu?').innerText(), /Chờ chốt/);
    await type('? Có tính cả chi phí kho không');
    await card('Có tính cả chi phí kho không?').waitFor();
  });

  await step('H5 Một dòng có > và @ tạo đủ việc, người và hạn', async () => {
    await card('Ai duyệt nếu vượt mức?').locator('.the-ten').click();
    await type('> @Minh gửi quy trình duyệt trước 20/12/2030');
    const step = card('Ai duyệt nếu vượt mức?').locator('.viec');
    await step.waitFor();
    assert.match(await step.innerText(), /Minh.*gửi quy trình duyệt.*20\/12\/2030/s);
    assert.match(await card('Ai duyệt nếu vượt mức?').innerText(), /Có next step/);
    await page.getByLabel('Bỏ chọn mục').click();
  });

  await step('H3 Dòng không chắc nằm trong "Cần xếp" và xếp lại được', async () => {
    await type('hôm qua có gặp bên đối tác');
    const row = page.locator('.cot-phai .ghi', { hasText: 'hôm qua có gặp' });
    await row.waitFor();
    await page.screenshot({ path: join(shots, '2-hop.png') });
    await row.getByRole('button', { name: 'Ghi chú' }).click();
    await row.waitFor({ state: 'detached' });
  });

  await step('Đề nghị chốt chỉ làm sáng nút, không tự chốt', async () => {
    await type('ok chốt 300');
    await card('Tổng ngân sách là bao nhiêu?').locator('.sang').waitFor();
    assert.doesNotMatch(await card('Tổng ngân sách là bao nhiêu?').innerText(), /Đã chốt/);
  });

  await step('H4 Chốt có người trả lời và người đồng ý, rồi mở lại được', async () => {
    const item = card('Tổng ngân sách là bao nhiêu?');
    await item.getByRole('button', { name: 'Chốt', exact: true }).click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.getByRole('button', { name: 'Chốt', exact: true }).isDisabled(), true);
    await dialog.getByRole('button', { name: 'Mọi người đồng ý' }).click();
    await page.screenshot({ path: join(shots, '3-chot.png') });
    await dialog.getByRole('button', { name: 'Chốt', exact: true }).click();
    await item.getByText(/Hà chốt lúc .* Đồng ý: Hà, Lan, Minh/).waitFor();
    await item.getByRole('button', { name: 'Mở lại' }).click();
    await page.getByRole('button', { name: /Giữ lại/ }).click();
    await item.getByText('Chờ chốt').waitFor();
    await item.getByRole('button', { name: 'Chốt', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mọi người đồng ý' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Chốt', exact: true }).click();
    await item.getByText('Đã chốt').waitFor();
  });

  await step('Chuyển topic thì được nhắc mục chưa xử lý ở topic vừa rời', async () => {
    await page.getByRole('navigation').getByRole('button', { name: /Kế hoạch giao hàng/ }).click();
    await page.getByRole('alert').getByText('“Ngân sách Q1” còn 1 mục chưa xử lý').waitFor();
    await page.screenshot({ path: join(shots, '4-nhac.png') });
    await page.getByRole('alert').getByRole('button', { name: 'Chưa giải quyết' }).click();
    await page.getByRole('dialog').getByLabel(/Lý do/).fill('chờ kế toán');
    await page.keyboard.press('Enter');
    await page.getByRole('alert').waitFor({ state: 'detached' });
  });

  await step('Người lạ được thêm vào cuộc họp bằng một lần bấm', async () => {
    await type('Quân: kho giao trước 15/1 được');
    await page.getByRole('button', { name: 'Thêm Quân vào cuộc họp' }).first().click();
    await page.getByText('Đã thêm Quân').waitFor();
  });

  await step('H7 Thanh nổi luôn ở trên cùng, có outcome, số mục mở, ô gõ và tài liệu', async () => {
    const opened = app.waitForEvent('window');
    await page.getByRole('button', { name: 'Thanh nổi' }).click();
    const bar = await opened;
    bar.on('pageerror', (error) => failures.push(`Lỗi trên thanh nổi: ${error.message}`));
    await bar.locator('.keo strong', { hasText: 'Chốt ngân sách' }).waitFor();
    await bar.getByRole('button', { name: /\d+ mục mở/ }).click();
    await bar.waitForTimeout(300);
    await bar.screenshot({ path: join(shots, '5-thanh-noi.png') });
    await shootScreen(app, '5b-man-hinh.png');
    const top = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window) => window.isAlwaysOnTop()));
    assert.equal(top, true);
    await bar.getByRole('button', { name: /tài liệu/ }).click();
    await bar.getByRole('button', { name: /Báo giá.txt/ }).waitFor();
    await bar.getByLabel('Ghi điều vừa nói').fill('? Ai báo khách ngày giao');
    await bar.keyboard.press('Enter');
    await card('Ai báo khách ngày giao').waitFor();
    await closeBar(bar);
  });

  await step('Đóng app giữa buổi họp rồi mở lại: không mất dòng nào', async () => {
    await app.close();
    ({ app, page } = await launch());
    await page.getByRole('button', { name: /Chốt kế hoạch Q1.*Chốt ngân sách/s }).first().click();
    await card('Ai báo khách ngày giao').waitFor();
  });

  await step('Kết thúc: phải chọn cách xử lý cho mọi mục', async () => {
    await page.getByRole('button', { name: 'Kết thúc', exact: true }).click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.getByRole('button', { name: 'Kết thúc và xem recap' }).isDisabled(), true);
    await page.screenshot({ path: join(shots, '6-ket-thuc.png') });
    await dialog.getByRole('button', { name: 'Đánh dấu tất cả là chưa giải quyết' }).click();
    const started = Date.now();
    await dialog.getByRole('button', { name: 'Kết thúc và xem recap' }).click();
    await page.getByRole('heading', { name: 'Đã chốt' }).waitFor();
    assert.ok(Date.now() - started < 2000, 'recap phải hiện trong 2 giây');
  });

  await step('S2, S5 Sửa recap, copy, lưu Word và PDF', async () => {
    const line = page.getByLabel('Dòng recap').first();
    await line.fill('Ngân sách quý 1 là 300 triệu, đã gồm quảng cáo.');
    await page.getByRole('button', { name: 'Copy recap' }).click();
    await page.getByText('Đã copy recap').waitFor();
    const text = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(text, /Ngân sách quý 1 là 300 triệu, đã gồm quảng cáo\./);
    assert.match(text, /Tuyển người/);
    for (const [name, file, magic] of [['Lưu Word', 'recap.docx', 'PK'], ['Lưu PDF', 'recap.pdf', '%PDF']] as const) {
      await answerDialog('showSaveDialog', join(shots, file));
      await page.getByRole('button', { name }).click();
      await page.getByText(`Đã lưu ${join(shots, file)}`).waitFor();
      assert.equal(readFileSync(join(shots, file)).subarray(0, magic.length).toString(), magic);
    }
    await page.screenshot({ path: join(shots, '7-recap.png') });
  });

  await step('S6, T5 Tạo buổi tiếp theo, bỏ được từng dòng', async () => {
    await page.getByRole('button', { name: 'Tạo buổi tiếp theo' }).click();
    const dialog = page.getByRole('dialog');
    const rows = await dialog.getByRole('checkbox').count();
    assert.ok(rows >= 4, `chỉ có ${rows} dòng`);
    await dialog.getByRole('checkbox').first().uncheck();
    await page.screenshot({ path: join(shots, '8-buoi-sau.png') });
    await dialog.getByRole('button', { name: 'Tạo cuộc họp' }).click();
    await page.getByText('Soạn cuộc họp').waitFor();
    assert.equal(await page.getByLabel('Tên cuộc họp').inputValue(), 'Chốt kế hoạch Q1');
    await page.getByText(/Buổi trước:/).first().waitFor();
  });

  await step('T6 Tạo cuộc họp từ mẫu, có đủ agenda và tài liệu', async () => {
    await page.getByLabel('Về danh sách').click();
    await page.screenshot({ path: join(shots, '9-danh-sach.png') });
    await page.getByRole('button', { name: 'Tạo cuộc họp từ mẫu' }).click();
    await page.getByLabel('Output của Kế hoạch giao hàng').waitFor();
    assert.equal(await page.getByLabel('Tên topic').count(), 3);
    await page.getByRole('button', { name: /Báo giá.txt/ }).first().waitFor();
    assert.equal(await page.getByText(/Không mở được/).count(), 0);
    await page.getByLabel('Về danh sách').click();
  });

  await step('Nhắc sao lưu sau một tuần, sao lưu xong thì thôi', async () => {
    const reminder = page.getByText('1 cuộc họp chưa được sao lưu');
    assert.equal(await reminder.count(), 0, 'vừa họp xong thì chưa nhắc');
    await page.evaluate(() => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + 8 * 86_400_000;
    });
    await page.locator('.cuoc').last().locator('.cuoc-mo').click();
    await page.getByLabel('Về danh sách').click();
    await reminder.waitFor();
    await page.screenshot({ path: join(shots, '9b-nhac-sao-luu.png') });
    const parent = join(temp, 'sao-luu-nhac');
    mkdirSync(parent);
    await answerDialog('showOpenDialog', parent);
    await page.getByRole('button', { name: 'Sao lưu ra thư mục' }).click();
    await reminder.waitFor({ state: 'detached' });
    // Trả lại đồng hồ thật cho các bước sau.
    await page.reload();
    await page.locator('.cuoc').first().waitFor();
  });

  await step('Sao lưu rồi xóa, sau đó lấy lại được', async () => {
    const parent = join(temp, 'sao-luu');
    mkdirSync(parent);
    await answerDialog('showOpenDialog', parent);
    await page.getByLabel('Cài đặt').click();
    await page.screenshot({ path: join(shots, '10-cai-dat.png') });
    await page.getByRole('button', { name: 'Sao lưu ra thư mục' }).click();
    const note = page.getByText(/Đã sao lưu \d+ cuộc họp vào/);
    await note.waitFor();
    const folder = (await note.innerText()).split(' vào ')[1]!;
    assert.ok(existsSync(join(folder, 'du-lieu.json')));
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    const before = await page.locator('.cuoc').count();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('.cuoc').last().getByRole('button', { name: /^Xóa/ }).click();
    await page.waitForFunction((count) => document.querySelectorAll('.cuoc').length === count - 1, before);
    await answerDialog('showOpenDialog', folder);
    await page.getByLabel('Cài đặt').click();
    await page.getByRole('button', { name: 'Lấy lại từ bản sao lưu' }).click();
    await page.getByText(`Đã nhận lại ${before} cuộc họp`).waitFor();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.equal(await page.locator('.cuoc').count(), before);
    await page.locator('.cuoc').last().locator('.cuoc-mo').click();
    await page.getByRole('heading', { name: 'Đã chốt' }).waitFor();
    await page.getByLabel('Về danh sách').click();
  });

  await step('Kho dữ liệu trên đĩa đã mã hóa', async () => {
    const file = readFileSync(join(data, 'du-lieu', 'rere.db'));
    assert.notEqual(file.subarray(0, 15).toString(), 'SQLite format 3');
    assert.equal(file.includes(Buffer.from('ngân sách')), false);
  });

  await step('Quá giờ và còn 10 phút: app nhắc mọi mục chưa chốt', async () => {
    await page.getByRole('button', { name: 'Tạo cuộc họp từ mẫu' }).click();
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.locator('.dau-gio', { hasText: 'còn 45 phút' }).waitFor();
    const forward = (minutes: number) =>
      page.evaluate((ms) => {
        const real = Date.now.bind(Date);
        Date.now = () => real() + ms;
      }, minutes * 60_000);
    await forward(16);
    await page.getByRole('alert').getByText('“Ngân sách Q1” đã quá giờ, còn 2 mục chưa xử lý').waitFor();
    await forward(20);
    await page.getByRole('alert').getByText('Sắp hết giờ, còn 2 mục chưa chốt được').waitFor();
    await page.screenshot({ path: join(shots, '11-sap-het-gio.png') });
    await page.getByLabel(/Về danh sách/).click();
  });
} finally {
  await app.close().catch(() => {});
  finish();
}
