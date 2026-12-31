/**
 * Model TinyASR đi kèm một bộ lọc tiếng nói. Mức gốc của bộ lọc (0,5 và 0,35) bỏ qua người ngồi xa micro, nên hạ xuống
 * mức này. Mức được ghi trong phần cài đặt ở đầu file model, theo đúng cách tác giả làm cho tiếng Ả Rập.
 */
const SPEECH_ABOVE = '0.15';
const SILENCE_BELOW = '0.10';

/** Đầu file: 4 byte tên loại, các cài đặt dạng số, rồi các cài đặt dạng chữ. Chuỗi có 2 byte độ dài đứng trước. */
export function softenVad(model: Buffer): Buffer {
  if (model.toString('latin1', 0, 4) !== 'TZF7') throw new Error('File model TinyASR không đúng loại TZF7');
  let at = 4;
  const count = () => model.readUInt32LE((at += 4) - 4);
  const text = () => {
    const from = at + 2;
    at = from + model.readUInt16LE(at);
    return model.toString('utf8', from, at);
  };
  for (let left = count(); left > 0; left -= 1) {
    text();
    at += 4;
  }
  const start = at;
  const settings = Array.from({ length: count() }, () => [text(), text()] as const);
  const changed = [...settings.filter(([name]) => !name.startsWith('vad_')), ['vad_on', SPEECH_ABOVE], ['vad_off', SILENCE_BELOW]] as const;
  const write = (rows: readonly (readonly [string, string])[]) => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(rows.length);
    return Buffer.concat([size, ...rows.flat().flatMap((value) => {
      const body = Buffer.from(value, 'utf8');
      const length = Buffer.alloc(2);
      length.writeUInt16LE(body.length);
      return [length, body];
    })]);
  };
  // Trọng số phía sau phải nằm ở vị trí chia hết cho 4 như cũ, nên bù thêm vài dấu cách.
  const shift = write([...changed, ['bu', '']]).length - (at - start);
  const head = write([...changed, ['bu', ' '.repeat((4 - (shift % 4)) % 4)]]);
  return Buffer.concat([model.subarray(0, start), head, model.subarray(at)]);
}
