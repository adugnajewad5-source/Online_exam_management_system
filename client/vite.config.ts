import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Resolve @exam-system/shared directly from its TypeScript source.
      // This lets Vite transpile the shared package inline during development
      // without requiring a separate `npm run build:shared` step first.
      // The server still uses the compiled dist/ via its own tsc build.
      '@exam-system/shared': path.resolve(
        __dirname,
        '../packages/shared/src/index.ts',
      ),
      // Allows `import { ... } from '@/components/...'` etc.
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-query': ['@tanstack/react-query'],
          'vendor-utils': ['axios', 'zustand', 'zod', 'react-hook-form'],
        },
      },
    },
  },
  server: {
    port: 5173,
    // Proxy API calls to the backend during development
    // so the client at :5173 can reach the server at :3000 without CORS issues
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
