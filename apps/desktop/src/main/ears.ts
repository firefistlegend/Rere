import { createRequire } from 'node:module';
import { join } from 'node:path';
import sherpa from 'sherpa-onnx-node';
import { sentencesOf } from './align.ts';
import type { Said } from './cut.ts';
import { Cutter, sentences } from './cut.ts';
import { RATE } from './wav.ts';

/** Bộ chép lời dùng trong lúc họp. TinyASR đang được thử; VietASR là bộ cũ, vẫn đi kèm để so sánh và để dự phòng. */
export type SpeechModel = 'tinyasr' | 'vietasr';

/** Nghe một bản ghi từ đầu tới cuối, nhận âm thanh từng mẩu và trả về những câu đã nghe xong. */
export interface Ear {
  push(samples: Float32Array): Said[];
  end(): Said[];
}
/** Mở một lượt nghe, bắt đầu từ `fromMs` của bản ghi. */
export type Hearing = (fromMs: number) => Ear;

export function openModel(model: SpeechModel, dir: string): Hearing {
  return model === 'tinyasr' ? openTiny(dir) : openViet(dir);
}

function openViet(dir: string): Hearing {
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: join(dir, 'encoder.onnx'), decoder: join(dir, 'decoder.onnx'), joiner: join(dir, 'joiner.onnx') },
      tokens: join(dir, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
  });
  return (fromMs) => {
    const cutter = new Cutter(fromMs);
    const hear = (chunks: ReturnType<Cutter['push']>) =>
      chunks.flatMap((chunk) => {
        const stream = recognizer.createStream();
        stream.acceptWaveform({ sampleRate: RATE, samples: chunk.samples });
        recognizer.decode(stream);
        const { tokens, timestamps } = recognizer.getResult(stream);
        return sentences(chunk, tokens, timestamps);
      });
    return { push: (samples) => hear(cutter.push(samples)), end: () => hear(cutter.end()) };
  };
}

export interface TinyWord {
  text: string;
  start: number;
  end: number;
}

/** Phần viết bằng Rust, xem native/tinyasr. */
interface TinyAddon {
  Engine: new (model: string, vad: string, threads: number) => { listen(): { push(samples: Float32Array): void; finish(): void; next(): TinyWord[] | null } };
}

function openTiny(dir: string): Hearing {
  const { Engine } = createRequire(import.meta.url)(join(dir, 'tinyasr.node')) as TinyAddon;
  const engine = new Engine(join(dir, 'vi.tzf'), join(dir, 'silero_vad.onnx'), 2);
  return (fromMs) => {
    // Bộ này tự biết chỗ nào hết câu, nên được nghe liền mạch thay vì từng đoạn cắt sẵn.
    const listener = engine.listen();
    const ready = () => {
      const said: Said[] = [];
      for (let words = listener.next(); words; words = listener.next()) said.push(...spokenSentences(words, fromMs));
      return said;
    };
    return {
      push(samples) {
        listener.push(samples);
        return ready();
      },
      end() {
        listener.finish();
        return ready();
      },
    };
  };
}

/** Quãng lặng đủ dài để tách một câu nói quá dài. */
const BREATH = 0.3;

/** Tách theo dấu câu của model. Quãng nghỉ giữa câu không phải chỗ hết câu, nên chỉ dùng để chia câu quá dài. */
export function spokenSentences(words: readonly TinyWord[], fromMs: number): Said[] {
  const pauses = words.map((word, index) => {
    const gap = index === 0 ? 0 : word.start - words[index - 1]!.end;
    return gap >= BREATH ? gap * 1000 : null;
  });
  return sentencesOf(words.map(({ text }) => text), pauses, Infinity).map(([from, to]) => ({
    startMs: fromMs + Math.round(words[from]!.start * 1000),
    endMs: fromMs + Math.round(words[to - 1]!.end * 1000),
    text: words.slice(from, to).map(({ text }) => text).join(' '),
  }));
}
