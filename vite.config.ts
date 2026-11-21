import { defineConfig } from 'vite';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import fs from 'node:fs';
import path from 'node:path';

function copyVadAssetsPlugin() {
  const ensureAssets = () => {
    const destDir = path.resolve(process.cwd(), 'public/vad');
    fs.mkdirSync(destDir, { recursive: true });
    const sources = [
      ['node_modules/@ricky0123/vad-web/dist/silero_vad_legacy.onnx', 'silero_vad_legacy.onnx'],
      ['node_modules/@ricky0123/vad-web/dist/silero_vad_v5.onnx', 'silero_vad_v5.onnx'],
      ['node_modules/@ricky0123/vad-web/dist/silero_vad_v6.onnx', 'silero_vad_v6.onnx'],
      ['node_modules/@ricky0123/vad-web/dist/vad.worklet.bundle.min.js', 'vad.worklet.bundle.min.js'],
      ['node_modules/onnxruntime-web/dist/ort-wasm.wasm', 'ort-wasm.wasm'],
      ['node_modules/onnxruntime-web/dist/ort-wasm-simd.wasm', 'ort-wasm-simd.wasm'],
      ['node_modules/onnxruntime-web/dist/ort-wasm-threaded.wasm', 'ort-wasm-threaded.wasm'],
      ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.wasm'],
      ['node_modules/onnxruntime-web/dist/ort-wasm-threaded.js', 'ort-wasm-threaded.js'],
      ['node_modules/onnxruntime-web/dist/ort-wasm-threaded.worker.js', 'ort-wasm-threaded.worker.js'],
    ];
    for (const [relSrc, fileName] of sources) {
      const src = path.resolve(process.cwd(), relSrc);
      const dst = path.join(destDir, fileName);
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
      }
    }
  };
  return {
    name: 'copy-vad-assets',
    buildStart: ensureAssets,
    configureServer: () => ensureAssets(),
  };
}

export default defineConfig({
  plugins: [copyVadAssetsPlugin(), svelte({ preprocess: vitePreprocess() })],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  envPrefix: ["VITE_", "TAURI_"]
});
