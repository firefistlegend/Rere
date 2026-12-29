/** Phần của sherpa-onnx-node mà app dùng. Gói này không kèm khai báo kiểu. */
declare module 'sherpa-onnx-node' {
  interface Stream {
    acceptWaveform(wave: { sampleRate: number; samples: Float32Array }): void;
  }
  class OfflineRecognizer {
    constructor(config: {
      featConfig: { sampleRate: number; featureDim: number };
      modelConfig: {
        transducer: { encoder: string; decoder: string; joiner: string };
        tokens: string;
        numThreads: number;
        provider: string;
        debug: 0 | 1;
      };
    });
    createStream(): Stream;
    decode(stream: Stream): void;
    getResult(stream: Stream): { text: string; tokens: string[]; timestamps: number[] };
  }
  const sherpa: { OfflineRecognizer: typeof OfflineRecognizer };
  export default sherpa;
}
