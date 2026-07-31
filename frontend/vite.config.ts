import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import {yuqueAssets} from 'yuque-editor-core/vite-assets'
import {resolve} from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), tailwindcss(), yuqueAssets()],
  resolve: {
    alias: {
      '@editor-core': resolve(__dirname, 'src/editor-core'),
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    open: '/#/knowledge',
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
