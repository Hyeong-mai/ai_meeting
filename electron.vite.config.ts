import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@shared': resolve(process.cwd(), 'src/shared') }

export default defineConfig({
  main: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: { alias },
    plugins: [react()],
    // Transformers.js/onnxruntime-web 는 pre-bundling 에서 제외(대용량·동적 로딩·wasm)
    optimizeDeps: { exclude: ['@huggingface/transformers'] }
  }
})
