import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { attachAvinnaErrorHandler, createAvinnaApp } from './src/server/app.ts';
import { getServerConfigReport } from './src/server/config.ts';

dotenv.config();

async function startServer() {
  const cfg = getServerConfigReport();
  const app = createAvinnaApp();

  for (const warning of cfg.configurationWarnings) {
    console.warn(`[avinna-config] ${warning}`);
  }

  if (cfg.isProduction) {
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

  attachAvinnaErrorHandler(app);

  app.listen(cfg.port, '0.0.0.0', () => {
    console.log(`AVINNA server listening on http://0.0.0.0:${cfg.port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start AVINNA server:', error);
  process.exit(1);
});
