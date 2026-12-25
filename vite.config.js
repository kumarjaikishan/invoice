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
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: 'scanner-net',
              test: /[\\/]node_modules[\\/](peerjs|socket\.io-client|engine\.io-client|webrtc-adapter|@msgpack|peerjs-js-binarypack)[\\/]/,
              priority: 15,
            },
            {
              name: 'icons-qr',
              test: /[\\/]node_modules[\\/](react-icons|qrcode\.react)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
})
