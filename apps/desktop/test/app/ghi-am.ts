/**
 * Ghi âm và chép lời trong app thật: đưa một file m4a vào, rồi ghi trực tiếp bằng micro giả phát lại đúng đoạn đó.
 * Đoạn mẫu do máy đọc, không phải tiếng của người thật.
 */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { closeBar, data, failures, finish, launch, shots, stepper, temp } from './harness.ts';

const SAMPLE = resolve(import.meta.dirname, '../am-thanh/hop-mau.m4a');
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
/** Máy chậm mấy cũng phải chép xong đoạn nửa phút trong chừng này. */
const HEARING = { timeout: 45_000 };

let { app, page } = await launch();
const step = stepper(() => page);
const card = (text: string) => page.locator('.the', { hasText: text });
/** Câu nghe được nằm trong ô sửa được, nên đọc giá trị của ô. */
const suggestions = () => page.locator('.nghe textarea').evaluateAll((boxes) => boxes.map((box) => (box as HTMLTextAreaElement).value));
const cardWith = async (word: string) => {
  const rows = await suggestions();
  const index = rows.findIndex((row) => fold(row).includes(word));
  assert.ok(index >= 0, `không thấy câu có “${word}” trong: ${rows.join(' | ')}`);
  return page.locator('.nghe').nth(index);
};
const files = () => {
  const root = join(data, 'du-lieu', 'files');
  return existsSync(root) ? readdirSync(root).flatMap((folder) => readdirSync(join(root, folder)).map((name) => join(root, folder, name))) : [];
};
const mic = join(temp, 'micro-gia.wav');

try {
  await step('Mở file ghi âm từ điện thoại: có cuộc họp mới, đúng tên, và chép lời xong', async () => {
    await page.getByLabel('Chọn file ghi âm').setInputFiles(SAMPLE);
    assert.equal(await page.getByLabel('Tên cuộc họp').inputValue(), 'hop-mau');
    await page.getByRole('button', { name: 'Xem lời thoại' }).waitFor(HEARING);
    await page.getByText('Đang chép lời').waitFor({ state: 'detached', ...HEARING });
    await page.getByRole('button', { name: 'Xem lời thoại' }).click();
    const text = await page.locator('.loi-thoai').innerText();
    console.log(`        ${text.replace(/\n+/g, ' / ')}`);
    assert.match(fold(text), /ngan sach la 20 trieu/);
    assert.match(fold(text), /bao gia kho/);
    assert.match(text, /miền Trung/, 'TinyASR phải viết hoa tên riêng');
    assert.match(text, /\?/, 'TinyASR phải có dấu hỏi');
    await page.screenshot({ path: join(shots, 'ghi-1-loi-thoai.png') });
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.notEqual(await page.getByLabel('Ngày giờ họp').inputValue(), '', 'giờ họp phải lấy theo file');
    copyFileSync(files().find((path) => path.endsWith('.wav'))!, mic);
  });

  await step('Đổi bộ chép lời trong Cài đặt: file sau được chép bằng VietASR, rồi đổi lại được', async () => {
    const id = () => page.evaluate(async () => (await window.rere.listMeetings()).toSorted((a, b) => b.createdAt - a.createdAt)[0]!.id);
    const first = await id();
    const pick = async (name: string) => {
      await page.getByLabel('Về danh sách').click();
      await page.getByLabel('Cài đặt').click();
      const row = page.locator('.model li', { hasText: name });
      await row.getByRole('button', { name: `Dùng ${name}` }).click();
      await row.getByText('Đang dùng').waitFor();
      await page.screenshot({ path: join(shots, `ghi-1b-${name}.png`) });
      await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    };
    await pick('VietASR');
    await page.getByLabel('Chọn file ghi âm').setInputFiles(SAMPLE);
    await page.getByRole('button', { name: 'Xem lời thoại' }).waitFor(HEARING);
    await page.getByText('Đang chép lời').waitFor({ state: 'detached', ...HEARING });
    await page.getByRole('button', { name: 'Xem lời thoại' }).click();
    const text = await page.locator('.loi-thoai').innerText();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.match(fold(text), /ngan sach la 20 trieu/);
    assert.doesNotMatch(text, /[?]|miền Trung/, 'VietASR không viết hoa và không chấm câu');
    await pick('TinyASR');
    await page.evaluate(async (meeting) => window.rere.deleteMeeting(meeting), await id());
    assert.equal(await id(), first);
    await page.getByRole('button', { name: /hop-mau/ }).first().click();
  });

  await step('Nghe lại được bản ghi, tua được tới giữa', async () => {
    await page.getByRole('button', { name: 'Nghe “hop-mau.m4a”' }).click();
    await page.getByRole('button', { name: 'Dừng phát' }).waitFor();
    await page.getByRole('button', { name: 'Dừng phát' }).click();
    await page.screenshot({ path: join(shots, 'ghi-2-soan.png') });
  });

  await step('Vào họp: app liệt kê điều nghe thấy mà chưa ghi, bỏ qua câu trò chuyện', async () => {
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách và lịch giao kho');
    await page.getByLabel('Thêm topic hoặc dán agenda').fill('Ngân sách');
    await page.keyboard.press('Enter');
    await page.getByLabel('Thêm người dự').fill('Hà, Minh');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.locator('.nghe').first().waitFor();
    const rows = (await suggestions()).map(fold);
    console.log(`        ${rows.join(' / ')}`);
    assert.ok(rows.some((row) => row.includes('chot ngan sach')), 'thiếu quyết định');
    assert.ok(rows.some((row) => row.includes('bao gia')), 'thiếu việc cần làm');
    assert.ok(!rows.some((row) => row.includes('pho') || row.includes('cam on')), 'có câu trò chuyện');
    await page.screenshot({ path: join(shots, 'ghi-3-hop.png') });
  });

  await step('Nhận một câu thì thành ghi chú có người và nút nghe lại; bỏ một câu thì mất khỏi danh sách', async () => {
    const before = await page.locator('.nghe').count();
    await (await cardWith('bao gia')).getByRole('button', { name: 'Ghi vào' }).click();
    const task = page.locator('.viec', { hasText: /báo giá/i });
    await task.waitFor();
    assert.match(await task.innerText(), /^Minh\s+gửi báo giá/);
    await page.locator('.dong-go .ghi').first().getByRole('button', { name: 'Nghe lại đoạn này' }).waitFor();
    await (await cardWith('thieu xe')).getByRole('button', { name: 'Bỏ' }).click();
    await page.waitForFunction((count) => document.querySelectorAll('.nghe').length === count - 2, before);
    await page.getByRole('button', { name: 'Lấy lại' }).click();
    await page.waitForFunction((count) => document.querySelectorAll('.nghe').length === count - 1, before);
  });

  await step('Quyết định nghe được không tự chốt mục nào', async () => {
    await page.getByLabel('Ghi điều vừa nói').fill('? Tổng ngân sách là bao nhiêu');
    await page.keyboard.press('Enter');
    const item = card('Tổng ngân sách là bao nhiêu?');
    await item.waitFor();
    await (await cardWith('chot ngan sach')).getByRole('button', { name: 'Ghi vào' }).click();
    await item.getByText('Chờ chốt').waitFor();
    assert.doesNotMatch(await item.innerText(), /Đã chốt/);
    await page.screenshot({ path: join(shots, 'ghi-3b-doi-chieu.png') });
  });

  await app.close();
  // macOS nhốt tiến trình âm thanh trong hộp cát, nên micro giả không đọc được file mẫu và chỉ phát im lặng. Chỉ mở hộp cát khi kiểm thử.
  const unboxed = process.platform === 'darwin' ? ['--disable-features=AudioServiceSandbox'] : [];
  ({ app, page } = await launch('--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, ...unboxed));

  // Máy ảo macOS không có ai bấm Cho phép. Hỏi thật trước; không ai trả lời thì cho qua để thử phần còn lại.
  if (process.platform === 'darwin') {
    const answer = await app.evaluate(({ systemPreferences }) =>
      Promise.race([systemPreferences.askForMediaAccess('microphone').then(String), new Promise<string>((done) => setTimeout(() => done('không ai trả lời'), 5000))]),
    );
    console.log(`        macOS hỏi quyền micro: ${answer}`);
    if (answer !== 'true') {
      await app.evaluate(({ systemPreferences }) => {
        systemPreferences.askForMediaAccess = async () => true;
      });
    }
  }

  await step('Ghi âm trực tiếp: phải xác nhận xin phép trước', async () => {
    await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
    await page.getByLabel('Tên cuộc họp').fill('Họp ghi âm');
    await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách');
    await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
    await page.getByRole('button', { name: 'Ghi âm' }).click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.getByRole('button', { name: 'Bắt đầu ghi' }).isDisabled(), true);
    await dialog.getByLabel(/đã đồng ý cho ghi âm/).check();
    await page.screenshot({ path: join(shots, 'ghi-4-xin-phep.png') });
    await dialog.getByRole('button', { name: 'Bắt đầu ghi' }).click();
    await page.getByRole('group', { name: 'Đang ghi âm' }).waitFor();
  });

  await step('Vừa ghi vừa chép lời, và file trên đĩa dài thêm trong lúc ghi', async () => {
    await page.waitForTimeout(4000);
    const live = files().toSorted((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]!;
    const sound = readFileSync(live).subarray(44);
    let peak = 0;
    for (let at = 0; at + 1 < sound.length; at += 2) peak = Math.max(peak, Math.abs(sound.readInt16LE(at)));
    console.log(`        4 giây đầu ghi được ${sound.length} byte, to nhất ${((peak / 32768) * 100).toFixed(1)}%`);
    assert.ok(peak > 1000, 'bản ghi im lặng');
    await page.locator('.vua-nghe li').first().waitFor(HEARING);
    const size = statSync(live).size;
    await page.waitForTimeout(2500);
    const later = statSync(live).size;
    assert.ok(later - size > 32_000 && later - size < 160_000, `thêm ${later - size} byte trong 2,5 giây`);
    assert.equal(readFileSync(live).readUInt32LE(40) > 0, true);
    // Không được rơi tiếng: âm thanh trên đĩa phải dài bằng giờ thật, kể cả khi màn hình vừa bị khựng 3 giây.
    await page.evaluate(() => {
      const until = performance.now() + 3000;
      while (performance.now() < until);
    });
    await page.waitForTimeout(2000);
    const startedAt = await page.evaluate(async () => {
      const { live: now } = await window.rere.recordStatus();
      return (await window.rere.openDoc(now!.meetingId))!.tables.recording[now!.id]!.value.startedAt;
    });
    const real = Date.now() - startedAt;
    const written = (statSync(live).size - 44) / 32;
    console.log(`        ghi được ${(written / 1000).toFixed(1)} trên ${(real / 1000).toFixed(1)} giây`);
    assert.ok(Math.abs(real - written) < 1500, 'âm thanh trên đĩa không khớp giờ thật');
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLTextAreaElement>('.nghe textarea')].some((box) => /ngân sách/i.test(box.value)), null, HEARING);
    await page.screenshot({ path: join(shots, 'ghi-5-dang-ghi.png') });
    const resize = (width: number, height: number) =>
      app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [width, height]);
    await resize(940, 620);
    await page.waitForFunction(() => window.innerWidth <= 945);
    await page.screenshot({ path: join(shots, 'ghi-5b-cua-so-hep.png') });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'cửa sổ hẹp bị tràn ngang');
    for (const name of ['Dừng ghi', 'Thanh nổi', 'Kết thúc']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      assert.ok(box.x >= 0 && box.x + box.width <= 940 && box.height < 50, `nút ${name} bị đẩy ra ngoài hoặc xuống dòng`);
    }
    await resize(1280, 820);
  });

  await step('Rời màn hình họp và mở thanh nổi thì vẫn ghi; dừng được từ thanh nổi', async () => {
    const opened = app.waitForEvent('window');
    await page.getByRole('button', { name: 'Thanh nổi' }).click();
    const bar = await opened;
    await bar.getByRole('button', { name: /Đang ghi âm/ }).waitFor();
    await bar.waitForTimeout(400);
    await bar.screenshot({ path: join(shots, 'ghi-6-thanh-noi.png') });
    await page.getByLabel(/Về danh sách/).click();
    await page.waitForTimeout(600);
    await bar.getByRole('button', { name: /Đang ghi âm/ }).click();
    await bar.getByRole('button', { name: /Đang ghi âm/ }).waitFor({ state: 'detached' });
    await closeBar(bar);
    await page.getByRole('button', { name: /Họp ghi âm/ }).first().click();
    await page.getByRole('button', { name: 'Ghi âm' }).waitFor();
  });

  await step('Họp online: chọn thu cả âm thanh của máy; máy không cho thì báo rõ và vẫn ghi micro', async () => {
    await page.getByRole('button', { name: 'Ghi âm' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Micro và âm thanh của máy/).check();
    await dialog.getByRole('button', { name: 'Bắt đầu ghi' }).click();
    const started = await page.getByRole('group', { name: 'Đang ghi âm' }).waitFor({ timeout: 20_000 }).then(() => true, () => false);
    if (!started && process.platform === 'darwin') {
      console.log('        CHƯA THỬ ĐƯỢC: macOS đang chờ người bấm cho quyền thu âm thanh của máy');
      await page.reload();
      await page.getByRole('button', { name: /Họp ghi âm/ }).first().click();
      return;
    }
    assert.ok(started, 'không bắt đầu ghi được');
    const source = await page.evaluate(async () => {
      const { live } = await window.rere.recordStatus();
      const doc = await window.rere.openDoc(live!.meetingId);
      return doc!.tables.recording[live!.id]!.value.source;
    });
    const warned = (await page.getByText('Chưa thu được âm thanh của máy').count()) > 0;
    console.log(`        máy này: ${source === 'mic_may' ? 'thu được cả âm thanh của máy' : 'chỉ thu được micro'}`);
    assert.equal(source === 'mic', warned, 'chỉ có micro thì phải báo');
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Dừng ghi' }).click();
    await page.getByRole('button', { name: 'Ghi âm' }).waitFor();
    // Dọn bản ghi này để các bước sau đếm cho dễ.
    await page.evaluate(async () => {
      const [meeting] = (await window.rere.listMeetings()).filter((row) => row.title === 'Họp ghi âm');
      const doc = await window.rere.openDoc(meeting!.id);
      const last = Object.values(doc!.tables.recording).toSorted((a, b) => b.value.startedAt - a.value.startedAt)[0]!;
      await window.rere.removeRecording(meeting!.id, last.value.id, true);
    });
  });

  await step('App bị tắt đột ngột khi đang ghi: mở lại vẫn còn bản ghi và chép lời nốt', async () => {
    await page.getByRole('button', { name: 'Ghi âm' }).click();
    assert.equal(await page.getByRole('dialog').getByLabel(/đã đồng ý cho ghi âm/).isChecked(), true, 'đã xin phép rồi thì không hỏi lại');
    await page.getByRole('dialog').getByRole('button', { name: 'Bắt đầu ghi' }).click();
    await page.getByRole('group', { name: 'Đang ghi âm' }).waitFor();
    await page.waitForTimeout(6000);
    const gone = new Promise((done) => app.process().once('exit', done));
    // Trên Windows, app.process() là cmd.exe đứng ngoài: tắt nó thì app vẫn sống. Phải tắt đúng tiến trình của app.
    process.kill(await app.evaluate(() => process.pid), 'SIGKILL');
    await gone;
    ({ app, page } = await launch());
    await page.getByRole('button', { name: /Họp ghi âm/ }).first().click();
    await page.getByText('Đang chép lời').waitFor({ state: 'detached', ...HEARING });
    await page.getByRole('button', { name: 'Kết thúc', exact: true }).click();
    const all = page.getByRole('dialog').getByRole('button', { name: 'Đánh dấu tất cả là chưa giải quyết' });
    if (await all.count()) await all.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Kết thúc và xem recap' }).click();
    await page.locator('.ban-ghi li').nth(1).waitFor();
    const second = await page.locator('.ban-ghi li').nth(1).locator('small').innerText();
    const seconds = Number(/^00:(\d\d)/.exec(second)?.[1]);
    assert.ok(seconds >= 4 && seconds <= 12, `bản ghi thứ hai: ${second}`);
    await page.screenshot({ path: join(shots, 'ghi-7-recap.png') });
  });

  await step('Xóa âm thanh thì file biến mất, lời thoại vẫn còn', async () => {
    const before = files().length;
    page.once('dialog', (dialog) => void dialog.accept().catch(() => {}));
    await page.locator('.ban-ghi li').first().getByRole('button', { name: /Xóa âm thanh/ }).click();
    await page.getByText(/đã xóa âm thanh/).waitFor();
    assert.equal(files().length, before - 1);
    await page.getByRole('button', { name: 'Xem lời thoại' }).click();
    assert.ok((await page.locator('.loi-thoai li').count()) > 0);
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  });

  await step('Xóa cuộc họp thì âm thanh cũng bị xóa', async () => {
    await page.getByLabel('Về danh sách').click();
    page.once('dialog', (dialog) => void dialog.accept().catch(() => {}));
    await page.getByRole('button', { name: 'Xóa Họp ghi âm' }).click();
    await page.getByText('Đã xóa "Họp ghi âm"').waitFor();
    assert.equal(files().length, 1, 'chỉ còn âm thanh của cuộc họp kia');
  });

  await step('Sao lưu rồi khôi phục thì âm thanh còn nguyên và nghe được', async () => {
    const [sound] = files();
    const before = readFileSync(sound!);
    const pick = (folder: string) =>
      app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, folder);
    await pick(temp);
    const backup = (await page.evaluate(() => window.rere.backup()))!;
    const id = await page.evaluate(async () => {
      const meeting = (await window.rere.listMeetings()).find((row) => row.title === 'hop-mau')!;
      await window.rere.deleteMeeting(meeting.id);
      return meeting.id;
    });
    assert.equal(existsSync(sound!), false);
    await pick(backup.folder);
    await page.evaluate(() => window.rere.restore());
    assert.ok(readFileSync(sound!).equals(before));
    const seconds = await page.evaluate(async (meetingId) => {
      const doc = await window.rere.openDoc(meetingId);
      const audio = new Audio(`rere-am://nghe/${meetingId}/${Object.keys(doc!.tables.recording)[0]}`);
      return new Promise<number>((done) => {
        audio.onloadedmetadata = () => done(audio.duration);
        audio.onerror = () => done(-1);
      });
    }, id);
    assert.ok(seconds > 20, `độ dài đọc được: ${seconds}`);
  });
} finally {
  await app.close().catch(() => {});
  finish();
}
