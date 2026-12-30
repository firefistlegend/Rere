import type { HTMLAttributes, RefObject } from 'react';
import { useEffect, useRef } from 'react';

/** Phần mép cong của tấm kính, nơi hình phía sau bị bẻ. */
const BEZEL = 20;
const BASE = 6;
const STEPS = 128;
const INDEX = 1.5;
/** Tấm lớn thì đợi kéo cửa sổ xong mới tính lại. */
const LARGE = 90_000;

/** Tia sáng qua mép kính lồi bị lệch bao nhiêu, tính từ mép (0) vào hết phần cong (STEPS), theo định luật Snell. */
const BEND = Array.from({ length: STEPS + 1 }, (_, step) => {
  const rest = 1 - step / STEPS;
  const height = (1 - rest ** 4) ** 0.25;
  const slope = step === 0 ? 50 : rest ** 3 / (1 - rest ** 4) ** 0.75;
  const incoming = Math.atan(slope);
  return (height * BEZEL + BASE) * Math.tan(incoming - Math.asin(Math.sin(incoming) / INDEX));
});
const MOST = Math.max(...BEND);

/**
 * Bản đồ độ lệch cho một tấm kính bo góc: kênh đỏ là lệch ngang, kênh lục là lệch dọc, 128 là không lệch.
 * Mọi điểm đều lấy hình từ phía trong tấm kính, vì trình duyệt chỉ cho thấy phần nền nằm ngay sau nó.
 */
function lensMap(width: number, height: number, radius: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'rgb(128 128 128)';
  context.fillRect(0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const depth = Math.max(BEZEL, radius);
  for (let y = 0; y < height; y += 1) {
    const inner = y >= depth && y < height - depth;
    for (let x = 0; x < width; x += 1) {
      if (inner && x === depth && width > depth * 2) x = width - depth;
      const fromX = x + 0.5 - width / 2;
      const fromY = y + 0.5 - height / 2;
      const cornerX = Math.abs(fromX) - width / 2 + radius;
      const cornerY = Math.abs(fromY) - height / 2 + radius;
      let edge: number;
      let alongX = 0;
      let alongY = 0;
      if (cornerX > 0 && cornerY > 0) {
        const length = Math.hypot(cornerX, cornerY);
        edge = radius - length;
        alongX = cornerX / length;
        alongY = cornerY / length;
      } else if (cornerX > cornerY) {
        edge = radius - cornerX;
        alongX = 1;
      } else {
        edge = radius - cornerY;
        alongY = 1;
      }
      if (edge < 0 || edge >= BEZEL) continue;
      const bend = (127 * BEND[Math.round((edge / BEZEL) * STEPS)]!) / MOST;
      const at = (y * width + x) * 4;
      image.data[at] = 128 - bend * alongX * Math.sign(fromX);
      image.data[at + 1] = 128 - bend * alongY * Math.sign(fromY);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

const SVG = 'http://www.w3.org/2000/svg';
let shelf: SVGSVGElement | null = null;
let made = 0;

function lensFilter(map: string, width: number, height: number): SVGFilterElement {
  if (!shelf) {
    shelf = document.createElementNS(SVG, 'svg');
    shelf.setAttribute('class', 'kho-kinh');
    shelf.setAttribute('aria-hidden', 'true');
    document.body.append(shelf);
  }
  const filter = document.createElementNS(SVG, 'filter');
  const size = { x: '0', y: '0', width: String(width), height: String(height) };
  const set = (node: Element, values: Record<string, string>) => Object.entries(values).forEach(([name, value]) => node.setAttribute(name, value));
  set(filter, { id: `kinh-${(made += 1)}`, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', ...size });
  const image = document.createElementNS(SVG, 'feImage');
  set(image, { href: map, result: 'thau-kinh', preserveAspectRatio: 'none', ...size });
  const bend = document.createElementNS(SVG, 'feDisplacementMap');
  set(bend, { in: 'SourceGraphic', in2: 'thau-kinh', scale: String(MOST * 2), xChannelSelector: 'R', yChannelSelector: 'G' });
  filter.append(image, bend);
  shelf.append(filter);
  return filter;
}

/** Biến phần tử thành tấm kính: hình phía sau bị bẻ ở mép. Phần màu, độ mờ và viền sáng nằm trong lớp `kinh` của CSS. */
export function useGlass(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let filter: SVGFilterElement | null = null;
    let timer = 0;
    let shape = '';
    const fit = async () => {
      const { offsetWidth: width, offsetHeight: height } = element;
      const radius = Math.min(Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, width / 2, height / 2);
      const next = `${width} ${height} ${radius}`;
      if (next === shape || width === 0 || height === 0) return;
      shape = next;
      const map = lensMap(width, height, radius);
      const image = new Image();
      image.src = map;
      await image.decode().catch(() => {});
      // Trong lúc chờ, tấm kính đã đổi cỡ hoặc đã bị gỡ.
      if (shape !== next) return;
      const old = filter;
      filter = lensFilter(map, width, height);
      element.style.setProperty('--be', `url(#${filter.id})`);
      old?.remove();
    };
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      const large = element.offsetWidth * element.offsetHeight > LARGE;
      if (shape && large) {
        // Bản đồ sai cỡ làm hình méo, nên tạm bỏ phần bẻ cho tới khi tính lại.
        element.style.removeProperty('--be');
        shape = '';
        timer = window.setTimeout(() => void fit(), 150);
      } else void fit();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      shape = 'da-go';
      filter?.remove();
    };
  }, [ref]);
}

type GlassProps = HTMLAttributes<HTMLElement> & { as?: 'div' | 'header' | 'section' | 'nav' | 'aside' };

export function Glass({ as = 'div', className = '', ...rest }: GlassProps) {
  const ref = useRef<HTMLDivElement>(null);
  useGlass(ref);
  const Tag = as as 'div';
  return <Tag ref={ref} className={`kinh ${className}`} {...rest} />;
}
