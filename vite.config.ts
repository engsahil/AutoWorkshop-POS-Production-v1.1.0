import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Connect, Plugin } from 'vite';
import authorize from './api/authorize';

/** The parts of Node's request used below; `@types/node` is not a dependency and may not be installed. */
interface NodeRequest {
  url?: string;
  method?: string;
  on(event: 'data' | 'end', listener: (chunk: unknown) => void): void;
}

/**
 * `vite dev` and `vite preview` do not run Vercel functions, and the app stays
 * locked without /api/authorize. Serve the real handler from both.
 */
function localAuthorizeApi(): Plugin {
  const serve: Connect.NextHandleFunction = (incoming, res, next) => {
    const req = incoming as unknown as NodeRequest;
    if (req.url?.split('?')[0] !== '/api/authorize') return next();
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      const out = await authorize(new Request('http://localhost/api/authorize', {
        method: req.method,
        body: body || undefined
      }));
      res.writeHead(out.status, Object.fromEntries(out.headers));
      res.end(await out.text());
    });
  };
  return {
    name: 'local-authorize-api',
    configureServer: (server) => { server.middlewares.use(serve); },
    configurePreviewServer: (server) => { server.middlewares.use(serve); }
  };
}

// Vitest runs with mode === 'test'; Vite builds and the dev server do not.
export default defineConfig(({ mode }) => ({
  mode,
  plugins: [
    react(),
    localAuthorizeApi()
  ],
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          icons: ['lucide-react']
        }
      }
    }
  }
}));
