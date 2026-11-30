import test from 'node:test';
import assert from 'node:assert/strict';
import {
  haversineDistanceMeters,
  verifyGpsWithinRadius,
  computeAttendancePercentage,
  evaluateAttendanceHealth,
  signQrPayload,
  verifyQrPayload,
  generateFourDigitCode,
  computeCosineSimilarityPercent,
  computeDescriptorDistance,
  escapeCsvCell,
} from './attendanceMath';

test('haversineDistanceMeters returns 0 for identical points and accurate distance for nearby points', () => {
  assert.equal(haversineDistanceMeters(20.2961, 85.8245, 20.2961, 85.8245), 0);
  // ~55.6 meters north (0.0005 degrees latitude)
  const dist = haversineDistanceMeters(20.2961, 85.8245, 20.2966, 85.8245);
  assert.ok(dist > 50 && dist < 60, `Expected ~55.6m, got ${dist}`);
});

test('verifyGpsWithinRadius accepts inside 80m and rejects outside 80m', () => {
  const inside = verifyGpsWithinRadius(20.2963, 85.8245, 20.2961, 85.8245, 80);
  assert.equal(inside.verified, true);
  assert.equal(inside.status, 'verified');

  const outside = verifyGpsWithinRadius(20.2980, 85.8245, 20.2961, 85.8245, 80);
  assert.equal(outside.verified, false);
  assert.equal(outside.status, 'out_of_range');
  assert.ok(outside.distanceMeters > 80);

  const missing = verifyGpsWithinRadius(null, undefined, 20.2961, 85.8245, 80);
  assert.equal(missing.verified, false);
  assert.equal(missing.status, 'unavailable');
});

test('attendance percentage and health status calculations', () => {
  assert.equal(computeAttendancePercentage(2, 63), 3);
  assert.equal(computeAttendancePercentage(2, 22), 9);
  assert.equal(computeAttendancePercentage(0, 0), 0);
  assert.equal(computeAttendancePercentage(15, 20), 75);
  assert.equal(evaluateAttendanceHealth(75, 75), 'safe');
  assert.equal(evaluateAttendanceHealth(74, 75), 'shortage');
  assert.equal(evaluateAttendanceHealth(70, 70), 'safe');
});

test('QR payload HMAC signing, verification, expiry, and replay rejection', () => {
  const secret = 'test-signing-secret-key';
  const now = 1_700_000_000_000;
  const expiresAt = now + 30_000;
  const token = signQrPayload(42, 'nonce-abc', expiresAt, secret);

  const ok = verifyQrPayload(token, 42, 'nonce-abc', now + 5_000, secret);
  assert.equal(ok.valid, true);

  const expired = verifyQrPayload(token, 42, 'nonce-abc', expiresAt + 1, secret);
  assert.equal(expired.valid, false);

  const replayed = verifyQrPayload(token, 42, 'nonce-new', now + 5_000, secret);
  assert.equal(replayed.valid, false);

  const wrongSession = verifyQrPayload(token, 99, 'nonce-abc', now + 5_000, secret);
  assert.equal(wrongSession.valid, false);

  const tampered = verifyQrPayload(token.slice(0, -2) + '00', 42, 'nonce-abc', now + 5_000, secret);
  assert.equal(tampered.valid, false);
});

test('generateFourDigitCode creates 4-digit string codes', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateFourDigitCode();
    assert.match(code, /^\d{4}$/);
  }
});

test('computeCosineSimilarityPercent computes real cosine similarity', () => {
  assert.equal(computeCosineSimilarityPercent([1, 0, 1], [1, 0, 1]), 100);
  assert.equal(computeCosineSimilarityPercent([1, 0], [0, 1]), 0);
  const sim = computeCosineSimilarityPercent([0.8, 0.6, 0.2], [0.78, 0.62, 0.21]);
  assert.ok(sim > 99, `Expected >99%, got ${sim}`);
  assert.equal(computeCosineSimilarityPercent([], []), 0);
});

test('computeDescriptorDistance rejects malformed vectors and measures face embedding distance', () => {
  assert.equal(computeDescriptorDistance([0.1, 0.2], [0.1, 0.2]), 0);
  assert.equal(computeDescriptorDistance([0, 0], [0.3, 0.4]), 0.5);
  assert.equal(computeDescriptorDistance([1], [1, 2]), null);
  assert.equal(computeDescriptorDistance([Number.NaN], [0]), null);
});

test('escapeCsvCell neutralizes spreadsheet formulas and quotes commas', () => {
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('Hello, World'), '"Hello, World"');
  assert.equal(escapeCsvCell('Normal'), 'Normal');
});
