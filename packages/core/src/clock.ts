/**
 * Đồng hồ lai (hybrid logical clock): mỗi mốc là một chuỗi so sánh được theo thứ tự chữ,
 * dạng `<ms 13 chữ số>-<đếm 5 chữ số>-<máy>`. Nhờ vậy hai máy lệch giờ vẫn xếp thứ tự thống nhất.
 */
export type Stamp = string;

export class Clock {
  private ms = 0;
  private count = 0;

  constructor(
    readonly device: string,
    private readonly wall: () => number = Date.now,
  ) {}

  now(): Stamp {
    const wall = this.wall();
    if (wall > this.ms) {
      this.ms = wall;
      this.count = 0;
    } else {
      this.count += 1;
    }
    return format(this.ms, this.count, this.device);
  }

  /** Ghi nhận mốc của máy khác hoặc mốc đã lưu, để mốc tiếp theo luôn lớn hơn. */
  observe(stamp: Stamp): void {
    const ms = stampMs(stamp);
    const count = Number(stamp.slice(14, 19));
    if (ms > this.ms || (ms === this.ms && count > this.count)) {
      this.ms = ms;
      this.count = count;
    }
  }
}

function format(ms: number, count: number, device: string): Stamp {
  return `${String(ms).padStart(13, '0')}-${String(count).padStart(5, '0')}-${device}`;
}

export function stampMs(stamp: Stamp): number {
  return Number(stamp.slice(0, 13));
}
