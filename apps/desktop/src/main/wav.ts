import { closeSync, fdatasyncSync, openSync, readSync, statSync, writeSync } from 'node:fs';

/** Mọi bản ghi được lưu cùng một dạng: WAV 16 kHz, một kênh, 16 bit. Đúng dạng model chép lời cần, khoảng 115 MB mỗi giờ. */
export const RATE = 16_000;
const HEADER = 44;
const BYTES_PER_MS = (RATE * 2) / 1000;

export const bytesToMs = (bytes: number) => Math.floor(bytes / BYTES_PER_MS);

/**
 * Ghi âm thẳng xuống đĩa theo từng mẩu. Phần đầu file được sửa lại sau mỗi mẩu, nên app hay máy có tắt đột ngột
 * thì file vẫn mở được bình thường, chỉ thiếu vài giây cuối.
 */
export class WavWriter {
  private readonly fd: number;
  private bytes = 0;
  private syncedAt = 0;

  constructor(readonly path: string) {
    this.fd = openSync(path, 'wx');
    writeSync(this.fd, header(0), 0, HEADER, 0);
  }

  get dataBytes(): number {
    return this.bytes;
  }

  get ms(): number {
    return bytesToMs(this.bytes);
  }

  append(chunk: Uint8Array): void {
    writeSync(this.fd, chunk, 0, chunk.byteLength, HEADER + this.bytes);
    this.bytes += chunk.byteLength;
    writeSync(this.fd, header(this.bytes), 0, HEADER, 0);
    if (this.bytes - this.syncedAt >= RATE * 2 * 5) {
      fdatasyncSync(this.fd);
      this.syncedAt = this.bytes;
    }
  }

  close(): void {
    closeSync(this.fd);
  }
}

function header(dataBytes: number): Buffer {
  const head = Buffer.alloc(HEADER);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + dataBytes, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(dataBytes, 40);
  return head;
}

/** Số byte âm thanh trong file, tính theo cỡ file thật chứ không theo phần đầu file. */
export function wavBytes(path: string): number {
  return Math.max(0, Math.floor((statSync(path).size - HEADER) / 2) * 2);
}

/** Đọc một đoạn âm thanh thành số thực từ -1 đến 1. */
export function readSamples(fd: number, fromByte: number, bytes: number): Float32Array {
  const buffer = Buffer.alloc(bytes);
  const read = readSync(fd, buffer, 0, bytes, HEADER + fromByte);
  const samples = new Float32Array(Math.floor(read / 2));
  for (let index = 0; index < samples.length; index += 1) samples[index] = buffer.readInt16LE(index * 2) / 32_768;
  return samples;
}
