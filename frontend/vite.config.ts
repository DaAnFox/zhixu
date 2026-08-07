import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import {yuqueAssets} from 'yuque-editor-core/vite-assets'
import {resolve} from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), yuqueAssets()],
  resolve: {
    alias: {
      '@editor-core': resolve(__dirname, 'src/editor-core'),
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://127.0.0.1:17321',
    },
    optimizeDeps: {
      include: [
        'yuque-editor-core',
        'ant-design-vue',
        '@ant-design/icons-vue',
        'pinia',
        'vue-router',
      ],
    },
  },
})
