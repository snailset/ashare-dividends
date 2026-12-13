import { defineConfig } from 'vite'
import { copyFileSync } from 'node:fs'

// Classic scripts also run on file://, including machines without a local server.
export default defineConfig({
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: {
      entry: 'src/main.tsx',
      name: 'DividendApp',
      formats: ['iife'],
      fileName: () => 'app.js',
      cssFileName: 'app',
    },
    target: 'es2020',
  },
  plugins: [
    {
      name: 'file-entry',
      apply: 'build',
      closeBundle() {
        copyFileSync('offline.html', 'dist/index.html')
      },
    },
  ],
})
