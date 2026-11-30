# BEC Smart College Attendance Management System

Full-stack college attendance management system featuring **Admin**, **Faculty**, and **Student** portals, rotating HMAC-signed QR codes, 4-digit OTP backup codes, server-side Haversine GPS geofencing (80m default), immediate present marking after a valid QR/GPS/OTP check, dashboard polling, audited corrections, CSV/PDF reports, Supabase PostgreSQL schema + RLS policies, and an APK-ready Flutter Android project.

## Directory Structure
- `/src` — React + Vite + TypeScript + Tailwind CSS responsive web frontend
- `/server` & `/server.ts` — Node.js + Express + TypeScript REST API, SQLite for local development or PostgreSQL for Vercel, and biometric provider adapter
- `/database` — Production Supabase PostgreSQL schema (`migrations/`), Row Level Security (`policies/`), and transactional RPCs (`functions/`)
- `/android` — Flutter / Dart Android application with camera QR & face capture, native GPS, and secure token storage
- `/docs` — REST API reference (`API_DOCUMENTATION.md`) and Setup/Supabase/APK/Vercel deployment guide (`SETUP_AND_DEPLOYMENT.md`)

## Quick Start
```bash
npm install
npm test
npm run dev
```
Open `http://localhost:3001` and sign in as Student, Faculty, or Admin. See `docs/SETUP_AND_DEPLOYMENT.md` for full production deployment and Android APK instructions.
