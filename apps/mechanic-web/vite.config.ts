import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read VITE_* variables from the repo-root .env (only VITE_-prefixed ones reach the bundle).
  envDir: '../../',
  server: { port: 5174, strictPort: true },
  preview: { port: 4174, strictPort: true },
  build: { sourcemap: true, target: 'es2022' },
});
