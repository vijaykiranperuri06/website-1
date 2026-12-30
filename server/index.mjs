import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSchema } from './db.mjs';
import { seedDatabase } from './seed.mjs';
import authRoutes from './routes/auth.mjs';
import publicRoutes from './routes/public.mjs';
import captainRoutes from './routes/captain.mjs';
import kitchenRoutes from './routes/kitchen.mjs';
import pickupRoutes from './routes/pickup.mjs';
import stewardRoutes from './routes/steward.mjs';
import managerRoutes from './routes/manager.mjs';
import adminRoutes from './routes/admin.mjs';
import reportsRoutes from './routes/reports.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

initSchema();
seedDatabase({ force: false });

const app = express();
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Saffron & Slate RMS', timestamp: new Date().toISOString() });
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/captain', captainRoutes);
app.use('/api/kitchen', kitchenRoutes);
app.use('/api/pickup', pickupRoutes);
app.use('/api/steward', stewardRoutes);
app.use('/api/manager', managerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportsRoutes);

// Static assets
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
}
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  // SPA fallback for Express 5
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => {
  console.log(`Saffron & Slate RMS API running on http://localhost:${PORT}`);
});
