import express from 'express';
import { asyncRoute, db } from './db.ts';
import { authRouter } from './routes/authRoutes.ts';
import { studentRouter } from './routes/studentRoutes.ts';
import { facultyRouter } from './routes/facultyRoutes.ts';
import { adminRouter } from './routes/adminRoutes.ts';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

app.get(
  '/api/health',
  asyncRoute(async (_req, res) => {
    await db.prepare('SELECT 1 AS ok').get();
    res.json({ status: 'ok', service: 'bec-attendance-api', database: 'ok' });
  }),
);

app.use('/api/auth', authRouter);
app.use('/api/student', studentRouter);
app.use('/api/faculty', facultyRouter);
app.use('/api/admin', adminRouter);
