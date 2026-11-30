import type { Server as HttpServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { db, getSystemSettings, isPostgres, withTransaction } from './db.js';
import { QR_SIGNING_SECRET } from './auth.js';
import { generateFourDigitCode, signQrPayload } from '../src/shared/attendanceMath.ts';

type SessionCredentials = {
  nonce: string;
  token: string;
  otp: string;
  expiresAt: string;
};

async function createCredentials(sessionId: number): Promise<SessionCredentials> {
  const settings = await getSystemSettings();
  const expiresAtMs = Date.now() + (Number(settings.qr_expiry_seconds) || 30) * 1000;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const nonce = randomBytes(12).toString('hex');
  return {
    nonce,
    token: signQrPayload(sessionId, nonce, expiresAtMs, QR_SIGNING_SECRET),
    otp: generateFourDigitCode(),
    expiresAt,
  };
}

async function updateCredentials(sessionId: number, onlyIfExpired: boolean): Promise<SessionCredentials | null> {
  return withTransaction(async () => {
    const lockClause = isPostgres ? ' FOR UPDATE' : '';
    const session = await db.prepare(
      `SELECT status, token_expires_at, current_qr_nonce, current_qr_token, current_otp
       FROM attendance_sessions WHERE id = ?${lockClause}`,
    ).get(sessionId) as Record<string, unknown> | undefined;

    if (!session || session.status !== 'active') return null;

    const expiresAt = session.token_expires_at == null ? 0 : new Date(session.token_expires_at as string | number).getTime();
    if (onlyIfExpired && expiresAt > Date.now()) {
      return {
        nonce: String(session.current_qr_nonce ?? ''),
        token: String(session.current_qr_token ?? ''),
        otp: String(session.current_otp ?? ''),
        expiresAt: new Date(expiresAt).toISOString(),
      };
    }

    const credentials = await createCredentials(sessionId);
    await db.prepare(
      `UPDATE attendance_sessions
       SET current_qr_nonce = ?, current_qr_token = ?, current_otp = ?, token_expires_at = ?
       WHERE id = ?`,
    ).run(credentials.nonce, credentials.token, credentials.otp, credentials.expiresAt, sessionId);
    return credentials;
  });
}

export function attachRealtimeServer(server: HttpServer): void {
  void server;
}

export function broadcastToAll(event: Record<string, unknown>): void {
  void event;
}

export function broadcastToProfiles(profileIds: number[], event: Record<string, unknown>): void {
  void profileIds;
  void event;
}

export function rotateSessionCredentials(sessionId: number): Promise<SessionCredentials | null> {
  return updateCredentials(sessionId, false);
}

export function ensureSessionCredentials(sessionId: number): Promise<SessionCredentials | null> {
  return updateCredentials(sessionId, true);
}
