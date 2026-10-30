import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei'],
          codemirror: ['@codemirror/state', '@codemirror/view', '@codemirror/language', '@codemirror/lang-cpp', '@codemirror/commands'],
        },
      },
    },
  },
});
