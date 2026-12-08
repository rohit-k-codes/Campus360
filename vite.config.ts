import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  const projectRoot = path.resolve(__dirname);
  const env = loadEnv(mode, projectRoot, '');
  const backendPort = Number(env.PORT ?? 3000);

  return {
    plugins: [react()],
    root: path.resolve(projectRoot, 'client'),
    resolve: {
      alias: {
        '@shared': path.resolve(projectRoot, 'shared/src'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: `http://localhost:${backendPort}`,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: path.resolve(projectRoot, 'dist/client'),
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom'],
            charts: ['recharts'],
          },
        },
      },
    },
  };
});
