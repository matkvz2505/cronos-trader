import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
// `defineConfig` sai do `vitest/config` e não do `vite`: é a versão que conhece o bloco
// `test`. Com o import do `vite` puro o TypeScript recusa a chave.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5180,
    // Proxy para o backend: o navegador fala só com :5180, então não há CORS nem
    // configuração de URL diferente entre dev e produção.
    proxy: {
      '/api': {
        target: 'http://localhost:1840',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:1840',
        ws: true,
      },
    },
  },
  build: {
    // lightweight-charts é grande; separá-lo evita invalidar o bundle da app a cada
    // deploy só porque uma tela mudou.
    rollupOptions: {
      output: {
        manualChunks: {
          grafico: ['lightweight-charts'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testes/preparo.ts'],
    // Sem isto o `expect` do vitest não conhece os matchers de DOM do jest-dom, e o
    // erro que aparece é "expect(...).toBeInTheDocument is not a function" — que soa
    // como dependência faltando quando na verdade é só o setup não ter rodado.
    globals: false,
    include: ['src/**/*.teste.{ts,tsx}'],
  },
});
