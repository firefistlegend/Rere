import { useEffect, useRef } from 'react';

const WIDTH = 320;
const HEIGHT = 200;
type Color = readonly [number, number, number];
interface Water {
  deep: Color;
  shallow: Color;
  warm: Color;
  light: Color;
  /** Vệt sáng dưới đáy nước rõ tới đâu. */
  shine: number;
}
const DAY: Water = { deep: [168, 205, 210], shallow: [226, 238, 238], warm: [250, 240, 224], light: [255, 255, 255], shine: 0.85 };
const NIGHT: Water = { deep: [6, 20, 26], shallow: [14, 46, 54], warm: [58, 40, 20], light: [92, 176, 178], shine: 0.26 };

/**
 * Nền của app: ánh sáng xuyên qua nước, để kính có thứ mà bẻ. Vẽ đúng một lần, không chuyển động,
 * vì lúc họp máy còn phải ghi âm, chép lời và chạy cuộc gọi.
 */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const draw = () => ref.current && paint(ref.current, dark.matches ? NIGHT : DAY);
    draw();
    dark.addEventListener('change', draw);
    return () => dark.removeEventListener('change', draw);
  }, []);
  return (
    <>
      <canvas ref={ref} className="nen" width={WIDTH} height={HEIGHT} aria-hidden="true" />
      <div className="mep" aria-hidden="true" />
      <div className="mep-keo" aria-hidden="true" />
    </>
  );
}

function paint(canvas: HTMLCanvasElement, water: Water): void {
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(WIDTH, HEIGHT);
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let column = 0; column < WIDTH; column += 1) {
      const across = column / WIDTH;
      const down = row / HEIGHT;
      const depth = smooth(0.5 + 0.34 * Math.sin(across * 3.4 + down * 2.1 + 0.6) + 0.3 * Math.cos(down * 3.6 - across * 1.7));
      const sun = smooth(0.95 - Math.hypot((across - 1) * 1.4, down - 1.05) * 1.6);
      const glow = caustic(across * 7.4 + 1.2, down * 4.6 + 0.4) * water.shine;
      const at = (row * WIDTH + column) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const base = mix(mix(water.deep[channel]!, water.shallow[channel]!, depth), water.warm[channel]!, sun);
        image.data[at + channel] = mix(base, water.light[channel]!, glow);
      }
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const smooth = (value: number) => {
  const part = Math.max(0, Math.min(1, value));
  return part * part * (3 - 2 * part);
};

/** Công thức dưới đây chỉ cho mạng vệt sáng mảnh khi tính ở xa gốc tọa độ. */
const FAR = 250;

/** Mạng vệt sáng của mặt nước gợn. */
function caustic(across: number, down: number): number {
  const x = across - FAR;
  const y = down - FAR;
  let bentX = x;
  let bentY = y;
  let sum = 1;
  for (let layer = 1; layer <= 4; layer += 1) {
    const time = 23 * (1 - 3.5 / layer);
    const nextX = x + Math.cos(time - bentX) + Math.sin(time + bentY);
    bentY = y + Math.sin(time - bentY) + Math.cos(time + bentX);
    bentX = nextX;
    sum += 1 / Math.hypot(x / (Math.sin(bentX + time) / 0.005), y / (Math.cos(bentY + time) / 0.005));
  }
  return Math.min(1, Math.abs(1.17 - (sum / 4) ** 1.4) ** 8);
}
