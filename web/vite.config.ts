import { defineConfig } from 'vite'

export default defineConfig({
  // The libraries' licenses ask to travel with every copy of the game.
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, license: { fileName: 'licenses.md' } },
  // `npm run dev` talks to a server started with `go run . -kubeconfig ...`.
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
