import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import { defineConfig } from 'vite';
export default defineConfig({
  plugins: [
    sveltekit({ adapter: adapter({ fallback: '200.html' }), version: { pollInterval: 0 } }),
  ],
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/socket.io': { target: 'http://127.0.0.1:3000', ws: true },
    },
  },
  build: { target: 'es2022', license: { fileName: 'third-party-licenses.txt' } },
});
