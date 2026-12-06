import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');

  const mediaProxy = supabaseUrl
    ? {
        '/media/b2': {
          target: `${supabaseUrl}/functions/v1/b2-storage`,
          changeOrigin: true,
          rewrite: (reqPath: string) =>
            `?key=${encodeURIComponent(reqPath.replace(/^\/media\/b2\//, ''))}`,
        },
        '/media': {
          target: `${supabaseUrl}/storage/v1/object/public/portfolio-assets`,
          changeOrigin: true,
          rewrite: (reqPath: string) => reqPath.replace(/^\/media/, ''),
        },
      }
    : undefined;

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: mediaProxy,
    },
    preview: {
      proxy: mediaProxy,
    },
  };
});
