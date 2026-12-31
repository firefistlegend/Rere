import { createHash } from 'node:crypto';

/** Tải một file đã ghim mã kiểm tra: khác một byte là dừng. */
export async function download({ url, sha256 }: { url: string; sha256: string }): Promise<Buffer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`máy chủ trả lỗi ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(body).digest('hex') !== sha256) throw new Error('file tải về không khớp mã kiểm tra');
      return body;
    } catch (error) {
      if (attempt === 4) throw new Error(`Chưa tải được ${url}: ${(error as Error).message}`);
      await new Promise((resume) => setTimeout(resume, attempt * 3000));
    }
  }
}
