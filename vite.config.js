import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { scannerRelayPlugin } from './vite/scannerRelayPlugin.js'

const useHttps = process.env.VITE_DEV_HTTPS !== 'false'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    scannerRelayPlugin(),
    ...(useHttps ? [basicSsl()] : []),
  ],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
})
