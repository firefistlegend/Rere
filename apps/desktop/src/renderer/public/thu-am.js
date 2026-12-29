/** Chạy trong luồng âm thanh: gom tiếng thành từng mẩu PCM 16 bit dài nửa giây rồi gửi về cửa sổ. */
const CHUNK = 8000;

class ThuAm extends AudioWorkletProcessor {
  pcm = new Int16Array(CHUNK);
  filled = 0;
  peak = 0;

  process([input]) {
    // Chưa có tiếng vẫn phải ghi khoảng lặng, để giờ trong file luôn khớp giờ thật.
    const samples = input[0];
    for (let index = 0; index < 128; index += 1) {
      const value = Math.max(-1, Math.min(1, samples ? samples[index] : 0));
      this.peak = Math.max(this.peak, Math.abs(value));
      this.pcm[this.filled] = value * 32767;
      this.filled += 1;
      if (this.filled === CHUNK) {
        this.port.postMessage({ pcm: this.pcm.buffer, peak: this.peak }, [this.pcm.buffer]);
        this.pcm = new Int16Array(CHUNK);
        this.filled = 0;
        this.peak = 0;
      }
    }
    return true;
  }
}

registerProcessor('thu-am', ThuAm);
