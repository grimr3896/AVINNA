import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { avinnaAiRouter } from './src/services/ai/router.ts';
import { getStore } from './src/server/db/index.ts';
import { createRateLimiter } from './src/server/middleware/rate-limit.ts';
import aiRoutes from './src/server/routes/ai.routes.ts';
import authRoutes from './src/server/routes/auth.routes.ts';
import projectsRoutes from './src/server/routes/projects.routes.ts';
import studioRoutes from './src/server/routes/studio.routes.ts';
import { verifyAssetPathSignature } from './src/server/security/crypto.ts';

dotenv.config();

let cachedFfmpegStatus: boolean | null = null;
function detectFfmpeg(): boolean {
  if (cachedFfmpegStatus !== null) return cachedFfmpegStatus;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    cachedFfmpegStatus = true;
  } catch {
    cachedFfmpegStatus = false;
  }
  return cachedFfmpegStatus;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '14mb' }));

  const generalLimiter = createRateLimiter({ name: 'api', windowMs: 60_000, maxRequests: 150 });
  app.use('/api', generalLimiter);

  // Public platform capabilities & health (zero secrets)
  app.get('/api/health', (_req, res) => {
    const store = getStore();
    const appUrl = (process.env.APP_URL || `http://localhost:${port}`).replace(/\/$/, '');
    const mcpPort = Number(process.env.MCP_PORT || 3100);
    res.json({
      status: 'ok',
      platform: 'AVINNA',
      persistenceBackend: store.backendName,
      storageBackend: store.storageName,
      authMode: store.authMode,
      providers: avinnaAiRouter.listProviders(),
      ffmpegAvailable: detectFfmpeg(),
      mcpEndpointUrl: process.env.MCP_PUBLIC_URL || `${appUrl.replace(/:\d+$/, '')}:${mcpPort}/mcp`,
    });
  });

  // Protected / signed asset delivery for local storage mode
  app.get('/api/assets/:encodedPath', async (req, res) => {
    let storagePath: string;
    try {
      const encodedPath = String(req.params.encodedPath || '');
      storagePath = decodeURIComponent(encodedPath);
    } catch {
      res.status(400).json({ error: 'Malformed asset path encoding.', code: 'INVALID_ASSET_PATH' });
      return;
    }

    const exp = typeof req.query.exp === 'string' ? req.query.exp : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    let authorized = Boolean(exp && sig && verifyAssetPathSignature(storagePath, exp, sig));

    if (!authorized) {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const user = await getStore().verifyAccessToken(authHeader.slice('Bearer '.length).trim());
        if (user && storagePath.startsWith(`${user.id}/`)) {
          authorized = true;
        }
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'Forbidden asset access.' });
      return;
    }

    const resolved = getStore().resolveLocalAssetPath(storagePath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(resolved);
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectsRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api', studioRoutes);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Global error handler for malformed JSON, payload limits, and unexpected errors
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof URIError) {
      res.status(400).json({ error: 'Malformed URL parameter encoding.', code: 'INVALID_URL_ENCODING' });
      return;
    }

    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.', code: 'INVALID_JSON' });
      return;
    }

    const maybeErr = err as { type?: string; status?: number; message?: string } | null;
    if (maybeErr?.type === 'entity.too.large' || maybeErr?.status === 413) {
      res.status(413).json({ error: 'Request payload exceeds the 14MB limit.', code: 'PAYLOAD_TOO_LARGE' });
      return;
    }

    console.error(`[avinna-server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    if (req.originalUrl.startsWith('/api')) {
      res.status(500).json({ error: 'Internal server error.', code: 'INTERNAL_ERROR' });
      return;
    }
    res.status(500).send('Internal server error.');
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`AVINNA server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start AVINNA server:', error);
  process.exit(1);
});

