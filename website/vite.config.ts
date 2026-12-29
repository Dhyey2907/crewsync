import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// Relative addresses: the same build works on a domain of its own, on GitHub Pages and from a folder.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {assetsInlineLimit: 0},
  ssr: {noExternal: [/^@astryxdesign\//]},
});
