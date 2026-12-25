import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {port: 5280, strictPort: true},
  // The speech engine without its graphics card part: half the size.
  resolve: {alias: {'onnxruntime-web/webgpu': 'onnxruntime-web/wasm'}},
  build: {outDir: 'dist', emptyOutDir: true},
});
