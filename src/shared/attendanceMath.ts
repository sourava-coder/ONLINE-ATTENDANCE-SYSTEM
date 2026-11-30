import crypto from 'node:crypto';

export interface GpsVerificationResult {
  verified: boolean;
  distanceMeters: number;
  maxRadiusMeters: number;
  status: 'verified' | 'out_of_range' | 'unavailable';
}

export interface QrPayload {
  sessionId: number;
  nonce: string;
  expiresAt: number;
  sig: string;
}

const EARTH_RADIUS_METERS = 6_371_000;

/**
 * Calculates great-circle distance in meters between two WGS-84 coordinates using Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 10) / 10;
}

/**
 * Validates student GPS coordinates against classroom geofence radius.
 */
export function verifyGpsWithinRadius(
  studentLat: number | null | undefined,
  studentLng: number | null | undefined,
  roomLat: number,
  roomLng: number,
  maxRadiusMeters: number
): GpsVerificationResult {
  if (
    typeof studentLat !== 'number' ||
    typeof studentLng !== 'number' ||
    Number.isNaN(studentLat) ||
    Number.isNaN(studentLng)
  ) {
    return {
      verified: false,
      distanceMeters: -1,
      maxRadiusMeters,
      status: 'unavailable',
    };
  }

  const distanceMeters = haversineDistanceMeters(studentLat, studentLng, roomLat, roomLng);
  const verified = distanceMeters <= maxRadiusMeters;
  return {
    verified,
    distanceMeters,
    maxRadiusMeters,
    status: verified ? 'verified' : 'out_of_range',
  };
}

/**
 * Calculates attendance percentage dynamically: (attended / total) * 100.
 */
export function computeAttendancePercentage(attended: number, total: number): number {
  if (total <= 0) return 0;
  const clampedAttended = Math.max(0, Math.min(attended, total));
  return Math.round((clampedAttended / total) * 100);
}

/**
 * Evaluates whether attendance meets the minimum threshold.
 */
export function evaluateAttendanceHealth(
  percentage: number,
  threshold: number
): 'safe' | 'shortage' {
  return percentage >= threshold ? 'safe' : 'shortage';
}

/**
 * Generates an HMAC-SHA256 signed QR payload string for a live attendance session.
 */
export function signQrPayload(
  sessionId: number,
  nonce: string,
  expiresAt: number,
  secret: string
): string {
  const data = `${sessionId}.${nonce}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('hex');
  return `BECQR:${data}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed QR payload string against expected session, expiry, and secret.
 */
export function verifyQrPayload(
  token: string,
  expectedSessionId: number,
  expectedNonce: string,
  nowMs: number,
  secret: string
): { valid: boolean; reason?: string; parsed?: QrPayload } {
  if (!token || !token.startsWith('BECQR:')) {
    return { valid: false, reason: 'Invalid QR code format' };
  }
  const parts = token.slice(6).split('.');
  if (parts.length !== 4) {
    return { valid: false, reason: 'Malformed QR payload' };
  }

  const [sessionIdStr, nonce, expiresAtStr, sig] = parts;
  const sessionId = Number(sessionIdStr);
  const expiresAt = Number(expiresAtStr);

  if (!Number.isInteger(sessionId) || !Number.isFinite(expiresAt) || !nonce || !sig) {
    return { valid: false, reason: 'Corrupted QR metadata' };
  }

  if (sessionId !== expectedSessionId) {
    return { valid: false, reason: 'QR code does not match this attendance session' };
  }

  if (nowMs > expiresAt) {
    return { valid: false, reason: 'QR code has expired. Please scan the refreshed QR code.' };
  }

  if (nonce !== expectedNonce) {
    return { valid: false, reason: 'QR code was rotated or replayed. Scan the latest QR code.' };
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}.${nonce}.${expiresAt}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'QR signature verification failed' };
  }

  return {
    valid: true,
    parsed: { sessionId, nonce, expiresAt, sig },
  };
}

/**
 * Generates a cryptographically secure 4-digit numeric OTP code (1000-9999).
 */
export function generateFourDigitCode(): string {
  return String(crypto.randomInt(1000, 10000));
}

/**
 * Computes real cosine similarity (0-100%) between two numeric biometric descriptor vectors.
 * Returns 0 if vectors are invalid or empty. Never invents synthetic scores.
 */
export function computeCosineSimilarityPercent(vecA: number[], vecB: number[]): number {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  const clamped = Math.max(0, Math.min(1, cosine));
  return Math.round(clamped * 1000) / 10;
}

export function computeDescriptorDistance(vecA: number[], vecB: number[]): number | null {
  if (
    !Array.isArray(vecA) ||
    !Array.isArray(vecB) ||
    vecA.length === 0 ||
    vecA.length !== vecB.length
  ) {
    return null;
  }

  let squaredDistance = 0;
  for (let i = 0; i < vecA.length; i++) {
    if (!Number.isFinite(vecA[i]) || !Number.isFinite(vecB[i])) return null;
    const difference = vecA[i] - vecB[i];
    squaredDistance += difference * difference;
  }
  return Math.sqrt(squaredDistance);
}

/**
 * Safely escapes CSV cell values and defends against spreadsheet formula injection.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}
