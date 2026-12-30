import { defineConfig } from 'vite'

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  // `npm run dev` talks to a server started with `go run . -kubeconfig ...`.
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
