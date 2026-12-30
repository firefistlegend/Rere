import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const at = (path: string) => resolve(import.meta.dirname, path);
// Các thư viện có phần mã máy nên phải nằm ngoài gói; phần còn lại được đóng thẳng vào app.
const native = ['electron', 'better-sqlite3-multiple-ciphers', 'node-llama-cpp', 'sherpa-onnx-node', 'onnxruntime-node'];

export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        external: native,
        input: {
          index: at('src/main/index.ts'),
          'ai-worker': at('src/main/ai-worker.ts'),
          'asr-worker': at('src/main/asr-worker.ts'),
          'fine-worker': at('src/main/fine-worker.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { external: ['electron'], input: at('src/preload/index.ts'), output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: at('src/renderer'),
    plugins: [react()],
    build: { rollupOptions: { input: at('src/renderer/index.html') } },
  },
});
