import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'fs'
import path from 'path'

/** What pdf.js fetches while it reads a file: character maps, fonts, image decoders, colours. */
function copyPdfjsAssets() {
  const copy = () => {
    for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
      const dest = path.resolve('public', dir)
      if (!fs.existsSync(dest)) fs.cpSync(path.resolve('node_modules/pdfjs-dist', dir), dest, { recursive: true })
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
          { find: /^pdfjs-dist\/build\/pdf\.worker\.mjs/, replacement: 'pdfjs-dist/legacy/build/pdf.worker.mjs' },
        ],
      },
    }),
    transform(code, id) {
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
      includeAssets: ['icons/icon.svg'],
      manifest: {
        id: base,
        name: 'PDFresh',
        short_name: 'PDFresh',
        description: 'קוראים, עורכים וחותמים על קובצי PDF',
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
          { src: 'icons/icon-full.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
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
            urlPattern: /\/(cmaps|standard_fonts|wasm|iccs)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdfjs-assets',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          },
          {
            // What finds the page on a photograph and reads it, kept once it was used
            urlPattern: /\/assets\/[^/]+\.(net|wasm|model)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'scan', expiration: { maxEntries: 14 } }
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
