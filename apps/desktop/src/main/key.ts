import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { safeStorage } from 'electron';

/**
 * Khóa mã hóa kho dữ liệu. Khóa được niêm bằng nơi giữ khóa của hệ điều hành
 * (Keychain trên macOS, DPAPI trên Windows), nên chép file dữ liệu sang máy khác thì không đọc được.
 * Không mở được khóa cũ thì báo lỗi, không bao giờ tạo khóa mới đè lên: làm vậy là mất dữ liệu.
 */
export async function databaseKey(path: string): Promise<string> {
  // App phát hành cho Windows và macOS. Linux chỉ dùng để phát triển và chạy kiểm thử, có thể không có nơi giữ khóa.
  if (process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true);
  if (existsSync(path)) return (await safeStorage.decryptStringAsync(readFileSync(path))).result;
  const key = randomBytes(32).toString('hex');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, await safeStorage.encryptStringAsync(key), { mode: 0o600 });
  return key;
}
