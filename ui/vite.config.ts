import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

interface RewriteComfyImportsOptions {
  isDev: boolean
}

const rewriteComfyImports = ({ isDev }: RewriteComfyImportsOptions) => ({
  name: 'rewrite-comfy-imports',
  resolveId(source: string) {
    if (!isDev) return
    if (source === '/scripts/app.js')
      return 'http://127.0.0.1:8188/scripts/app.js'
    if (source === '/scripts/api.js')
      return 'http://127.0.0.1:8188/scripts/api.js'
    return null
  },
})

export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_AUTHOR_NAME__: JSON.stringify(pkg.author.name),
    __APP_AUTHOR_URL__: JSON.stringify(pkg.author.url),
  },
  plugins: [react(), rewriteComfyImports({ isDev: mode === 'development' })],
  build: {
    emptyOutDir: true,
    rollupOptions: {
      external: (id: string) => {
        // Externalize all ComfyUI runtime scripts
        if (id.startsWith('/scripts/')) return true
        return false
      },
      input: {
        main: path.resolve(__dirname, 'src/main.tsx'),
      },
      output: {
        dir: '../dist',
        entryFileNames: 'flow_hub/[name].js',
        chunkFileNames: 'flow_hub/[name]-[hash].js',
        assetFileNames: 'flow_hub/[name][extname]',
        manualChunks: {
          vendor: ['react', 'react-dom'],
        },
      },
    },
  },
}))
