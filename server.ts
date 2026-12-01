import 'dotenv/config';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { initializeSchema } from './server/db.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import { app } from './server/app.ts';

// Initialize the local SQLite schema. PostgreSQL schema is applied separately.
initializeSchema();
seedDatabaseIfEmpty();

async function startServer() {
  const server = http.createServer(app);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3001);
  server.listen(port, '0.0.0.0', () => {
    console.log('College Attendance System Server running:');
    console.log(`  Local: http://localhost:${port}`);
    const networkAddresses = Object.values(os.networkInterfaces()).flatMap(
      (addresses) => addresses?.filter((address) => address.family === 'IPv4' && !address.internal) ?? [],
    );
    for (const address of networkAddresses) {
      console.log(`  Network: http://${address.address}:${port}`);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
