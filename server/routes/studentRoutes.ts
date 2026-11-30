import { Router } from 'express';
import { db, enableAsyncHandlers, getSystemSettings, writeAuditLog } from '../db.ts';
import {
  checkOtpRateLimit,
  clearOtpFailures,
  getAuthUserByProfileId,
  QR_SIGNING_SECRET,
  recordOtpFailure,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../auth.ts';
import {
  computeCosineSimilarityPercent,
  computeDescriptorDistance,
  computeAttendancePercentage,
  escapeCsvCell,
  evaluateAttendanceHealth,
  verifyGpsWithinRadius,
  verifyQrPayload,
} from '../../src/shared/attendanceMath.ts';
import { broadcastToProfiles, ensureSessionCredentials } from '../realtime.ts';
import type {
  ActiveSessionBanner,
  AttendanceLogItem,
  StudentDashboardData,
  StudentSubjectSnapshot,
} from '../../src/shared/types.ts';

export const studentRouter = Router();
enableAsyncHandlers(studentRouter);
studentRouter.use(requireAuth, requireRole('student'));

studentRouter.get('/dashboard', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (!user.studentId) {
    res.status(404).json({ error: 'Student profile record not found' });
    return;
  }

  const settings = await getSystemSettings();
  const threshold = settings.min_attendance_percentage;

  // Fetch all enrolled subjects with real conducted session counts and student's attended counts
  const subjectRows = await db
    .prepare(
      `SELECT
         sub.id AS subjectId,
         sub.code AS subjectCode,
         sub.name AS subjectName,
         sub.subject_type AS subjectType,
         COALESCE(
           (SELECT p.full_name
            FROM faculty_assignments fa
            JOIN faculty f ON f.id = fa.faculty_id
            JOIN profiles p ON p.id = f.profile_id
            WHERE fa.subject_id = sub.id AND fa.section_id = se.section_id
            LIMIT 1),
           'Faculty'
         ) AS facultyName,
         (SELECT COUNT(*)
          FROM attendance_sessions sess
          WHERE sess.subject_id = sub.id
            AND sess.section_id = se.section_id
            AND sess.academic_session_id = se.academic_session_id
             AND sess.status = 'ended'
         ) AS conducted,
         (SELECT COUNT(*)
          FROM attendance_records rec
          JOIN attendance_sessions sess ON sess.id = rec.session_id
          WHERE rec.student_id = se.student_id
            AND sess.subject_id = sub.id
            AND sess.section_id = se.section_id
            AND sess.academic_session_id = se.academic_session_id
            AND sess.status = 'ended'
            AND rec.status = 'present'
         ) AS attended
       FROM student_enrollments se
       JOIN subjects sub ON sub.id = se.subject_id
       WHERE se.student_id = ?
       ORDER BY se.id ASC`
    )
    .all(user.studentId) as Array<{
      subjectId: number;
      subjectCode: string;
      subjectName: string;
      subjectType: 'THEORY' | 'LAB';
      facultyName: string;
      conducted: number;
      attended: number;
    }>;

  let totalConducted = 0;
  let totalAttended = 0;
  let safeSubjects = 0;
  let shortageSubjects = 0;

  const subjects: StudentSubjectSnapshot[] = subjectRows.map((row) => {
    totalConducted += row.conducted;
    totalAttended += row.attended;
    const missed = Math.max(0, row.conducted - row.attended);
    const percentage = computeAttendancePercentage(row.attended, row.conducted);
    const status = evaluateAttendanceHealth(percentage, threshold);
    if (status === 'safe') safeSubjects += 1;
    else shortageSubjects += 1;
    return {
      subjectId: row.subjectId,
      subjectCode: row.subjectCode,
      subjectName: row.subjectName,
      subjectType: row.subjectType,
      facultyName: row.facultyName,
      attended: row.attended,
      conducted: row.conducted,
      missed,
      percentage,
      status,
    };
  });

  const overallPercentage = computeAttendancePercentage(totalAttended, totalConducted);
  const totalMissed = Math.max(0, totalConducted - totalAttended);

  // Active sessions available for this student's enrolled subjects/sections
  const activeSessionRows = await db
    .prepare(
      `SELECT
         sess.id AS sessionId,
         sub.id AS subjectId,
         sub.code AS subjectCode,
         sub.name AS subjectName,
         fp.full_name AS facultyName,
         c.name AS classroomName,
         c.code AS classroomCode,
         c.latitude AS classroomLat,
         c.longitude AS classroomLng,
         c.radius_meters AS radiusMeters,
         sess.started_at AS startedAt,
         sess.token_expires_at AS tokenExpiresAt,
         EXISTS(
           SELECT 1 FROM attendance_records ar
           WHERE ar.session_id = sess.id AND ar.student_id = se.student_id
         ) AS alreadyMarked
       FROM attendance_sessions sess
       JOIN student_enrollments se
         ON se.subject_id = sess.subject_id
        AND se.section_id = sess.section_id
        AND se.academic_session_id = sess.academic_session_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN faculty f ON f.id = sess.faculty_id
       JOIN profiles fp ON fp.id = f.profile_id
       JOIN classrooms c ON c.id = sess.classroom_id
       WHERE se.student_id = ? AND sess.status = 'active'
       ORDER BY sess.started_at DESC`
    )
    .all(user.studentId) as Array<Omit<ActiveSessionBanner, 'alreadyMarked'> & { alreadyMarked: number }>;

  const logsCountRow = await db
    .prepare('SELECT COUNT(*) as cnt FROM attendance_records WHERE student_id = ?')
   .get(user.studentId) as { cnt: number };

  const unreadRow = await db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE recipient_profile_id = ? AND is_read = 0')
    .get(user.id) as { cnt: number };

  const payload: StudentDashboardData = {
    profile: user,
    settings,
    summary: {
      overallPercentage,
      totalConducted,
      totalAttended,
      totalMissed,
      safeSubjects,
      shortageSubjects,
      totalSubjects: subjects.length,
      examEligible: overallPercentage >= threshold,
    },
    subjects,
    activeSessions: activeSessionRows.map((a) => ({
      ...a,
      alreadyMarked: Boolean(a.alreadyMarked),
    })),
    recentLogsCount: logsCountRow.cnt,
    unreadNotifications: unreadRow.cnt,
  };

  res.json(payload);
});

studentRouter.get('/logs', async (req:AuthRequest, res) => {
  const user = req.authUser!;
  const rows = await db
    .prepare(
      `SELECT
         ar.id,
         ar.session_id AS sessionId,
         sub.code AS subjectCode,
         sub.name AS subjectName,
         sub.subject_type AS subjectType,
         fp.full_name AS facultyName,
         c.name AS classroomName,
         ar.status,
         ar.method,
         ar.marked_at AS markedAt,
         ar.qr_verified AS qrVerified,
         ar.otp_verified AS otpVerified,
         ar.gps_verified AS gpsVerified,
         ar.gps_distance_meters AS gpsDistanceMeters,
         ar.face_verified AS faceVerified,
         ar.face_confidence AS faceConfidence,
         ar.manual_override AS manualOverride,
         ar.override_reason AS overrideReason
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN faculty f ON f.id = sess.faculty_id
       JOIN profiles fp ON fp.id = f.profile_id
       JOIN classrooms c ON c.id = sess.classroom_id
       WHERE ar.student_id = ?
       ORDER BY ar.marked_at DESC
       LIMIT 100`
    )
    .all(user.studentId!) as Array<Record<string, unknown>>;

  const logs: AttendanceLogItem[] = rows.map((r) => ({
    id: Number(r.id),
    sessionId: Number(r.sessionId),
    subjectCode: String(r.subjectCode),
    subjectName: String(r.subjectName),
    subjectType: String(r.subjectType),
    facultyName: String(r.facultyName),
    classroomName: String(r.classroomName),
    status: String(r.status),
    method: String(r.method),
    markedAt: String(r.markedAt),
    qrVerified: Boolean(r.qrVerified),
    otpVerified: Boolean(r.otpVerified),
    gpsVerified: Boolean(r.gpsVerified),
    gpsDistanceMeters: r.gpsDistanceMeters !== null ? Number(r.gpsDistanceMeters) : null,
    faceVerified: Boolean(r.faceVerified),
    faceConfidence: r.faceConfidence !== null ? Number(r.faceConfidence) : null,
    manualOverride: Boolean(r.manualOverride),
    overrideReason: r.overrideReason ? String(r.overrideReason) : null,
  }));

  res.json({ logs });
});

/**
 * POST /api/student/attendance/submit
 * Transaction-safe attendance submission using a valid QR, campus GPS geofence, or rotating OTP.
 * A valid attendance factor marks the enrolled student present immediately.
 */
studentRouter.post('/attendance/submit', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (!user.studentId) {
    res.status(404).json({ error: 'Student account not found' });
    return;
  }

  const {
    verificationOption,
    sessionId: rawSessionId,
    qrToken,
    otpCode,
    latitude,
    longitude,
    faceDescriptor,
  } = req.body as {
    verificationOption?: 'qr' | 'gps' | 'otp';
    sessionId?: number;
    qrToken?: string;
    otpCode?: string;
    latitude?: number | null;
    longitude?: number | null;
    faceDescriptor?: number[];
  };

  // Determine which of the 3 options is being submitted
  const option: 'qr' | 'gps' | 'otp' =
    verificationOption === 'qr' || verificationOption === 'gps' || verificationOption === 'otp'
      ? verificationOption
      : qrToken && qrToken.trim()
        ? 'qr'
        : otpCode && otpCode.trim()
          ? 'otp'
          : 'gps';

  // Resolve sessionId from QR payload if student scanned directly without pre-selecting
  let targetSessionId = Number(rawSessionId || 0);
  if (!targetSessionId && qrToken && qrToken.startsWith('BECQR:')) {
    const parts = qrToken.slice(6).split('.');
    if (parts.length === 4 && Number.isInteger(Number(parts[0]))) {
      targetSessionId = Number(parts[0]);
    }
  }

  if (!targetSessionId) {
    res.status(400).json({ error: 'Select an active class session or scan a valid classroom QR code.' });
    return;
  }

  await ensureSessionCredentials(targetSessionId);
  const session = await db
    .prepare(
      `SELECT sess.*, c.latitude AS room_lat, c.longitude AS room_lng, c.radius_meters,
              c.name AS classroom_name, sub.code AS subject_code, sub.name AS subject_name,
              f.profile_id AS faculty_profile_id
       FROM attendance_sessions sess
       JOIN classrooms c ON c.id = sess.classroom_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN faculty f ON f.id = sess.faculty_id
       WHERE sess.id = ?`
    )
    .get(targetSessionId) as
    | {
        id: number;
        subject_id: number;
        section_id: number;
        status: string;
        current_qr_nonce: string;
        current_qr_token: string;
        current_otp: string;
        token_expires_at: string;
        room_lat: number;
        room_lng: number;
        radius_meters: number;
        classroom_name: string;
        subject_code: string;
        subject_name: string;
        faculty_profile_id: number;
      }
    | undefined;

  if (!session || session.status !== 'active') {
    res.status(400).json({ error: 'Attendance session is no longer active.' });
    return;
  }

  // Verify student is enrolled in this subject & section
  const enrollment = await db
    .prepare(
      `SELECT id FROM student_enrollments
       WHERE student_id = ? AND subject_id = ? AND section_id = ?`
    )
    .get(user.studentId, session.subject_id, session.section_id);

  if (!enrollment) {
    res.status(403).json({ error: 'You are not enrolled in this subject/section.' });
return;
  }

  // Check duplicate early
  const existingRecord = await db
    .prepare('SELECT id, status FROM attendance_records WHERE session_id = ? AND student_id = ?')
    .get(session.id, user.studentId) as { id: number; status: string } | undefined;

  if (existingRecord) {
    res.status(409).json({
      error: `Attendance already recorded for this session (Status: ${existingRecord.status}).`,
    });
    return;
  }

  const settings = await getSystemSettings();
  const maxRadius = session.radius_meters || settings.default_gps_radius_meters || 80;
  const nowMs = Date.now();
  const expiresMs = new Date(session.token_expires_at).getTime();

  let qrVerified = false;
  let otpVerified = false;
  let faceVerified = false;
  let faceConfidence: number | null = null;
  let gpsCheck = verifyGpsWithinRadius(
    latitude,
    longitude,
    session.room_lat,
    session.room_lng,
    maxRadius
  );

  // Validate primary factor according to selected option (Option 1: QR, Option 2: GPS, Option 3: 4-Digit Code)
  if (option === 'qr') {
    if (!qrToken || !qrToken.trim()) {
      res.status(400).json({ error: 'Option 1 requires scanning a valid classroom QR code.' });
      return;
    }
    const qrResult = verifyQrPayload(
      qrToken.trim(),
      session.id,
      session.current_qr_nonce,
      nowMs,
      QR_SIGNING_SECRET
    );
    if (!qrResult.valid) {
      res.status(400).json({ error: qrResult.reason || 'QR verification failed. Try Option 2 (GPS).' });
      return;
    }

    if (
      !Array.isArray(faceDescriptor) ||
      faceDescriptor.length !== 128 ||
      !faceDescriptor.every((value) => Number.isFinite(value) && value >= -1 && value <= 1)
    ) {
      res.status(400).json({ error: 'Live face scan is required after scanning the QR.' });
      return;
    }

    const enrolledFace = await db
      .prepare('SELECT face_descriptor_json, face_consent_given FROM students WHERE id = ?')
      .get(user.studentId) as { face_descriptor_json: string | null; face_consent_given: number } | undefined;
    if (!enrolledFace?.face_consent_given || !enrolledFace.face_descriptor_json) {
      res.status(403).json({ error: 'Enroll your face with consent in Profile before using QR attendance.' });
      return;
    }

    let enrolledDescriptor: number[];
    try {
      enrolledDescriptor = JSON.parse(enrolledFace.face_descriptor_json) as number[];
    } catch {
      res.status(409).json({ error: 'Face enrollment is invalid. Re-enroll your face in Profile.' });
      return;
    }
    if (
      !Array.isArray(enrolledDescriptor) ||
      enrolledDescriptor.length !== 128 ||
      !enrolledDescriptor.every((value) => Number.isFinite(value) && value >= -1 && value <= 1)
    ) {
      res.status(409).json({ error: 'Face enrollment is outdated. Re-enroll your face in Profile.' });
      return;
    }

    const faceDistance = computeDescriptorDistance(enrolledDescriptor, faceDescriptor);
    if (faceDistance === null || faceDistance > 0.6) {
      res.status(403).json({ error: 'Face did not match the enrolled profile. Try again or use location/PIN.' });
      return;
    }
    faceVerified = true;
    faceConfidence = computeCosineSimilarityPercent(enrolledDescriptor, faceDescriptor);
    qrVerified = true;
  } else if (option === 'gps') {
    if (gpsCheck.status === 'unavailable') {
      res.status(400).json({
        error: 'Option 2 requires live GPS coordinates. If GPS is unavailable indoors, switch to Option 3 (4-Digit Code).',
        gps: gpsCheck,
      });
      return;
    }
    if (!gpsCheck.verified) {
      res.status(400).json({
        error: `GPS verification failed: you are ${gpsCheck.distanceMeters}m from ${session.classroom_name} (allowed radius: ${maxRadius}m). Switch to Option 3 if indoor GPS drifted.`,
        gps: gpsCheck,
      });
      return;
    }
  } else {
    // Option 3: 4-Digit Attendance Code
    if (!otpCode || !/^\d{4}$/.test(otpCode.trim())) {
      res.status(400).json({ error: 'Option 3 requires entering the 4-digit attendance code displayed by faculty.' });
      return;
    }
    const rateCheck = checkOtpRateLimit(user.studentId, session.id);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Too many incorrect 4-digit code attempts. Try again in ${rateCheck.retryAfterSec}s.`,
      });
      return;
    }
    if (nowMs > expiresMs) {
      res.status(400).json({ error: 'Four-digit attendance code has expired. Enter the refreshed code.' });
      return;
    }
    if (otpCode.trim() !== session.current_otp) {
      recordOtpFailure(user.studentId, session.id);
      res.status(400).json({ error: 'Incorrect four-digit attendance code.' });
      return;
    }
    clearOtpFailures(user.studentId, session.id);
    otpVerified = true;
  }

  const finalStatus = 'present';

  const optionLabel =
    option === 'qr'
      ? 'QR + Face'
      : option === 'gps'
        ? 'GPS'
        : '4-Digit Code';

  // Step 3: Transaction-safe DB insert with duplicate protection
  try{
    const result = await db.transaction(async () => {
      const insertRec = await db
        .prepare(
          `INSERT INTO attendance_records
           (session_id, student_id, status, method, qr_verified, otp_verified,
            gps_verified, gps_distance_meters, student_lat, student_lng,
            face_verified, face_confidence, face_photo_data, manual_override, override_reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL)`
        )
        .run(
          session.id,
          user.studentId,
          finalStatus,
          option,
          qrVerified ? 1 : 0,
          otpVerified ? 1 : 0,
          gpsCheck.verified ? 1 : 0,
          gpsCheck.distanceMeters >= 0 ? gpsCheck.distanceMeters : null,
          typeof latitude === 'number' ? latitude : null,
          typeof longitude === 'number' ? longitude : null,
faceVerified ? 1 : 0,
          faceConfidence
        );

      await db.prepare(
        `INSERT INTO notifications (recipient_profile_id, title, message, type, related_session_id)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        user.id,
        `Attendance Marked (${optionLabel}): ${session.subject_code}`,
        `Marked present for ${session.subject_name} via ${optionLabel}.`,
        'success',
        session.id
      );

      return Number(insertRec.lastInsertRowid);
    })();

    // Broadcast real-time update to faculty & student
    broadcastToProfiles([session.faculty_profile_id, user.id], {
      type: 'attendance:marked',
      payload: {
        recordId: result,
        sessionId: session.id,
        studentId: user.studentId,
        studentName: user.fullName,
        rollNumber: user.rollNumber,
        status: finalStatus,
        method: option,
        qrVerified,
        otpVerified,
        gpsVerified: gpsCheck.verified,
        gpsDistanceMeters: gpsCheck.distanceMeters >= 0 ? gpsCheck.distanceMeters : null,
        faceVerified,
        faceConfidence,
        markedAt: new Date().toISOString(),
      },
    });

    res.status(201).json({
      recordId: result,
      method: option,
      status: finalStatus,
      gps: gpsCheck,
      message: `Attendance marked present for ${session.subject_code} via ${optionLabel}.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE constraint failed')) {
      res.status(409).json({ error: 'Duplicate attendance prevented: already marked for this session.' });
      return;
    }
    res.status(500).json({ error: 'Failed to record attendance in database.' });
  }
});

/**
 * POST /api/student/face/enroll
 * Stores biometric facial descriptor vector with explicit student consent.
 */
studentRouter.post('/face/enroll', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const { descriptor, consentGiven } = req.body as {
    descriptor?: number[];
    consentGiven?: boolean;
  };

  if (!consentGiven) {
    res.status(400).json({ error: 'Explicit biometric consent is required before enrollment.' });
    return;
  }

  if (
    !Array.isArray(descriptor) ||
    descriptor.length !== 128 ||
    !descriptor.every((value) => Number.isFinite(value) && value >= -1 && value <= 1)
  ) {
    res.status(400).json({ error: 'A valid 128-value face recognition descriptor is required.' });
    return;
  }

  await db.prepare(
    `UPDATE students
     SET face_descriptor_json = ?, face_consent_given = 1, face_consent_at = datetime('now')
     WHERE id = ?`
  ).run(JSON.stringify(descriptor), user.studentId!);

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'BIOMETRIC_ENROLLED',
    entityType: 'students',
    entityId: user.studentId,
    reason: 'Student provided explicit consent and enrolled camera facial descriptor',
  });

  res.json({ success: true, user: await getAuthUserByProfileId(user.id) });
});

/**
 * DELETE /api/student/face/enroll
 * Deletes stored biometric reference & revokes consent (privacy & retention control).
 */
studentRouter.delete('/face/enroll', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  await db.prepare(
    `UPDATE students
     SET face_descriptor_json = NULL, face_consent_given = 0, face_consent_at = NULL
     WHERE id = ?`
  ).run(user.studentId!);

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'BIOMETRIC_DELETED',
    entityType: 'students',
    entityId: user.studentId,
    reason: 'Student deleted biometric reference template and revoked consent',
  });

  res.json({ success: true, user: await getAuthUserByProfileId(user.id) });
});

/**
 * GET /api/student/report.csv
 * Exports student's own subject-wise attendance report as CSV.
 */
studentRouter.get('/report.csv', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const rows = await db
    .prepare(
      `SELECT sub.code, sub.name, sub.subject_type,
              (SELECT COUNT(*) FROM attendance_sessions sess
               WHERE sess.subject_id = sub.id
                 AND sess.section_id = se.section_id
                 AND sess.academic_session_id = se.academic_session_id
                 AND sess.status = 'ended') AS conducted,
              (SELECT COUNT(*) FROM attendance_records rec
               JOIN attendance_sessions sess ON sess.id = rec.session_id
               WHERE rec.student_id = se.student_id AND sess.subject_id = sub.id
                 AND sess.section_id = se.section_id
                 AND sess.academic_session_id = se.academic_session_id
                 AND sess.status = 'ended'
                 AND rec.status = 'present') AS attended
       FROM student_enrollments se
       JOIN subjects sub ON sub.id = se.subject_id
       WHERE se.student_id = ?
       ORDER BY sub.code ASC`
    )
    .all(user.studentId!) as Array<{
      code: string;
      name: string;
      subject_type: string;
      conducted: number;
      attended: number;
    }>;

  const header = ['Student Name', 'Roll Number', 'Subject Code', 'Subject Name', 'Type', 'Attended', 'Conducted', 'Missed', 'Percentage'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const missed = Math.max(0, r.conducted - r.attended);
    const pct = computeAttendancePercentage(r.attended, r.conducted);
    lines.push(
      [
        user.fullName,
        user.rollNumber || '',
        r.code,
        r.name,
        r.subject_type,
        r.attended,
        r.conducted,
        missed,
        `${pct}%`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${user.rollNumber || user.id}.csv"`);
  res.send(lines.join('\n'));
});
