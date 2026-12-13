import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApiApp, DEFAULT_CORS_ORIGINS, parseCorsOrigins } from './server/app.ts';
import { openDatabase } from './server/db/migrations.ts';

async function startServer(): Promise<void> {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const dbPath = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data/trustvault.db');
  const storageDir = process.env.VAULT_STORAGE_DIR || path.resolve(process.cwd(), 'data/vault_files');
  const maxUploadMb = Number.parseInt(process.env.MAX_UPLOAD_MB || '25', 10);

  const corsOrigins = Array.from(
    new Set([...DEFAULT_CORS_ORIGINS, ...parseCorsOrigins(process.env.CORS_ORIGINS)]),
  );

  const db = openDatabase(dbPath);
  const app = createApiApp({
    db,
    storageDir,
    maxUploadBytes: (Number.isFinite(maxUploadMb) ? maxUploadMb : 25) * 1024 * 1024,
    adminBootstrapPasscode: process.env.ADMIN_BOOTSTRAP_PASSCODE,
    corsOrigins,
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`TrustVault server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TrustVault server:', err);
  process.exit(1);
});
