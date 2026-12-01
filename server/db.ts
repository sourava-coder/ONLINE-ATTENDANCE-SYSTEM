import type Database from 'better-sqlite3';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, types, type PoolClient } from 'pg';
import type { SystemSettings } from '../src/shared/types.ts';

export const isPostgres = Boolean(process.env.DATABASE_URL);
if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required in production; refusing to start with ephemeral SQLite storage.');
}

const pgPool = isPostgres
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: process.env.VERCEL ? 1 : 10 })
  : null;
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1184, (value) => new Date(value).toISOString());
const transactionContext = new AsyncLocalStorage<{ client?: PoolClient; sqlite?: boolean }>();
let sqliteTransactionLock: Promise<void> = Promise.resolve();
let sqliteTransactionLocked = false;

type RunResult = { lastInsertRowid: number | bigint; changes: number };

function normalizePostgresSql(sql: string): string {
  let normalized = sql
    .replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO')
    .replace(/\bdatetime\s*\(\s*'now'\s*\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/\bdate\s*\(([^()]+)\)/gi, '($1)::DATE')
    .replace(/\bAS\s+([A-Za-z_][A-Za-z0-9_]*)/g, (match, alias: string) =>
      /[A-Z]/.test(alias) ? `AS "${alias}"` : match
    );

  let placeholder = 0;
  let quote: "'" | '"' | '`' | null = null;
  normalized = normalized.replace(/'|'|"|`|--[^\r\n]*|\/\*[\s\S]*?\*\/|\?/g, (part) => {
    if (part === '--' || part.startsWith('--') || part.startsWith('/*')) return part;
    if (quote) {
      if (part === quote) quote = null;
      return part;
    }
    if (part === "'" || part === '"' || part === '`') {
      quote = part as "'" | '"' | '`';
      return part;
    }
    if (part === '?') return `$${++placeholder}`;
    return part;
  });
  return normalized;
}

function normalizeDatabaseError(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code?: unknown }).code);
    if (code === '23505') throw new Error(`UNIQUE constraint failed: ${(error as { message?: string }).message ?? ''}`);
    if (code === '23503') throw new Error(`FOREIGN KEY constraint failed: ${(error as { message?: string }).message ?? ''}`);
  }
  throw error;
}

const ID_TABLES = new Set([
  'profiles', 'departments', 'academic_sessions', 'semesters', 'sections', 'students',
  'faculty', 'subjects', 'classrooms', 'student_enrollments', 'faculty_assignments',
  'attendance_sessions', 'attendance_records', 'face_verification_records', 'notifications',
  'audit_logs',
]);

async function runPostgres(sql: string, values: unknown[] = []): Promise<RunResult> {
  const ignoreConflicts = /^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(sql);
  const client = transactionContext.getStore()?.client ?? pgPool!;
  const insert = /^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+([a-z_][a-z0-9_]*)/i.exec(sql);
  const shouldReturnId = Boolean(insert && ID_TABLES.has(insert[1].toLowerCase()) && !/\bRETURNING\b/i.test(sql));
  if (/^\s*DELETE\s+FROM\s+sqlite_sequence\b/i.test(sql)) {
    const table = String(values[0] ?? '');
    if (!ID_TABLES.has(table)) return { lastInsertRowid: 0, changes: 0 };
    const sequence = `pg_get_serial_sequence('${table}', 'id')`;
    const result = await client.query(
      `SELECT setval(${sequence}, COALESCE((SELECT MAX(id) FROM "${table}"), 1), EXISTS (SELECT 1 FROM "${table}"))`
    );
    return { lastInsertRowid: 0, changes: result.rowCount ?? 0 };
  }
  const statement = `${sql}${ignoreConflicts ? ' ON CONFLICT DO NOTHING' : ''}${shouldReturnId ? ' RETURNING id' : ''}`;
  try {
    const result = await client.query(normalizePostgresSql(statement), values);
    const id = result.rows[0]?.id;
    return { lastInsertRowid: id === undefined ? 0 : Number(id), changes: result.rowCount ?? 0 };
  } catch (error) {
    normalizeDatabaseError(error);
  }
}

async function queryPostgres(sql: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const client = transactionContext.getStore()?.client ?? pgPool!;
  try {
    return (await client.query(normalizePostgresSql(sql), values)).rows;
  } catch (error) {
    normalizeDatabaseError(error);
  }
}

const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || './data/attendance.db');
let sqliteDb: Database.Database | null = null;
if (!isPostgres) {
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
  const require = createRequire(path.join(process.cwd(), 'package.json'));
  const SQLiteDatabase = require('better-sqlite3') as typeof import('better-sqlite3');
  sqliteDb = new SQLiteDatabase(dbPath);
  sqliteDb.pragma('journal_mode = WAL');
  sqliteDb.pragma('foreign_keys = ON');
}

export const db: any = {
  prepare(sql: string) {
    return {
      get(...values: unknown[]) {
        if (isPostgres) return queryPostgres(sql, values).then((rows) => rows[0]);
        if (sqliteTransactionLocked && !transactionContext.getStore()?.sqlite) {
          return sqliteTransactionLock.then(() => sqliteDb!.prepare(sql).get(...values));
        }
        return sqliteDb!.prepare(sql).get(...values) as Record<string, unknown> | undefined;
      },
      all(...values: unknown[]) {
        if (isPostgres) return queryPostgres(sql, values);
        if (sqliteTransactionLocked && !transactionContext.getStore()?.sqlite) {
          return sqliteTransactionLock.then(() => sqliteDb!.prepare(sql).all(...values));
        }
        return sqliteDb!.prepare(sql).all(...values) as Record<string, unknown>[];
      },
      run(...values: unknown[]) {
        if (isPostgres) return runPostgres(sql, values);
        if (sqliteTransactionLocked && !transactionContext.getStore()?.sqlite) {
          return sqliteTransactionLock.then(() => {
            const result = sqliteDb!.prepare(sql).run(...values);
            return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
          });
        }
        const result = sqliteDb!.prepare(sql).run(...values);
        return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
      },
    };
  },
  transaction<T>(callback: () => Promise<T> | T): () => Promise<T> | T {
    if (!isPostgres && callback.constructor.name !== 'AsyncFunction') {
      return () => sqliteDb!.transaction(callback)();
    }
    return () => withTransaction(callback);
  },
  exec(sql: string): void {
    if (sqliteDb) sqliteDb.exec(sql);
  },
  pragma(value: string): void {
    if (sqliteDb) sqliteDb.pragma(value);
  },
};

export async function withTransaction<T>(callback: () => Promise<T> | T): Promise<T> {
  if (isPostgres) {
    const client = await pgPool!.connect();
    try {
      await client.query('BEGIN');
      const result = await transactionContext.run({ client }, async () => callback());
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  const previousLock = sqliteTransactionLock;
  let release!: () => void;
  sqliteTransactionLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  const activeLock = sqliteTransactionLock;
  sqliteTransactionLocked = true;
  await previousLock;
  try {
    sqliteDb!.exec('BEGIN');
    const result = await transactionContext.run({ sqlite: true }, callback);
    sqliteDb!.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      sqliteDb!.exec('ROLLBACK');
    } catch {
      // BEGIN may have failed, in which case there is nothing to roll back.
    }
    throw error;
  } finally {
    release();
    if (sqliteTransactionLock === activeLock) sqliteTransactionLocked = false;
  }
}

export function asyncRoute(
  handler: (req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => Promise<unknown>,
) {
  return (req: import('express').Request, res: import('express').Response, next: import('express').NextFunction): void => {
    try {
      Promise.resolve(handler(req, res, next)).catch(next);
    } catch (error) {
      next(error);
    }
  };
}

export function enableAsyncHandlers(router: import('express').Router): void {
  const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;
  for (const method of methods) {
    const target = router as unknown as Record<string, (...args: unknown[]) => unknown>;
    const register = target[method].bind(router);
    target[method] = (...args: unknown[]) => {
      const wrapped = [...args];
      for (let index = 1; index < wrapped.length; index += 1) {
        const handler = wrapped[index];
        if (typeof handler === 'function') {
          wrapped[index] = asyncRoute(handler as Parameters<typeof asyncRoute>[0]);
        }
      }
      return register(...wrapped);
    };
  }
}

export function initializeSchema(): void {
  if (isPostgres) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'faculty', 'student')),
      password_hash TEXT NOT NULL,
      dob TEXT,
      gender TEXT,
      phone TEXT,
      avatar_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_current INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS semesters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER NOT NULL,
      name TEXT NOT NULL,
      academic_session_id INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(number, academic_session_id)
    );

    CREATE TABLE IF NOT EXISTS sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      year_label TEXT NOT NULL DEFAULT '1st Year',
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(name, department_id, semester_id)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
      student_code TEXT NOT NULL UNIQUE,
      roll_number TEXT NOT NULL UNIQUE,
      reg_number TEXT,
      department_id INTEGER NOT NULL REFERENCES departments(id),
      semester_id INTEGER NOT NULL REFERENCES semesters(id),
      section_id INTEGER NOT NULL REFERENCES sections(id),
      face_descriptor_json TEXT,
      face_consent_given INTEGER NOT NULL DEFAULT 0,
      face_consent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS faculty (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id INTEGER NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
      faculty_code TEXT NOT NULL UNIQUE,
      department_id INTEGER NOT NULL REFERENCES departments(id),
      designation TEXT NOT NULL DEFAULT 'Assistant Professor',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      subject_type TEXT NOT NULL DEFAULT 'THEORY' CHECK(subject_type IN ('THEORY', 'LAB')),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      semester_id INTEGER NOT NULL REFERENCES semesters(id),
      section_id INTEGER REFERENCES sections(id),
      credits INTEGER NOT NULL DEFAULT 3,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      building TEXT NOT NULL DEFAULT 'Academic Block A',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      radius_meters INTEGER NOT NULL DEFAULT 80,
      capacity INTEGER NOT NULL DEFAULT 60,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      academic_session_id INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, subject_id, academic_session_id)
    );

    CREATE TABLE IF NOT EXISTS faculty_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty_id INTEGER NOT NULL REFERENCES faculty(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
      day_of_week TEXT NOT NULL DEFAULT 'Monday',
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '10:00',
      academic_session_id INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(faculty_id, subject_id, section_id, academic_session_id)
    );

    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty_id INTEGER NOT NULL REFERENCES faculty(id),
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      section_id INTEGER NOT NULL REFERENCES sections(id),
      classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
      academic_session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'ended')),
      current_qr_nonce TEXT NOT NULL,
      current_qr_token TEXT NOT NULL,
      current_otp TEXT NOT NULL,
      token_expires_at TEXT NOT NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present', 'absent', 'manual_review')),
      method TEXT NOT NULL DEFAULT 'qr' CHECK(method IN ('qr', 'gps', 'otp', 'manual')),
      marked_at TEXT NOT NULL DEFAULT (datetime('now')),
      qr_verified INTEGER NOT NULL DEFAULT 0,
      otp_verified INTEGER NOT NULL DEFAULT 0,
      gps_verified INTEGER NOT NULL DEFAULT 0,
      gps_distance_meters REAL,
      student_lat REAL,
      student_lng REAL,
      face_verified INTEGER NOT NULL DEFAULT 0,
      face_confidence REAL,
      face_photo_data TEXT,
      manual_override INTEGER NOT NULL DEFAULT 0,
      override_reason TEXT,
      verified_by_profile_id INTEGER REFERENCES profiles(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(session_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS face_verification_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      session_id INTEGER REFERENCES attendance_sessions(id) ON DELETE SET NULL,
      provider TEXT NOT NULL,
      confidence_score REAL,
      threshold_used REAL NOT NULL,
      liveness_passed INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('verified', 'manual_review', 'rejected')),
      reviewed_by_profile_id INTEGER REFERENCES profiles(id),
      review_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      related_session_id INTEGER REFERENCES attendance_sessions(id) ON DELETE SET NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_profile_id INTEGER NOT NULL REFERENCES profiles(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      old_value_json TEXT,
      new_value_json TEXT,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_by INTEGER REFERENCES profiles(id)
    );

    CREATE INDEX IF NOT EXISTS idx_students_section ON students(section_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_student ON student_enrollments(student_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_subject_section ON student_enrollments(subject_id, section_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_faculty ON faculty_assignments(faculty_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_status ON attendance_sessions(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_subject_section ON attendance_sessions(subject_id, section_id);
    CREATE INDEX IF NOT EXISTS idx_records_session ON attendance_records(session_id);
    CREATE INDEX IF NOT EXISTS idx_records_student ON attendance_records(student_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_profile_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON profiles(lower(email));
    CREATE INDEX IF NOT EXISTS idx_students_student_code_lower ON students(lower(student_code));
    CREATE INDEX IF NOT EXISTS idx_students_roll_number_lower ON students(lower(roll_number));
    CREATE INDEX IF NOT EXISTS idx_students_reg_number_lower ON students(lower(reg_number));
    CREATE INDEX IF NOT EXISTS idx_faculty_code_lower ON faculty(lower(faculty_code));
    CREATE INDEX IF NOT EXISTS idx_enrollments_subject_section_session_student
      ON student_enrollments(subject_id, section_id, academic_session_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_subject_section_session_status
      ON attendance_sessions(subject_id, section_id, academic_session_id, status);
    CREATE INDEX IF NOT EXISTS idx_sessions_faculty_status_id
      ON attendance_sessions(faculty_id, status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_records_student_session_status
      ON attendance_records(student_id, session_id, status);
    CREATE INDEX IF NOT EXISTS idx_records_session_status
      ON attendance_records(session_id, status);
  `);

  // Safe idempotent migration for pre-existing local SQLite databases
  const tableSqlRow = sqliteDb!
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'attendance_records'`)
    .get() as { sql?: string } | undefined;

  if (tableSqlRow?.sql && (!tableSqlRow.sql.includes("'gps'") || !tableSqlRow.sql.includes('face_photo_data'))) {
    db.pragma('foreign_keys = OFF');
    const migrateTx = sqliteDb!.transaction(() => {
      sqliteDb!.exec(`
        CREATE TABLE attendance_records_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present', 'absent', 'manual_review')),
          method TEXT NOT NULL DEFAULT 'qr' CHECK(method IN ('qr', 'gps', 'otp', 'manual')),
          marked_at TEXT NOT NULL DEFAULT (datetime('now')),
          qr_verified INTEGER NOT NULL DEFAULT 0,
          otp_verified INTEGER NOT NULL DEFAULT 0,
          gps_verified INTEGER NOT NULL DEFAULT 0,
          gps_distance_meters REAL,
          student_lat REAL,
          student_lng REAL,
          face_verified INTEGER NOT NULL DEFAULT 0,
          face_confidence REAL,
          face_photo_data TEXT,
          manual_override INTEGER NOT NULL DEFAULT 0,
          override_reason TEXT,
          verified_by_profile_id INTEGER REFERENCES profiles(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(session_id, student_id)
        );
        INSERT INTO attendance_records_new
          (id, session_id, student_id, status, method, marked_at, qr_verified, otp_verified,
           gps_verified, gps_distance_meters, student_lat, student_lng, face_verified, face_confidence,
           manual_override, override_reason, verified_by_profile_id, created_at)
        SELECT id, session_id, student_id, status, method, marked_at, qr_verified, otp_verified,
               gps_verified, gps_distance_meters, student_lat, student_lng, face_verified, face_confidence,
               manual_override, override_reason, verified_by_profile_id, created_at
        FROM attendance_records;
        DROP TABLE attendance_records;
        ALTER TABLE attendance_records_new RENAME TO attendance_records;
        CREATE INDEX IF NOT EXISTS idx_records_session ON attendance_records(session_id);
        CREATE INDEX IF NOT EXISTS idx_records_student ON attendance_records(student_id);
      `);
    });
    migrateTx();
    db.pragma('foreign_keys = ON');
  }

  // Safe idempotent migration: add gender column to profiles if missing
  const profileCols = sqliteDb!.prepare(`PRAGMA table_info(profiles)`).all() as Array<{ name: string }>;
  if (!profileCols.some((c) => c.name === 'gender')) {
    sqliteDb!.exec(`ALTER TABLE profiles ADD COLUMN gender TEXT`);
  }
  const subjectCols = sqliteDb!.prepare(`PRAGMA table_info(subjects)`).all() as Array<{ name: string }>;
  if (!subjectCols.some((c) => c.name === 'section_id')) {
    sqliteDb!.exec(`ALTER TABLE subjects ADD COLUMN section_id INTEGER REFERENCES sections(id)`);
  }
}

export async function closeDatabase(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
  } else {
    sqliteDb?.close();
  }
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const rows = (await db.prepare('SELECT key, value FROM system_settings').all()) as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const configuredInstitutionName = map.get('institution_name')?.trim();
  const institutionName = configuredInstitutionName && !/^BEC\b.*\bAttendance\b.*$/i.test(configuredInstitutionName)
    ? configuredInstitutionName
    : 'College Attendance System';
  return {
    min_attendance_percentage: Number(map.get('min_attendance_percentage') ?? 75),
    default_gps_radius_meters: Number(map.get('default_gps_radius_meters') ?? 80),
    qr_expiry_seconds: Number(map.get('qr_expiry_seconds') ?? 30),
    otp_expiry_seconds: Number(map.get('otp_expiry_seconds') ?? 30),
    academic_year: map.get('academic_year') ?? '2025-2026',
    institution_name: institutionName,
    university_standard: map.get('university_standard') ?? 'BPUT Standard',
  };
}

export async function writeAuditLog(params: {
  actorProfileId: number;
  action: string;
  entityType: string;
  entityId?: number | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}): Promise<void> {
  await db.prepare(
    `INSERT INTO audit_logs (actor_profile_id, action, entity_type, entity_id, old_value_json, new_value_json, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorProfileId,
    params.action,
    params.entityType,
    params.entityId ?? null,
    params.oldValue !== undefined ? JSON.stringify(params.oldValue) : null,
    params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
    params.reason ?? null
  );
}
