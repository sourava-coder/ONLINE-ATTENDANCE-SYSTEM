import { Router } from 'express';
import { db, enableAsyncHandlers, writeAuditLog } from '../db.ts';
import {
  createAccessToken,
  formatStudentPasswordFromDob,
  getAuthUserByProfileId,
  hashPassword,
  isValidIsoDate,
  requireAuth,
  verifyPassword,
  type AuthRequest,
} from '../auth.ts';
import type { UserRole } from '../../src/shared/types.ts';

export const authRouter = Router();
enableAsyncHandlers(authRouter);

/**
 * POST /api/auth/login
 * Authenticates Admin, Faculty, or Student by email (or Student ID / Faculty ID) + password.
 * Public registration is strictly disabled; only Admin can create accounts.
 */
authRouter.post('/login', async (req, res) => {
  const { identifier, password, role } = req.body as {
    identifier?: string;
    password?: string;
    role?: UserRole;
  };

  if (!identifier || !password) {
    res.status(400).json({ error: 'Email or ID and password are required' });
    return;
  }

  const trimmed = identifier.trim();
  const normalizedRole = role && ['admin', 'faculty', 'student'].includes(role) ? role : null;

  let profileRow = await db
    .prepare(
      `SELECT id, email, role, password_hash, is_active
       FROM profiles WHERE lower(email) = lower(?)`
    )
    .get(trimmed) as
    | { id: number; email: string; role: UserRole; password_hash: string; is_active: number }
    | undefined;

  if (!profileRow) {
    profileRow = await db
      .prepare(
        `SELECT id, email, role, password_hash, is_active
         FROM (
           SELECT p.id, p.email, p.role, p.password_hash, p.is_active, 0 AS lookup_priority
           FROM profiles p
           JOIN students s ON s.profile_id = p.id
           WHERE lower(s.student_code) = lower(?)
              OR lower(s.roll_number) = lower(?)
              OR (s.reg_number IS NOT NULL AND lower(s.reg_number) = lower(?))
           UNION ALL
           SELECT p.id, p.email, p.role, p.password_hash, p.is_active, 1 AS lookup_priority
           FROM profiles p
           JOIN faculty f ON f.profile_id = p.id
           WHERE lower(f.faculty_code) = lower(?)
         ) AS matching_profiles
         ORDER BY lookup_priority
         LIMIT 1`
      )
      .get(trimmed, trimmed, trimmed, trimmed) as typeof profileRow;
  }

  if (!profileRow || !(await verifyPassword(password, profileRow.password_hash))) {
    res.status(401).json({ error: 'Invalid credentials. Contact Admin if you need account access.' });
    return;
  }

  if (!profileRow.is_active) {
    res.status(403).json({ error: 'This account has been deactivated by the administrator.' });
    return;
  }

  if (normalizedRole && profileRow.role !== normalizedRole) {
    res.status(403).json({
      error: `This account belongs to the ${profileRow.role.toUpperCase()} portal. Please switch to the ${profileRow.role} login tab.`,
    });
    return;
  }

  const user = await getAuthUserByProfileId(profileRow.id);
  if (!user) {
    res.status(500).json({ error: 'Unable to load user profile' });
    return;
  }

  const token = createAccessToken(user.id, user.role);
  res.json({ token, user });
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

const ALLOWED_GENDERS = new Set(['Male', 'Female', 'Other', 'Prefer not to say', '']);

function normalizeDobToIso(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  // Already ISO YYYY-MM-DD
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or D/M/YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    // If first > 12, definitely DD/MM/YYYY; otherwise treat as DD/MM/YYYY (Indian BPUT format) unless second > 12 (MM/DD/YYYY)
    if (second > 12 && first <= 12) {
      return `${dmy[3]}-${String(first).padStart(2, '0')}-${String(second).padStart(2, '0')}`;
    }
    return `${dmy[3]}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
  }
  return s;
}

authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const { fullName, dob, gender, phone, regNumber } = req.body as {
    fullName?: string;
    dob?: string;
    gender?: string;
    phone?: string;
    regNumber?: string;
  };

  if (fullName !== undefined && fullName.trim().length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters' });
    return;
  }

  if (gender !== undefined && !ALLOWED_GENDERS.has(gender.trim())) {
    res.status(400).json({ error: 'Please select a valid gender option' });
    return;
  }

  const normalizedReg = regNumber !== undefined ? regNumber.trim().toUpperCase() || null : undefined;
  if (user.role === 'student' && user.studentId && normalizedReg) {
    if (!/^[A-Z0-9-]{5,24}$/.test(normalizedReg)) {
      res.status(400).json({
        error: 'Registration number must be 5–24 alphanumeric characters (e.g. 2401297001).',
      });
      return;
    }
    const conflict = await db
      .prepare(
        `SELECT id FROM students WHERE lower(reg_number) = lower(?) AND id <> ?`
      )
      .get(normalizedReg, user.studentId) as { id: number } | undefined;
    if (conflict) {
      res.status(409).json({
        error: 'This BPUT / University Registration Number is already assigned to another student.',
      });
      return;
    }
  }

  const normalizedDob = dob !== undefined ? normalizeDobToIso(dob) : undefined;
  if (user.role === 'student' && dob !== undefined && (!normalizedDob || !isValidIsoDate(normalizedDob))) {
    res.status(400).json({ error: 'Enter a valid date of birth. It cannot be cleared.' });
    return;
  }
  const updatedPasswordHash =
    user.role === 'student' && normalizedDob && normalizedDob !== user.dob
      ? hashPassword(formatStudentPasswordFromDob(normalizedDob))
      : null;

  await db.prepare(
    `UPDATE profiles
     SET full_name = COALESCE(?, full_name),
         dob = CASE WHEN ? = 1 THEN ? ELSE dob END,
         password_hash = COALESCE(?, password_hash),
         gender = CASE WHEN ? = 1 THEN ? ELSE gender END,
         phone = CASE WHEN ? = 1 THEN ? ELSE phone END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    fullName ? fullName.trim() : null,
    dob !== undefined ? 1 : 0,
    normalizedDob ?? null,
    updatedPasswordHash,
    gender !== undefined ? 1 : 0,
    gender !== undefined ? gender.trim() || null : null,
    phone !== undefined ? 1 : 0,
    phone !== undefined ? phone.trim() || null : null,
    user.id
  );

  if (user.role === 'student' && user.studentId && normalizedReg !== undefined) {
    await db.prepare('UPDATE students SET reg_number = ? WHERE id = ?').run(
      normalizedReg,
      user.studentId
    );
  }

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'PROFILE_UPDATED',
    entityType: 'profiles',
    entityId: user.id,
    newValue: { fullName, dob: normalizedDob, gender, phone, regNumber: normalizedReg },
  });

  const updated = await getAuthUserByProfileId(user.id);
  res.json({ user: updated });
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'student') {
    res.status(403).json({ error: 'Update your date of birth in your profile to change your password.' });
    return;
  }

  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };

  if (!currentPassword || !newPassword || newPassword.length < 6) {
    res.status(400).json({ error: 'Current password and a new password (min 6 chars) are required' });
    return;
  }

  if (currentPassword === newPassword) {
    res.status(400).json({ error: 'New password must be different from your current password' });
    return;
  }

  const row = await db
    .prepare('SELECT password_hash FROM profiles WHERE id = ?')
    .get(user.id) as { password_hash: string } | undefined;

  if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }

  await db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(newPassword),
    user.id
  );

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'PASSWORD_CHANGED',
    entityType: 'profiles',
    entityId: user.id,
  });

  res.json({ success: true });
});

// Rate limiter for forgot-password reset verification (5 attempts per 5 minutes per identifier)
const resetAttempts = new Map<string, { count: number; resetAt: number }>();

/**
 * POST /api/auth/reset-password
 * Self-service password reset verified by Institutional Identifier (Email / Roll / BPUT Reg No / Faculty ID)
 * plus stored Date of Birth.
 */
authRouter.post('/reset-password', async (req, res) => {
  const { identifier, dob, newPassword } = req.body as {
    identifier?: string;
    dob?: string;
    newPassword?: string;
  };

  if (!identifier?.trim() || !dob?.trim() || !newPassword) {
    res.status(400).json({
      error: 'Email/ID, Date of Birth, and a new password are all required.',
    });
    return;
  }

  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    return;
  }

  const key = identifier.trim().toLowerCase();
  const now = Date.now();
  const bucket = resetAttempts.get(key);
  if (bucket && now < bucket.resetAt && bucket.count >= 5) {
    const waitSec = Math.ceil((bucket.resetAt - now) / 1000);
    res.status(429).json({
      error: `Too many reset attempts. Please try again in ${waitSec} seconds.`,
    });
    return;
  }

  const trimmed = identifier.trim();
  let profileRow = await db
    .prepare(`SELECT id, dob, is_active FROM profiles WHERE lower(email) = lower(?)`)
    .get(trimmed) as { id: number; dob: string | null; is_active: number } | undefined;

  if (!profileRow) {
    profileRow = await db
      .prepare(
        `SELECT p.id, p.dob, p.is_active
         FROM profiles p
         JOIN students s ON s.profile_id = p.id
         WHERE lower(s.student_code) = lower(?)
            OR lower(s.roll_number) = lower(?)
            OR (s.reg_number IS NOT NULL AND lower(s.reg_number) = lower(?))`
      )
      .get(trimmed, trimmed, trimmed)as typeof profileRow;
  }

  if (!profileRow) {
    profileRow = await db
      .prepare(
        `SELECT p.id, p.dob, p.is_active
         FROM profiles p
         JOIN faculty f ON f.profile_id = p.id
         WHERE lower(f.faculty_code) = lower(?)`
      )
      .get(trimmed) as typeof profileRow;
  }

  const expectedDob = normalizeDobToIso(profileRow?.dob);
  const providedDob = normalizeDobToIso(dob);

  if (!profileRow || !profileRow.is_active || !expectedDob || !providedDob || expectedDob !== providedDob) {
    if (!bucket || now >= bucket.resetAt) {
      resetAttempts.set(key, { count: 1, resetAt: now + 300_000 });
    } else {
      bucket.count += 1;
    }
    res.status(400).json({
      error: 'Account details or Date of Birth did not match our records. Contact Admin if DOB is not set.',
    });
    return;
  }

  resetAttempts.delete(key);

  await db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(newPassword),
    profileRow.id
  );

  await writeAuditLog({
    actorProfileId: profileRow.id,
    action: 'PASSWORD_RESET',
    entityType: 'profiles',
    entityId: profileRow.id,
    reason: 'Self-service DOB-verified password reset',
  });

  res.json({ success: true, message: 'Password reset successful. You can now sign in with your new password.' });
});

authRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const rows = await db
    .prepare(
      `SELECT id, title, message, type, related_session_id AS relatedSessionId,
              is_read AS isRead, created_at AS createdAt
       FROM notifications
       WHERE recipient_profile_id = ?
       ORDER BY id DESC
       LIMIT 50`
    )
    .all(req.authUser!.id) as Array<{
      id: number;
      title: string;
      message: string;
      type: string;
      relatedSessionId: number | null;
      isRead: number;
      createdAt: string;
    }>;

  res.json({
    notifications: rows.map((r) => ({ ...r, isRead: Boolean(r.isRead) })),
  });
});

authRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const notifId = Number(req.params.id);
  await db.prepare(
    'UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_profile_id = ?'
  ).run(notifId, req.authUser!.id);
  res.json({ success: true });
});

authRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  await db.prepare('UPDATE notifications SET is_read = 1 WHERE recipient_profile_id = ?').run(
    req.authUser!.id
  );
  res.json({ success: true });
});
