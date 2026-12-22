import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'fs'
import path from 'path'

function copyPdfjsAssets() {
  const copy = () => {
    const cmapSrc = path.resolve('node_modules/pdfjs-dist/cmaps')
    const cmapDest = path.resolve('public/cmaps')
    if (fs.existsSync(cmapSrc) && !fs.existsSync(cmapDest)) {
      fs.mkdirSync(cmapDest, { recursive: true })
      fs.readdirSync(cmapSrc).forEach(f =>
        fs.copyFileSync(path.join(cmapSrc, f), path.join(cmapDest, f))
      )
    }
    const sfSrc = path.resolve('node_modules/pdfjs-dist/standard_fonts')
    const sfDest = path.resolve('public/standard_fonts')
    if (fs.existsSync(sfSrc) && !fs.existsSync(sfDest)) {
      fs.mkdirSync(sfDest, { recursive: true })
      fs.readdirSync(sfSrc).forEach(f =>
        fs.copyFileSync(path.join(sfSrc, f), path.join(sfDest, f))
      )
    }
  }
  return { name: 'copy-pdfjs-assets', buildStart: copy, configureServer: copy }
}

const base = process.env.GITHUB_PAGES === 'true'
  ? '/Hebrew-PDF-Editor/'
  : '/'

/** `--mode native` builds the same source for the Windows and Android apps. */
function nativeApp(): Plugin {
  return {
    name: 'native-app',
    enforce: 'pre',
    config: () => ({
      build: { outDir: 'app/dist', target: ['chrome111', 'safari16.4'] },
      resolve: {
        alias: [
          // Phones may carry an older web view than any current browser
          { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
        ],
      },
    }),
    transform(code, id) {
      if (id.includes('/src/hooks/usePDF')) {
        return code.replace('pdfjs-dist/build/pdf.worker.mjs', 'pdfjs-dist/legacy/build/pdf.worker.mjs')
      }
      if (id.includes('@fontsource') && id.endsWith('.css')) {
        return code.replace(/, url\([^)]*\.woff\) format\('woff'\)/g, '')
      }
    },
    // Fonts come from src/native/fonts.ts
    transformIndexHtml: html => html.replace(/\s*<link [^>]*https:\/\/fonts\.[^>]*>/g, ''),
  }
}

const version = JSON.parse(fs.readFileSync('app/src-tauri/tauri.conf.json', 'utf8')).version

export default defineConfig(({ mode }) => ({
  base,
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    copyPdfjsAssets(),
    react(),
    tailwindcss(),
    mode === 'native' ? nativeApp() : VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        id: base,
        name: 'עורך PDF עברי',
        short_name: 'PDF Editor',
        description: 'עורך PDF מתקדם עם תמיכה מלאה בעברית',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'any',
        lang: 'he',
        dir: 'rtl',
        start_url: base,
        scope: base,
        // Relative srcs resolve against the manifest scope — absolute paths
        // 404'd under a non-root base, failing Chrome installability
        // (beforeinstallprompt never fired → install button was dead)
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // pdf.worker is ~2MB — allow it into the precache
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            // pdf.js cMaps + standard fonts — without these cached, Hebrew
            // PDFs with cMap-encoded fonts fail to render offline
            urlPattern: /\/(cmaps|standard_fonts)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdfjs-assets',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-css',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          },
          {
            // The actual woff2 files live on gstatic — must be cached too
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          }
        ]
      }
    })
  ],
  worker: { format: 'es' },
  optimizeDeps: {
    exclude: ['pdfjs-dist']
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id: string) => {
          if (id.includes('pdfjs-dist')) return 'pdfjs'
          if (id.includes('pdf-lib')) return 'pdflib'
          return undefined
        }
      }
    }
  }
}))
