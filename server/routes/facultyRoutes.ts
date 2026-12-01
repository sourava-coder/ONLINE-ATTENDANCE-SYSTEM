import crypto from 'node:crypto';
import { Router } from 'express';
import { db, enableAsyncHandlers, getSystemSettings, writeAuditLog } from '../db.ts';
import { QR_SIGNING_SECRET, requireAuth, requireRole, type AuthRequest } from '../auth.ts';
import { generateFourDigitCode, signQrPayload } from '../../src/shared/attendanceMath.ts';
import { broadcastToProfiles, ensureSessionCredentials, rotateSessionCredentials } from '../realtime.ts';
import type { FacultyAssignmentItem, LiveAttendanceRow, LiveSessionInfo } from '../../src/shared/types.ts';

export const facultyRouter = Router();
enableAsyncHandlers(facultyRouter);
facultyRouter.use(requireAuth, requireRole('faculty'));

async function getLiveSessionPayload(sessionId: number, facultyId: number) {
  await ensureSessionCredentials(sessionId);
  const sess = await db
    .prepare(
      `SELECT sess.id, sess.subject_id AS subjectId, sub.code AS subjectCode, sub.name AS subjectName,
              sess.section_id AS sectionId, sec.name AS sectionName,
              sess.classroom_id AS classroomId, c.code AS classroomCode, c.name AS classroomName,
              c.latitude AS classroomLat, c.longitude AS classroomLng, c.radius_meters AS radiusMeters,
              sess.status, sess.current_qr_token AS currentQrToken, sess.current_otp AS currentOtp,
              sess.token_expires_at AS tokenExpiresAt, sess.started_at AS startedAt, sess.ended_at AS endedAt
       FROM attendance_sessions sess
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN sections sec ON sec.id = sess.section_id
       JOIN classrooms c ON c.id = sess.classroom_id
       WHERE sess.id = ? AND sess.faculty_id = ?`
    )
    .get(sessionId, facultyId) as Omit<LiveSessionInfo, 'totalEnrolled' | 'presentCount'> | undefined;

  if (!sess) return null;

  const rosterRows = await db
    .prepare(
      `SELECT
         s.id AS studentId,
         p.id AS profileId,
         p.full_name AS fullName,
         s.roll_number AS rollNumber,
         s.student_code AS studentCode,
         p.avatar_url AS avatarUrl,
         ar.id AS recordId,
         CASE
           WHEN ar.id IS NULL AND sess.status = 'active' THEN 'pending'
           ELSE COALESCE(ar.status, 'absent')
         END AS status,
         ar.method,
         ar.marked_at AS markedAt,
         COALESCE(ar.qr_verified, 0) AS qrVerified,
         COALESCE(ar.otp_verified, 0) AS otpVerified,
         COALESCE(ar.gps_verified, 0) AS gpsVerified,
         ar.gps_distance_meters AS gpsDistanceMeters,
         COALESCE(ar.face_verified, 0) AS faceVerified,
         ar.face_confidence AS faceConfidence,
         ar.face_photo_data AS facePhotoData,
         COALESCE(ar.manual_override, 0) AS manualOverride,
         ar.override_reason AS overrideReason
       FROM student_enrollments se
       JOIN students s ON s.id = se.student_id
       JOIN profiles p ON p.id = s.profile_id
       LEFT JOIN attendance_records ar ON ar.session_id = ? AND ar.student_id = s.id
       JOIN attendance_sessions sess ON sess.id = ?
       WHERE se.subject_id = ?
         AND se.section_id = ?
         AND se.academic_session_id = (
           SELECT academic_session_id FROM attendance_sessions WHERE id = ?
         )
       ORDER BY s.roll_number ASC`
    )
    .all(sess.id, sess.id, sess.subjectId, sess.sectionId, sess.id) as Array<Record<string, unknown>>;

  const roster: LiveAttendanceRow[] = rosterRows.map((r) => ({
    studentId: Number(r.studentId),
    profileId: Number(r.profileId),
    fullName: String(r.fullName),
    rollNumber: String(r.rollNumber),
    studentCode: String(r.studentCode),
    avatarUrl: r.avatarUrl ? String(r.avatarUrl) : null,
    recordId: r.recordId ? Number(r.recordId) : null,
    status: String(r.status) as 'present' | 'manual_review' | 'absent' | 'pending',
    method: r.method ? String(r.method) : null,
    markedAt: r.markedAt ? String(r.markedAt) : null,
    qrVerified: Boolean(r.qrVerified),
    otpVerified: Boolean(r.otpVerified),
    gpsVerified: Boolean(r.gpsVerified),
    gpsDistanceMeters: r.gpsDistanceMeters !== null ? Number(r.gpsDistanceMeters) : null,
    faceVerified: Boolean(r.faceVerified),
    faceConfidence: r.faceConfidence !== null ? Number(r.faceConfidence) : null,
    facePhotoData: r.facePhotoData ? String(r.facePhotoData) : null,
    manualOverride: Boolean(r.manualOverride),
    overrideReason: r.overrideReason ? String(r.overrideReason) : null,
  }));

  const presentCount = roster.filter((r) => r.status === 'present').length;
  return {
    session: {
      ...sess,
      totalEnrolled: roster.length,
      presentCount,
    },
    roster,
  };
}

facultyRouter.get('/dashboard', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (!user.facultyId) {
    res.status(404).json({ error: 'Faculty profile record not found' });
    return;
  }

  const assignments = await db.prepare(
      `SELECT
         fa.id AS assignmentId,
         sub.id AS subjectId,
         sub.code AS subjectCode,
         sub.name AS subjectName,
         sub.subject_type AS subjectType,
         sec.id AS sectionId,
         sec.name AS sectionName,
         d.code AS departmentCode,
         sem.name AS semesterName,
         c.id AS classroomId,
         c.code AS classroomCode,
         c.name AS classroomName,
         c.latitude AS classroomLat,
         c.longitude AS classroomLng,
         c.radius_meters AS radiusMeters,
         fa.day_of_week AS dayOfWeek,
         fa.start_time AS startTime,
         fa.end_time AS endTime,
         (SELECT COUNT(*) FROM student_enrollments se
          WHERE se.subject_id = fa.subject_id
            AND se.section_id = fa.section_id
            AND se.academic_session_id = fa.academic_session_id) AS enrolledCount
       FROM faculty_assignments fa
       JOIN subjects sub ON sub.id = fa.subject_id
       JOIN sections sec ON sec.id = fa.section_id
       JOIN departments d ON d.id = sec.department_id
       JOIN semesters sem ON sem.id = sec.semester_id
       JOIN classrooms c ON c.id = fa.classroom_id
       WHERE fa.faculty_id = ?
       ORDER BY fa.id ASC`
    )
    .all(user.facultyId) as FacultyAssignmentItem[];

  const classrooms = await db.prepare('SELECT id, code, name, building, latitude, longitude, radius_meters AS radiusMeters FROM classrooms ORDER BY code ASC')
    .all();

  const activeSessionRow = await db.prepare(`SELECT id FROM attendance_sessions WHERE faculty_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`)
    .get(user.facultyId) as { id: number } | undefined;

  const liveSession = activeSessionRow
    ? await getLiveSessionPayload(activeSessionRow.id, user.facultyId)
    : null;

  const recentSessions = await db.prepare(
      `SELECT
         sess.id,
         sub.code AS subjectCode,
         sub.name AS subjectName,
         sec.name AS sectionName,
         c.name AS classroomName,
         sess.status,
         sess.started_at AS startedAt,
         sess.ended_at AS endedAt,
         (SELECT COUNT(*) FROM student_enrollments se
          WHERE se.subject_id = sess.subject_id
            AND se.section_id = sess.section_id
            AND se.academic_session_id = sess.academic_session_id) AS totalEnrolled,
         (SELECT COUNT(*) FROM attendance_records ar
          WHERE ar.session_id = sess.id AND ar.status = 'present') AS presentCount
       FROM attendance_sessions sess
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN sections sec ON sec.id = sess.section_id
       JOIN classrooms c ON c.id = sess.classroom_id
       WHERE sess.faculty_id = ?
       ORDER BY sess.id DESC
       LIMIT 20`
    )
    .all(user.facultyId);

  const uniqueStudents = await db.prepare(
      `SELECT COUNT(DISTINCT se.student_id) AS cnt
       FROM student_enrollments se
       JOIN faculty_assignments fa
         ON fa.subject_id = se.subject_id
        AND fa.section_id = se.section_id
        AND fa.academic_session_id = se.academic_session_id
       WHERE fa.faculty_id = ?`
    )
    .get(user.facultyId) as { cnt: number };

  const settings = await getSystemSettings();

  res.json({
    profile: user,
    settings,
    stats: {
      assignedSubjects: assignments.length,
      totalStudents: uniqueStudents.cnt,
      presentInActive: liveSession ? liveSession.session.presentCount : 0,
      pendingInActive: liveSession
        ? Math.max(0, liveSession.session.totalEnrolled - liveSession.session.presentCount)
        : 0,
      activeSessionsCount: liveSession ? 1 : 0,
    },
    assignments,
    classrooms,
    liveSession,
    recentSessions,
  });
});

facultyRouter.post('/sessions/start', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const { subjectId, sectionId, classroomId } = req.body as {
    subjectId?: number;
    sectionId?: number;
    classroomId?: number;
  };

  if (!subjectId || !sectionId || !classroomId) {
    res.status(400).json({ error: 'Subject, section, and classroom are required to start attendance.' });
    return;
  }

  // Enforce faculty can ONLY manage their assigned classes
  const assignment = await db
    .prepare(
      `SELECT fa.id, fa.academic_session_id, sub.code AS subjectCode, sub.name AS subjectName,
              sec.name AS sectionName, c.name AS classroomName
       FROM faculty_assignments fa
       JOIN subjects sub ON sub.id = fa.subject_id
       JOIN sections sec ON sec.id = fa.section_id
       JOIN classrooms c ON c.id = ?
       WHERE fa.faculty_id = ? AND fa.subject_id = ? AND fa.section_id = ?`
    )
    .get(classroomId, user.facultyId!, subjectId, sectionId) as
    | {
        id: number;
        academic_session_id: number;
        subjectCode: string;
        subjectName: string;
        sectionName: string;
        classroomName: string;
      }
    | undefined;

  if (!assignment) {
    res.status(403).json({ error: 'You are not assigned to this subject and section.' });
    return;
  }

  // Close any previous active session by this faculty
  await db.prepare(
    `UPDATE attendance_sessions SET status = 'ended', ended_at = datetime('now')
     WHERE faculty_id = ? AND status = 'active'`
  ).run(user.facultyId!);

  const settings = await getSystemSettings();
  const ttlSec = Math.max(10, Math.min(180, settings.qr_expiry_seconds || 30));
  const expiresAtMs = Date.now() + ttlSec * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const nonce = crypto.randomBytes(12).toString('hex');
  const otp = generateFourDigitCode();

  const insertResult = await db
    .prepare(
      `INSERT INTO attendance_sessions
       (faculty_id, subject_id, section_id, classroom_id, academic_session_id, status,
        current_qr_nonce, current_qr_token, current_otp, token_expires_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, 'PENDING', ?, ?)`
    )
    .run(
      user.facultyId!,
      subjectId,
      sectionId,
      classroomId,
      assignment.academic_session_id,
      nonce,
      otp,
      expiresAtIso
    );

  const sessionId = Number(insertResult.lastInsertRowid);
  const qrToken = signQrPayload(sessionId, nonce, expiresAtMs, QR_SIGNING_SECRET);
  await db.prepare('UPDATE attendance_sessions SET current_qr_token = ? WHERE id = ?').run(qrToken, sessionId);

  // Persist a notification for each student enrolled in this subject and section.
  const enrolledStudents = await db
    .prepare(
      `SELECT p.id AS profileId
       FROM student_enrollments se
       JOIN students s ON s.id = se.student_id
       JOIN profiles p ON p.id = s.profile_id
       WHERE se.subject_id = ?
         AND se.section_id = ?
         AND se.academic_session_id = ?`
    )
    .all(subjectId, sectionId, assignment.academic_session_id) as Array<{ profileId: number }>;

  const insertNotif = db.prepare(
    `INSERT INTO notifications (recipient_profile_id, title, message, type, related_session_id)
     VALUES (?, ?, ?, 'session_live', ?)`
  );
  const notifyTx = db.transaction(async () => {
    for (const st of enrolledStudents) {
      await insertNotif.run(
        st.profileId,
        `Live Attendance Started: ${assignment.subjectCode} - ${assignment.sectionName}`,
        `${user.fullName} started attendance for ${assignment.subjectName}, Section ${assignment.sectionName}, in ${assignment.classroomName}. Tap to scan QR or enter the 4-digit code.`,
        sessionId
      );
    }
  });
  await notifyTx();

  broadcastToProfiles(
    enrolledStudents.map((e) => e.profileId),
    {
      type: 'session:started',
      payload: {
        sessionId,
        subjectCode: assignment.subjectCode,
        subjectName: assignment.subjectName,
        sectionName: assignment.sectionName,
        classroomName: assignment.classroomName,
        facultyName: user.fullName,
      },
    }
  );

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'ATTENDANCE_SESSION_STARTED',
    entityType: 'attendance_sessions',
    entityId: sessionId,
    newValue: { subjectId, sectionId, classroomId },
  });

  const live = await getLiveSessionPayload(sessionId, user.facultyId!);
  res.status(201).json(live);
});

facultyRouter.post('/sessions/:id/rotate', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const sessionId = Number(req.params.id);
  const owns = await db
    .prepare(`SELECT id FROM attendance_sessions WHERE id = ? AND faculty_id = ? AND status = 'active'`)
    .get(sessionId, user.facultyId!);

  if (!owns) {
    res.status(404).json({ error: 'Active session not found' });
   return;
  }

  await rotateSessionCredentials(sessionId);
  const live = await getLiveSessionPayload(sessionId, user.facultyId!);
  res.json(live);
});

facultyRouter.post('/sessions/:id/stop', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const sessionId = Number(req.params.id);
  const sess = await db
    .prepare(
      `SELECT id, subject_id, section_id, academic_session_id FROM attendance_sessions
       WHERE id = ? AND faculty_id = ? AND status = 'active'`
    )
    .get(sessionId, user.facultyId!) as
      | { id: number; subject_id: number; section_id: number; academic_session_id: number }
      | undefined;

  if (!sess) {
    res.status(404).json({ error: 'Active session not found' });
    return;
  }

  await db.prepare(
    `UPDATE attendance_sessions SET status = 'ended', ended_at = datetime('now') WHERE id = ?`
  ).run(sessionId);

  const enrolledProfiles = await db
    .prepare(
      `SELECT p.id AS profileId FROM student_enrollments se
       JOIN students s ON s.id = se.student_id
       JOIN profiles p ON p.id = s.profile_id
       WHERE se.subject_id = ?
         AND se.section_id = ?
         AND se.academic_session_id = ?`
    )
    .all(sess.subject_id, sess.section_id, sess.academic_session_id) as Array<{ profileId: number }>;

  broadcastToProfiles(
    [user.id, ...enrolledProfiles.map((e) => e.profileId)],
    {
      type: 'session:ended',
      payload: { sessionId },
    }
  );

  await writeAuditLog({
    actorProfileId: user.id,
    action: 'ATTENDANCE_SESSION_ENDED',
    entityType: 'attendance_sessions',
    entityId: sessionId,
  });

  res.json({ success: true });
});

facultyRouter.get('/sessions/:id/live', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const sessionId = Number(req.params.id);
  const live = await getLiveSessionPayload(sessionId, user.facultyId!);
  if (!live) {
    res.status(404).json({ error: 'Attendance session not found' });
    return;
  }
  res.json(live);
});

