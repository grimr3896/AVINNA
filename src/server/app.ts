import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { avinnaAiRouter } from '../services/ai/router.ts';
import { detectFfmpegCapabilities } from '../services/media/ffmpeg.ts';
import { getServerConfigReport } from './config.ts';
import { getStore } from './db/index.ts';
import { createRateLimiter } from './middleware/rate-limit.ts';
import aiRoutes from './routes/ai.routes.ts';
import authRoutes from './routes/auth.routes.ts';
import librariesRoutes from './routes/libraries.routes.ts';
import productionsRoutes from './routes/productions.routes.ts';
import projectsRoutes from './routes/projects.routes.ts';
import studioRoutes from './routes/studio.routes.ts';
import { verifyAssetPathSignature } from './security/crypto.ts';

export interface CreateAvinnaAppOptions {
  enableRateLimiter?: boolean;
}

export function createAvinnaApp(options: CreateAvinnaAppOptions = {}): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Raw binary upload parser strictly scoped to AI Clipper video upload
  app.use(
    '/api/clipper/jobs/upload',
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
      limit: '100mb',
    }),
  );

  app.use(express.json({ limit: '14mb' }));

  if (options.enableRateLimiter !== false) {
    const generalLimiter = createRateLimiter({ name: 'api', windowMs: 60_000, maxRequests: 150 });
    app.use('/api', generalLimiter);
  }

  // Public platform capabilities & health (zero secrets)
  app.get('/api/health', (_req, res) => {
    const store = getStore();
    const cfg = getServerConfigReport();
    const mediaCaps = detectFfmpegCapabilities();
    res.json({
      status: 'ok',
      platform: 'AVINNA',
      persistenceBackend: store.backendName,
      storageBackend: store.storageName,
      authMode: store.authMode,
      providers: avinnaAiRouter.listProviders(),
      ffmpegAvailable: mediaCaps.ffmpegAvailable,
      ffprobeAvailable: mediaCaps.ffprobeAvailable,
      mcpEndpointUrl: cfg.mcpEndpointUrl,
      configurationWarnings: cfg.configurationWarnings,
    });
  });

  // Protected / signed asset delivery for local storage mode (supports byte range scrubbing via res.sendFile)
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
      res.status(403).json({ error: 'Forbidden asset access.', code: 'FORBIDDEN_ASSET' });
      return;
    }

    const resolved = getStore().resolveLocalAssetPath(storagePath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Asset not found.', code: 'ASSET_NOT_FOUND' });
      return;
    }

    try {
      if (!fs.statSync(resolved).isFile()) {
        res.status(404).json({ error: 'Asset not found.', code: 'ASSET_NOT_FOUND' });
        return;
      }
    } catch {
      res.status(404).json({ error: 'Asset not found.', code: 'ASSET_NOT_FOUND' });
      return;
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.resolve(resolved));
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/projects', projectsRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api', studioRoutes);
  app.use('/api', librariesRoutes);
  app.use('/api', productionsRoutes);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  return app;
}

export function attachAvinnaErrorHandler(app: express.Express): void {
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
      res.status(413).json({ error: 'Request payload exceeds the allowed size limit.', code: 'PAYLOAD_TOO_LARGE' });
      return;
    }

    console.error(`[avinna-server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    if (req.originalUrl.startsWith('/api')) {
      res.status(500).json({ error: 'Internal server error.', code: 'INTERNAL_ERROR' });
      return;
    }
    res.status(500).send('Internal server error.');
  });
}
