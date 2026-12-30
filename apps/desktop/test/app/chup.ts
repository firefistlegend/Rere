import type { ElectronApplication } from 'playwright-core';
import { finish, launch, pasteInto } from './harness.ts';

async function print(app: ElectronApplication, name: string): Promise<void> {
  const jpeg = await app.evaluate(async ({ desktopCapturer, screen }) => {
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: size.width * scaleFactor, height: size.height * scaleFactor } });
    const image = source!.thumbnail;
    return `${size.width}x${size.height}@${scaleFactor} ${(image.getSize().width > 1500 ? image.resize({ width: 1500 }) : image).toJPEG(68).toString('base64')}`;
  });
  const [size, body] = jpeg.split(' ');
  console.log(`ANH-DAU ${name} ${size}`);
  for (let at = 0; at < body!.length; at += 3000) console.log(`ANH ${name} ${body!.slice(at, at + 3000)}`);
}
const { app, page } = await launch();
const theme = (value: 'light' | 'dark') => app.evaluate(({ nativeTheme }, next) => void (nativeTheme.themeSource = next), value);
await theme('light');
await page.emulateMedia({ colorScheme: null, contrast: null, reducedMotion: null });
console.log('GIAM TRONG SUOT', await page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches));
await page.getByRole('button', { name: 'Cuộc họp mới' }).click();
await page.getByLabel('Tên cuộc họp').fill('Chốt kế hoạch Q1');
await page.getByRole('textbox', { name: 'Outcome bắt buộc' }).fill('Chốt ngân sách và ngày giao hàng đầu tiên của quý 1');
await pasteInto(page.getByLabel('Thêm topic hoặc dán agenda'), 'Ngân sách Q1 | 15p | output: con số ngân sách được duyệt\n  Tổng ngân sách là bao nhiêu?\n  Ai duyệt nếu vượt mức?\nKế hoạch giao hàng | 20p\n  Kho kịp giao trước ngày nào?');
await page.waitForTimeout(800);
await print(app, 'soan');
await page.waitForTimeout(1500);
await print(app, 'soan-2');
await page.getByRole('button', { name: 'Bắt đầu họp' }).click();
await page.getByLabel('Ghi điều vừa nói').fill('Lan: tổng ngân sách 300 triệu'); await page.keyboard.press('Enter');
const opened = app.waitForEvent('window');
await page.getByRole('button', { name: 'Thanh nổi' }).click();
const bar = await opened;
await bar.getByText('Vừa ghi').waitFor();
await bar.emulateMedia({ colorScheme: null, contrast: null, reducedMotion: null });
await bar.waitForTimeout(1500);
await print(app, 'thanh-noi');
await app.evaluate(async ({ BrowserWindow }) => {
  const slide = new BrowserWindow({ x: 0, y: 0, width: 1400, height: 700, frame: false });
  await slide.loadURL('data:text/html,<body style="margin:0;height:100vh;font:700 60px sans-serif;color:white;background:linear-gradient(100deg,%23e4572e,%23f3a712 40%,%232e86ab 70%,%23a23b72)"><p style="padding:40px;margin:0">Doanh thu quy 4 tang 18% so voi cung ky, vuot ke hoach nam. Doanh thu quy 4 tang 18% so voi cung ky, vuot ke hoach nam.</p>');
});
await bar.waitForTimeout(1500);
await print(app, 'tren-slide');
await theme('dark');
await page.waitForTimeout(1500);
await print(app, 'thanh-noi-toi');
await app.close();
finish();
