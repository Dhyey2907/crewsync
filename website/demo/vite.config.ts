import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// The usable preview: the app's own window with a pretend laptop under it. Built into dist/preview.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react()],
  resolve: {alias: {'@huggingface/transformers': resolve(import.meta.dirname, 'no-speech.ts')}},
  build: {outDir: '../dist/preview', emptyOutDir: true, target: 'es2022', cssTarget: ['chrome123', 'safari17.5', 'firefox120']},
});
