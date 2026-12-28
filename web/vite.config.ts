import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path matches the GitHub Pages project site: https://facters.github.io/path-of-strings/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/path-of-strings/',
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
  },
});
