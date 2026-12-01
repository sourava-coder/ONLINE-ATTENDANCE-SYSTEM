import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import type { AuthUser, UserRole } from '../src/shared/types.ts';

function loadSigningSecret(name: string): string {
  const configured = process.env[name];
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${name} must be configured with at least 16 characters in production`);
  }
  if (configured) {
    throw new Error(`${name} must contain at least 16 characters`);
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = loadSigningSecret('SESSION_SECRET');
export const QR_SIGNING_SECRET = loadSigningSecret('QR_SIGNING_SECRET');

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function isValidIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

export function formatStudentPasswordFromDob(dob: string): string {
  const [year, month, day] = dob.split('-');
  return `${day}-${month}-${year}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
  const a = derived;
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface TokenPayload {
  sub: number;
  role: UserRole;
  exp: number;
}

export function createAccessToken(profileId: number, role: UserRole): string {
  const payload: TokenPayload = {
    sub: profileId,
    role,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAccessToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.sub !== 'number' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getAuthUserByProfileId(profileId: number) {
  const profile = await db
    .prepare(
      `SELECT id, email, full_name, role, dob, gender, phone, avatar_url, is_active
       FROM profiles WHERE id = ?`
    )
    .get(profileId) as
    | {
        id: number;
        email: string;
        full_name: string;
        role: UserRole;
        dob: string | null;
        gender: string | null;
        phone: string | null;
        avatar_url: string | null;
        is_active: number;
      }
    | undefined;

  if (!profile || !profile.is_active) return null;

  const base: AuthUser = {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    role: profile.role,
    dob: profile.dob,
    gender: profile.gender,
    phone: profile.phone,
    avatarUrl: profile.avatar_url,
  };

  if (profile.role === 'student') {
    const stu = await db
      .prepare(
        `SELECT s.id, s.student_code, s.roll_number, s.reg_number,
                d.name AS dept_name, d.code AS dept_code,
                sem.name AS sem_name, sem.number AS sem_number,
                sec.name AS sec_name, sec.year_label
         FROM students s
         JOIN departments d ON d.id = s.department_id
         JOIN semesters sem ON sem.id = s.semester_id
         JOIN sections sec ON sec.id = s.section_id
         WHERE s.profile_id = ?`
      )
      .get(profile.id) as
      | {
          id: number;
          student_code: string;
          roll_number: string;
          reg_number: string | null;
          dept_name: string;
          dept_code: string;
          sem_name: string;
          sem_number: number;
          sec_name: string;
          year_label: string;
        }
      | undefined;

    if (stu) {
      base.studentId = stu.id;
      base.studentCode = stu.student_code;
      base.rollNumber = stu.roll_number;
      base.regNumber = stu.reg_number;
      base.departmentName = stu.dept_name;
      base.departmentCode = stu.dept_code;
      base.semesterName = stu.sem_name;
      base.semesterNumber = stu.sem_number;
      base.sectionName = stu.sec_name;
      base.yearLabel = stu.year_label;
    }
  } else if (profile.role === 'faculty') {
    const fac = await db
      .prepare(
        `SELECT f.id, f.faculty_code, d.name AS dept_name, d.code AS dept_code
         FROM faculty f
         JOIN departments d ON d.id = f.department_id
         WHERE f.profile_id = ?`
      )
      .get(profile.id) as
      | { id: number; faculty_code: string; dept_name: string; dept_code: string }
      | undefined;

    if (fac) {
      base.facultyId = fac.id;
      base.facultyCode = fac.faculty_code;
      base.departmentName = fac.dept_name;
      base.departmentCode = fac.dept_code;
    }
  }

  return base;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifyAccessToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  try {
    const user = await getAuthUserByProfileId(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Account is inactive or not found' });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'You do not have permission to access this resource' });
      return;
    }
    next();
  };
}

// In-memory rate limiter for 4-digit OTP brute-force protection
const otpAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkOtpRateLimit(studentId: number, sessionId: number): { allowed: boolean; retryAfterSec: number } {
  const key = `${studentId}:${sessionId}`;
  const now = Date.now();
  const entry = otpAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 5) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordOtpFailure(studentId: number, sessionId: number): void {
  const key = `${studentId}:${sessionId}`;
  const now = Date.now();
  const entry = otpAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    otpAttempts.set(key, { count: 1, resetAt: now + 120_000 });
  } else {
    entry.count += 1;
  }
}

export function clearOtpFailures(studentId: number, sessionId: number): void {
  otpAttempts.delete(`${studentId}:${sessionId}`);
}
