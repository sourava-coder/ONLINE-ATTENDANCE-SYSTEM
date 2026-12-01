import { Router } from 'express';
import { db, enableAsyncHandlers, getSystemSettings, isPostgres, writeAuditLog } from '../db.ts';
import {
  formatStudentPasswordFromDob,
  hashPassword,
  isValidIsoDate,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../auth.ts';
import { computeAttendancePercentage, escapeCsvCell } from '../../src/shared/attendanceMath.ts';
import { broadcastToProfiles } from '../realtime.ts';

export const adminRouter = Router();
enableAsyncHandlers(adminRouter);
adminRouter.use(requireAuth, requireRole('admin'));

const WIPE_TABLES = [
  'audit_logs',
  'system_settings',
  'notifications',
  'attendance_records',
  'face_verification_records',
  'student_enrollments',
  'faculty_assignments',
  'attendance_sessions',
  'students',
  'faculty',
  'sections',
  'subjects',
  'semesters',
  'classrooms',
  'departments',
  'academic_sessions',
] as const;

function positiveId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function deleteAdminRecord(
  req: AuthRequest,
  res: import('express').Response,
  table: string,
  entityType: string,
  action: string,
) {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: `Invalid ${entityType} ID.` });
    return;
  }
  const existing = await db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
  if (!existing) {
    res.status(404).json({ error: `${entityType} not found.` });
   return;
  }

  try {
    await db.transaction(async () => {
      if (table === 'departments') {
        const facultyRows = await db.prepare('SELECT id, profile_id FROM faculty WHERE department_id = ?').all(id) as Array<{ id: number; profile_id: number }>;
        const studentRows = await db.prepare('SELECT id, profile_id FROM students WHERE department_id = ?').all(id) as Array<{ id: number; profile_id: number }>;
        for (const facultyRow of facultyRows) {
          await db.prepare(
            `DELETE FROM attendance_records WHERE session_id IN (SELECT id FROM attendance_sessions WHERE faculty_id = ?)`
          ).run(facultyRow.id);
          await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(facultyRow.profile_id);
          await db.prepare('DELETE FROM attendance_sessions WHERE faculty_id = ?').run(facultyRow.id);
          await db.prepare('DELETE FROM faculty_assignments WHERE faculty_id = ?').run(facultyRow.id);
          await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(facultyRow.profile_id);
          await db.prepare('DELETE FROM faculty WHERE id = ?').run(facultyRow.id);
          await db.prepare('DELETE FROM profiles WHERE id = ?').run(facultyRow.profile_id);
        }
        for (const studentRow of studentRows) {
          await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(studentRow.profile_id);
          await db.prepare('DELETE FROM attendance_records WHERE student_id = ?').run(studentRow.id);
          await db.prepare('DELETE FROM face_verification_records WHERE student_id = ?').run(studentRow.id);
          await db.prepare('DELETE FROM student_enrollments WHERE student_id = ?').run(studentRow.id);
          await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(studentRow.profile_id);
          await db.prepare('DELETE FROM students WHERE id = ?').run(studentRow.id);
          await db.prepare('DELETE FROM profiles WHERE id = ?').run(studentRow.profile_id);
        }
        await db.prepare(
          `DELETE FROM notifications WHERE related_session_id IN
           (SELECT id FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE department_id = ?)
             OR section_id IN (SELECT id FROM sections WHERE department_id = ?))`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM attendance_records WHERE session_id IN
           (SELECT id FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE department_id = ?)
             OR section_id IN (SELECT id FROM sections WHERE department_id = ?))`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE department_id = ?)
           OR section_id IN (SELECT id FROM sections WHERE department_id = ?)`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM faculty_assignments WHERE subject_id IN (SELECT id FROM subjects WHERE department_id = ?)
           OR section_id IN (SELECT id FROM sections WHERE department_id = ?)`
        ).run(id, id);
        await db.prepare('DELETE FROM student_enrollments WHERE subject_id IN (SELECT id FROM subjects WHERE department_id = ?)').run(id);
        await db.prepare('DELETE FROM subjects WHERE department_id = ?').run(id);
        await db.prepare('DELETE FROM sections WHERE department_id = ?').run(id);
      } else if (table === 'subjects') {
        await db.prepare(
          `DELETE FROM notifications
           WHERE related_session_id IN (SELECT id FROM attendance_sessions WHERE subject_id = ?)`
        ).run(id);
        await db.prepare(
          `DELETE FROM attendance_records
           WHERE session_id IN (SELECT id FROM attendance_sessions WHERE subject_id = ?)`
        ).run(id);
        await db.prepare('DELETE FROM attendance_sessions WHERE subject_id = ?').run(id);
        await db.prepare('DELETE FROM faculty_assignments WHERE subject_id = ?').run(id);
        await db.prepare('DELETE FROM student_enrollments WHERE subject_id = ?').run(id);
      } else if (table === 'sections') {
        await db.prepare(
          `DELETE FROM notifications
           WHERE related_session_id IN (SELECT id FROM attendance_sessions WHERE section_id = ?)`
        ).run(id);
        await db.prepare(
          `DELETE FROM attendance_records
           WHERE session_id IN (SELECT id FROM attendance_sessions WHERE section_id = ?)`
        ).run(id);
        await db.prepare('DELETE FROM attendance_sessions WHERE section_id = ?').run(id);
        await db.prepare('DELETE FROM faculty_assignments WHERE section_id = ?').run(id);
        await db.prepare('DELETE FROM student_enrollments WHERE section_id = ?').run(id);
        const sectionStudents = await db
          .prepare('SELECT s.id, s.profile_id FROM students s WHERE s.section_id = ?')
          .all(id) as Array<{ id: number; profile_id: number }>;
        for (const student of sectionStudents) {
          await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(student.profile_id);
          await db.prepare('DELETE FROM attendance_records WHERE student_id = ?').run(student.id);
          await db.prepare('DELETE FROM face_verification_records WHERE student_id = ?').run(student.id);
          await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(student.profile_id);
          await db.prepare('DELETE FROM students WHERE id = ?').run(student.id);
          await db.prepare('DELETE FROM profiles WHERE id = ?').run(student.profile_id);
        }
      } else if (table === 'semesters') {
        await db.prepare(
          `DELETE FROM notifications WHERE related_session_id IN
           (SELECT id FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE semester_id = ?)
             OR section_id IN (SELECT id FROM sections WHERE semester_id = ?))`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM attendance_records WHERE session_id IN
           (SELECT id FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE semester_id = ?)
             OR section_id IN (SELECT id FROM sections WHERE semester_id = ?))`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE semester_id = ?)
           OR section_id IN (SELECT id FROM sections WHERE semester_id = ?)`
        ).run(id, id);
        await db.prepare(
          `DELETE FROM faculty_assignments WHERE subject_id IN (SELECT id FROM subjects WHERE semester_id = ?)
           OR section_id IN (SELECT id FROM sections WHERE semester_id = ?)`
        ).run(id, id);
        await db.prepare('DELETE FROM student_enrollments WHERE subject_id IN (SELECT id FROM subjects WHERE semester_id = ?)').run(id);
        await db.prepare('DELETE FROM student_enrollments WHERE section_id IN (SELECT id FROM sections WHERE semester_id = ?)').run(id);
        const semesterStudents = await db.prepare('SELECT id, profile_id FROM students WHERE semester_id = ?').all(id) as Array<{ id: number; profile_id: number }>;
        for (const student of semesterStudents) {
          await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(student.profile_id);
          await db.prepare('DELETE FROM attendance_records WHERE student_id = ?').run(student.id);
          await db.prepare('DELETE FROM face_verification_records WHERE student_id = ?').run(student.id);
          await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(student.profile_id);
          await db.prepare('DELETE FROM students WHERE id = ?').run(student.id);
          await db.prepare('DELETE FROM profiles WHERE id = ?').run(student.profile_id);
        }
        await db.prepare('DELETE FROM subjects WHERE semester_id = ?').run(id);
        await db.prepare('DELETE FROM sections WHERE semester_id = ?').run(id);
      } else if (table === 'academic_sessions') {
        await db.prepare(
          `DELETE FROM notifications
           WHERE related_session_id IN (SELECT id FROM attendance_sessions WHERE academic_session_id = ?)`
        ).run(id);
        await db.prepare(
          `DELETE FROM attendance_records
           WHERE session_id IN (SELECT id FROM attendance_sessions WHERE academic_session_id = ?)`
        ).run(id);
        await db.prepare('DELETE FROM attendance_sessions WHERE academic_session_id = ?').run(id);
        await db.prepare('DELETE FROM faculty_assignments WHERE academic_session_id = ?').run(id);
        await db.prepare('DELETE FROM student_enrollments WHERE academic_session_id = ?').run(id);
      } else if (table === 'classrooms') {
        await db.prepare(
          `DELETE FROM notifications
           WHERE related_session_id IN (SELECT id FROM attendance_sessions WHERE classroom_id = ?)`
        ).run(id);
        await db.prepare(
          `DELETE FROM attendance_records
           WHERE session_id IN (SELECT id FROM attendance_sessions WHERE classroom_id = ?)`
        ).run(id);
        await db.prepare('DELETE FROM attendance_sessions WHERE classroom_id = ?').run(id);
        await db.prepare('DELETE FROM faculty_assignments WHERE classroom_id = ?').run(id);
      }
      await db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action,
        entityType,
        entityId: id,
      });
    })();
    res.json({ success: true });
  } catch (err: unknown) {
    console.error(`Failed to delete ${entityType}:`, err);
    res.status(500).json({
      error: `Could not delete ${entityType.toLowerCase()}.`,
    });
  }
}

adminRouter.get('/overview', async (_req, res) => {
  const totalStudents = (await db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as { cnt: number }).cnt;
  const totalFaculty = (await db.prepare('SELECT COUNT(*) AS cnt FROM faculty').get() as { cnt: number }).cnt;
  const totalDepartments = (await db.prepare('SELECT COUNT(*) AS cnt FROM departments').get() as { cnt: number }).cnt;
  const totalSubjects = (await db.prepare('SELECT COUNT(*) AS cnt FROM subjects').get() as { cnt: number }).cnt;
  const totalSections = (await db.prepare('SELECT COUNT(*) AS cnt FROM sections').get() as { cnt: number }).cnt;
  const totalClassrooms = (await db.prepare('SELECT COUNT(*) AS cnt FROM classrooms').get() as { cnt: number }).cnt;

  const todayDate = new Date().toISOString().slice(0, 10);
  const todaysClasses = (
    await db
      .prepare(`SELECT COUNT(*) AS cnt FROM attendance_sessions WHERE date(started_at) = ?`)
      .get(todayDate) as { cnt: number }
  ).cnt;

  const activeSessions = (
    await db.prepare(`SELECT COUNT(*) AS cnt FROM attendance_sessions WHERE status = 'active'`).get() as { cnt: number }
  ).cnt;

  // Overall conducted student-session slots vs present records
  const totalPossible = (
    await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM attendance_sessions sess
         JOIN student_enrollments se
           ON se.subject_id = sess.subject_id
          AND se.section_id = sess.section_id
          AND se.academic_session_id = sess.academic_session_id
         WHERE sess.status = 'ended'`
      )
    .get() as { cnt: number }
  ).cnt;

  const totalPresent = (
    await db.prepare(
      `SELECT COUNT(*) AS cnt
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       WHERE ar.status = 'present' AND sess.status = 'ended'`
    ).get() as { cnt: number }
  ).cnt;

  const presentRecords = (
    await db.prepare(`SELECT COUNT(*) AS cnt FROM attendance_records WHERE status = 'present'`).get() as { cnt: number }
  ).cnt;

  const totalReview = (
    await db.prepare(
      `SELECT COUNT(*) AS cnt
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       WHERE ar.status = 'manual_review' AND sess.status = 'ended'`
    ).get() as { cnt: number }
  ).cnt;

  const totalAbsent = Math.max(0, totalPossible - totalPresent - totalReview);
  const overallAttendancePercentage = computeAttendancePercentage(totalPresent, totalPossible);

  const deptBreakdown = await db
    .prepare(
      `SELECT d.id, d.code, d.name,
              (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id) AS studentCount,
              (SELECT COUNT(*) FROM faculty f WHERE f.department_id = d.id) AS facultyCount,
              (SELECT COUNT(*) FROM subjects sub WHERE sub.department_id = d.id) AS subjectCount
       FROM departments d ORDER BY d.code ASC`
    )
    .all();

  const recentAudits = await db
    .prepare(
      `SELECT al.id, al.action, al.entity_type AS entityType, al.entity_id AS entityId,
              al.reason, al.created_at AS createdAt, p.full_name AS actorName, p.role AS actorRole
       FROM audit_logs al
       JOIN profiles p ON p.id = al.actor_profile_id
       ORDER BY al.id DESC LIMIT 10`
    )
    .all();

  res.json({
    stats: {
      totalStudents,
      totalFaculty,
      totalDepartments,
      totalSubjects,
      totalSections,
      totalClassrooms,
      todaysClasses,
      activeSessions,
      presentRecords,
      absentRecords: totalAbsent,
      overallAttendancePercentage,
    },
    settings: await getSystemSettings(),
    deptBreakdown,
    recentAudits,
  });
});

// ==================== STUDENTS MANAGEMENT ====================
adminRouter.get('/students', async (_req, res) => {
  const students = await db
    .prepare(
      `SELECT
         s.id, s.profile_id AS profileId, p.email, p.full_name AS fullName, p.dob, p.phone,
         p.is_active AS isActive, s.student_code AS studentCode, s.roll_number AS rollNumber,
         s.reg_number AS regNumber, s.department_id AS departmentId, d.code AS departmentCode, d.name AS departmentName,
         s.semester_id AS semesterId, sem.name AS semesterName,
         s.section_id AS sectionId, sec.name AS sectionName, sec.year_label AS yearLabel,
         (s.face_descriptor_json IS NOT NULL) AS faceEnrolled,
         (SELECT COUNT(*) FROM student_enrollments se WHERE se.student_id = s.id) AS enrolledSubjects
       FROM students s
       JOIN profiles p ON p.id = s.profile_id
       JOIN departments d ON d.id = s.department_id
       JOIN semesters sem ON sem.id = s.semester_id
       JOIN sections sec ON sec.id = s.section_id
       ORDER BY s.id DESC`
    )
    .all();
  res.json({ students });
});

adminRouter.post('/students', async (req: AuthRequest, res) => {
  const {
    fullName,
    email,
    studentCode,
    rollNumber,
    regNumber,
    dob,
    phone,
    departmentId,
    semesterId,
    sectionId,
  } = req.body as Record<string, string | number | undefined>;

  if (!fullName || !email || !studentCode || !rollNumber || !departmentId || !semesterId || !sectionId || !dob) {
    res.status(400).json({ error: 'Name, email, student ID, roll number, date of birth, department, semester, and section are required.' });
    return;
  }
  if (!isValidIsoDate(dob)) {
    res.status(400).json({ error: 'Enter a valid date of birth.' });
    return;
  }
  const matchingSection = await db
    .prepare('SELECT id FROM sections WHERE id = ? AND department_id = ? AND semester_id = ?')
    .get(Number(sectionId), Number(departmentId), Number(semesterId));
  if (!matchingSection) {
    res.status(400).json({ error: 'The selected section must belong to the chosen department and semester.' });
    return;
  }

  try {
    const createdId = await db.transaction(async () => {
      const pRes = await db
        .prepare(
          `INSERT INTO profiles (email, full_name, role, password_hash, dob, phone, is_active)
           VALUES (?, ?, 'student', ?, ?, ?, 1)`
        )
        .run(
          String(email).trim().toLowerCase(),
          String(fullName).trim(),
          hashPassword(formatStudentPasswordFromDob(dob)),
          dob,
          phone ? String(phone).trim() : null
);
      const profileId = Number(pRes.lastInsertRowid);

      const sRes = await db
        .prepare(
          `INSERT INTO students (profile_id, student_code, roll_number, reg_number, department_id, semester_id, section_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          profileId,
          String(studentCode).trim(),
          String(rollNumber).trim(),
          regNumber ? String(regNumber).trim() : null,
          Number(departmentId),
          Number(semesterId),
          Number(sectionId)
        );
      const studentId = Number(sRes.lastInsertRowid);

      // Automatically enroll student in all subjects belonging to their department & semester
      const activeAcad = await db
        .prepare('SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1')
        .get() as { id: number } | undefined;
      const acadId = activeAcad?.id ?? 1;

      const subjects = await db
        .prepare('SELECT id FROM subjects WHERE department_id = ? AND semester_id = ? AND section_id = ?')
        .all(Number(departmentId), Number(semesterId), Number(sectionId)) as Array<{ id: number }>;

      const enrollStmt = db.prepare(
        `INSERT OR IGNORE INTO student_enrollments (student_id, subject_id, section_id, academic_session_id)
         VALUES (?, ?, ?, ?)`
      );
      for (const sub of subjects) {
await enrollStmt.run(studentId, sub.id, Number(sectionId), acadId);
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'STUDENT_CREATED',
        entityType: 'students',
        entityId: studentId,
        newValue: { email, fullName, studentCode, rollNumber, departmentId, semesterId, sectionId },
      });

      return studentId;
    })();

    res.status(201).json({ id: createdId });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Email, Student ID, or Roll Number already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create student account.' });
  }
});

adminRouter.patch('/students/:id', async (req: AuthRequest, res) => {
  const studentId = positiveId(req.params.id);
  if (!studentId) {
   res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const student = await db
    .prepare(
      `SELECT s.*, p.email, p.full_name AS full_name, p.dob, p.phone, p.is_active
       FROM students s JOIN profiles p ON p.id = s.profile_id WHERE s.id = ?`
    )
    .get(studentId) as
    | {
        id: number;
        profile_id: number;
        email: string;
        full_name: string;
        dob: string | null;
        phone: string | null;
        is_active: number;
        student_code: string;
        roll_number: string;
        reg_number: string | null;
        department_id: number;
        semester_id: number;
        section_id: number;
      }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const fullName = body.fullName === undefined ? student.full_name : String(body.fullName).trim();
  const email = body.email === undefined ? student.email : String(body.email).trim().toLowerCase();
  const studentCode = body.studentCode === undefined ? student.student_code : String(body.studentCode).trim();
  const rollNumber = body.rollNumber === undefined ? student.roll_number : String(body.rollNumber).trim();
  const regNumber =
    body.regNumber === undefined
      ? student.reg_number
      : body.regNumber === null || String(body.regNumber).trim() === ''
        ? null
        : String(body.regNumber).trim();
  const departmentId = body.departmentId === undefined ? student.department_id : positiveId(body.departmentId);
  const semesterId = body.semesterId === undefined ? student.semester_id : positiveId(body.semesterId);
  const sectionId = body.sectionId === undefined ? student.section_id : positiveId(body.sectionId);
  const dob =
    body.dob === undefined
      ? student.dob
      : body.dob === null || String(body.dob).trim() === ''
        ? null
        : String(body.dob).trim();
  const phone =
    body.phone === undefined
      ? student.phone
      : body.phone === null || String(body.phone).trim() === ''
        ? null
        : String(body.phone).trim();
  const isActive = typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : student.is_active;

  if (!fullName || !email || !studentCode || !rollNumber || !departmentId || !semesterId || !sectionId) {
    res.status(400).json({ error: 'Name, email, student ID, roll number, department, semester, and section are required.' });
    return;
  }
  if (body.dob !== undefined && (!dob || !isValidIsoDate(dob))) {
    res.status(400).json({ error: 'A valid date of birth is required and cannot be cleared.' });
    return;
  }
  const matchingSection = await db
    .prepare('SELECT id FROM sections WHERE id = ? AND department_id = ? AND semester_id = ?')
    .get(sectionId, departmentId, semesterId);
  if (!matchingSection) {
    res.status(400).json({ error: 'The selected section must belong to the chosen department and semester.' });
    return;
  }

  try {
    const updatedPasswordHash =
      body.dob !== undefined && dob !== student.dob && dob
        ? hashPassword(formatStudentPasswordFromDob(dob))
        : null;
    await db.transaction(async () => {
      await db.prepare(
        `UPDATE profiles
         SET email = ?, full_name = ?, dob = ?, phone = ?, is_active = ?,
             password_hash = COALESCE(?, password_hash), updated_at = datetime('now')
         WHERE id = ?`
  ).run(email, fullName, dob, phone, isActive, updatedPasswordHash, student.profile_id);
      await db.prepare(
        `UPDATE students
         SET student_code = ?, roll_number = ?, reg_number = ?, department_id = ?, semester_id = ?, section_id = ?
         WHERE id = ?`
      ).run(studentCode, rollNumber, regNumber, departmentId, semesterId, sectionId, studentId);

      const activeAcad = await db
        .prepare('SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1')
        .get() as { id: number } | undefined;
      const academicSessionId = activeAcad?.id ?? 1;

      await db.prepare(
        'DELETE FROM student_enrollments WHERE student_id = ? AND academic_session_id = ?'
      ).run(studentId, academicSessionId);

      const subjects = await db
        .prepare(
          `SELECT id FROM subjects
           WHERE department_id = ? AND semester_id = ? AND section_id = ?`
        )
        .all(departmentId, semesterId, sectionId) as Array<{ id: number }>;
      const enroll = db.prepare(
        `INSERT OR IGNORE INTO student_enrollments
         (student_id, subject_id, section_id, academic_session_id)
         VALUES (?, ?, ?, ?)`
      );
      for (const sub of subjects) {
        await enroll.run(studentId, sub.id, sectionId, academicSessionId);
      }

      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'STUDENT_UPDATED',
        entityType: 'students',
        entityId: studentId,
        newValue: req.body,
      });
    })();
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Email, student ID, or roll number already exists.' });
      return;
    }
    console.error('Failed to update student:', err);
    res.status(500).json({ error: 'Failed to update student.' });
  }
});

adminRouter.delete('/students/:id', async (req: AuthRequest, res) => {
  const studentId = positiveId(req.params.id);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const student = await db
    .prepare('SELECT profile_id FROM students WHERE id = ?')
    .get(studentId) as { profile_id: number } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  try {
    await db.transaction(async () => {
      await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(student.profile_id);
      await db.prepare('DELETE FROM attendance_records WHERE student_id = ?').run(studentId);
      await db.prepare('DELETE FROM attendance_records WHERE verified_by_profile_id = ?').run(student.profile_id);
      await db.prepare('DELETE FROM face_verification_records WHERE student_id = ?').run(studentId);
      await db.prepare('DELETE FROM student_enrollments WHERE student_id = ?').run(studentId);
      await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(student.profile_id);
      await db.prepare('DELETE FROM students WHERE id = ?').run(studentId);
      await db.prepare('DELETE FROM profiles WHERE id = ?').run(student.profile_id);
    })();
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'STUDENT_DELETED',
      entityType: 'students',
      entityId: studentId,
    });
    res.json({ success: true, message: 'Student account and its attendance/biometric records were deleted.' });
  } catch (err: unknown) {
    console.error('Failed to delete student:', err);
    res.status(500).json({ error: 'Failed to delete student.' });
  }
});

// ==================== FACULTY MANAGEMENT ====================
adminRouter.get('/faculty', async (_req, res) => {
  const faculty = await db
    .prepare(
      `SELECT
         f.id, f.profile_id AS profileId, p.email, p.full_name AS fullName, p.phone,
         p.is_active AS isActive, f.faculty_code AS facultyCode, f.designation,
         f.department_id AS departmentId, d.code AS departmentCode, d.name AS departmentName,
         (SELECT COUNT(*) FROM faculty_assignments fa WHERE fa.faculty_id = f.id) AS assignedClasses
       FROM faculty f
       JOIN profiles p ON p.id = f.profile_id
     JOIN departments d ON d.id = f.department_id
       ORDER BY f.id DESC`
    )
    .all();

  const assignments = await db
    .prepare(
      `SELECT fa.id, fa.faculty_id AS facultyId, p.full_name AS facultyName,
              sub.id AS subjectId, sub.code AS subjectCode, sub.name AS subjectName,
              sec.id AS sectionId, sec.name AS sectionName,
              c.id AS classroomId, c.code AS classroomCode,
              fa.day_of_week AS dayOfWeek, fa.start_time AS startTime, fa.end_time AS endTime,
              fa.academic_session_id AS academicSessionId
       FROM faculty_assignments fa
       JOIN faculty f ON f.id = fa.faculty_id
       JOIN profiles p ON p.id = f.profile_id
       JOIN subjects sub ON sub.id = fa.subject_id
       JOIN sections sec ON sec.id = fa.section_id
       JOIN classrooms c ON c.id = fa.classroom_id
       ORDER BY fa.id DESC`
    )
    .all();

  res.json({ faculty, assignments });
});

adminRouter.post('/faculty', async (req: AuthRequest, res) => {
  const { fullName, email, password, facultyCode, departmentId, designation, phone } = req.body as Record<string, string | number | undefined>;
  if (!fullName || !email || !password || !facultyCode || !departmentId) {
    res.status(400).json({ error: 'Full name, email, initial password, facultyID, and department are required.' });
    return;
  }

  try {
    const id = await db.transaction(async () => {
      const pRes = await db
        .prepare(
          `INSERT INTO profiles (email, full_name, role, password_hash, phone, is_active)
           VALUES (?, ?, 'faculty', ?, ?, 1)`
        )
        .run(
          String(email).trim().toLowerCase(),
          String(fullName).trim(),
          hashPassword(String(password)),
   phone ? String(phone).trim() : null
        );
      const profileId = Number(pRes.lastInsertRowid);
      const fRes = await db
        .prepare(
          `INSERT INTO faculty (profile_id, faculty_code, department_id, designation)
           VALUES (?, ?, ?, ?)`
        )
        .run(profileId, String(facultyCode).trim(), Number(departmentId), String(designation || 'Assistant Professor').trim());
      const facultyId = Number(fRes.lastInsertRowid);

      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'FACULTY_CREATED',
        entityType: 'faculty',
        entityId: facultyId,
        newValue: { email, fullName, facultyCode, departmentId },
      });
      return facultyId;
    })();
    res.status(201).json({ id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Faculty email or ID already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create faculty account.' });
  }
});

adminRouter.patch('/faculty/:id', async (req: AuthRequest, res) => {
  const facultyId = positiveId(req.params.id);
  if (!facultyId) {
    res.status(400).json({ error: 'Invalid faculty ID.' });
    return;
  }
  const fac = await db
    .prepare(
      `SELECT f.*, p.email, p.full_name AS full_name, p.phone, p.is_active
       FROM faculty f JOIN profiles p ON p.id = f.profile_id WHERE f.id = ?`
    )
    .get(facultyId) as
    | {
        profile_id: number;
        email: string;
        full_name: string;
        phone: string | null;
        is_active: number;
        faculty_code: string;
        designation: string;
        department_id: number;
      }
    | undefined;
  if (!fac) {
    res.status(404).json({ error: 'Faculty not found.' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const fullName = body.fullName === undefined ? fac.full_name : String(body.fullName).trim();
  const email = body.email === undefined ? fac.email : String(body.email).trim().toLowerCase();
  const facultyCode = body.facultyCode === undefined ? fac.faculty_code : String(body.facultyCode).trim();
  const departmentId = body.departmentId === undefined ? fac.department_id : positiveId(body.departmentId);
  const designation = body.designation === undefined ? fac.designation : String(body.designation).trim();
  const phone =
    body.phone === undefined
      ? fac.phone
      : body.phone === null || String(body.phone).trim() === ''
        ? null
        : String(body.phone).trim();
  const isActive = typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : fac.is_active;

  if (!fullName || !email || !facultyCode || !designation || !departmentId){
    res.status(400).json({ error: 'Name, email, faculty ID, designation, and department are required.' });
    return;
  }
  if (!await db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentId)) {
    res.status(400).json({ error: 'Select an existing department.' });
    return;
  }
  try {
    await db.transaction(async () => {
      await db.prepare(
        `UPDATE profiles
         SET email = ?, full_name = ?, phone = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(email, fullName, phone, isActive, fac.profile_id);
      await db.prepare(
        `UPDATE faculty SET faculty_code = ?, designation = ?, department_id = ? WHERE id = ?`
      ).run(facultyCode, designation, departmentId, facultyId);
      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'FACULTY_UPDATED',
        entityType: 'faculty',
        entityId: facultyId,
        newValue: req.body,
      });
    })();
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Faculty email or ID already exists.' });
      return;
    }
    console.error('Failed to update faculty:', err);
    res.status(500).json({ error: 'Failed to update faculty.' });
  }
});

adminRouter.delete('/faculty/:id', async (req: AuthRequest, res) => {
  const facultyId = Number(req.params.id);
  if (!Number.isInteger(facultyId) || facultyId < 1) {
    res.status(400).json({ error: 'Invalid faculty ID.' });
    return;
  }

  const faculty = await db
    .prepare('SELECT profile_id FROM faculty WHERE id = ?')
    .get(facultyId) as { profile_id: number } | undefined;
  if (!faculty) {
    res.status(404).json({ error: 'Faculty not found.' });
    return;
  }

  const activeSessions = await db
    .prepare(
      `SELECT id, subject_id AS subjectId, section_id AS sectionId
       FROM attendance_sessions WHERE faculty_id = ? AND status = 'active'`
    )
    .all(facultyId) as Array<{ id: number; subjectId: number; sectionId: number }>;

  const studentProfiles = await db
    .prepare(
      `SELECT DISTINCT p.id
       FROM attendance_sessions sess
       JOIN student_enrollments se
         ON se.subject_id = sess.subject_id
        AND se.section_id = sess.section_id
        AND se.academic_session_id = sess.academic_session_id
       JOIN students s ON s.id = se.student_id
       JOIN profiles p ON p.id = s.profile_id
 WHERE sess.faculty_id = ? AND sess.status = 'active'`
    )
    .all(facultyId) as Array<{ id: number }>;

  let removedAssignments = 0;
  await db.transaction(async () => {
    await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(faculty.profile_id);
    await db.prepare('DELETE FROM face_verification_records WHERE reviewed_by_profile_id = ?').run(faculty.profile_id);
    await db.prepare('DELETE FROM attendance_records WHERE verified_by_profile_id = ?').run(faculty.profile_id);
    await db.prepare('DELETE FROM face_verification_records WHERE reviewed_by_profile_id = ?').run(faculty.profile_id);
    await db.prepare('DELETE FROM attendance_records WHERE verified_by_profile_id = ?').run(faculty.profile_id);
    await db.prepare(
      `DELETE FROM attendance_records
       WHERE session_id IN (SELECT id FROM attendance_sessions WHERE faculty_id = ?)`
    ).run(facultyId);
    await db.prepare('DELETE FROM attendance_sessions WHERE faculty_id = ?').run(facultyId);
    const deleteResult = await db
      .prepare('DELETE FROM faculty_assignments WHERE faculty_id = ?')
      .run(facultyId);
    removedAssignments = deleteResult.changes;
    await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(faculty.profile_id);
    await db.prepare('DELETE FROM faculty WHERE id = ?').run(facultyId);
    await db.prepare('DELETE FROM profiles WHERE id = ?').run(faculty.profile_id);
  })();

  await writeAuditLog({
    actorProfileId: req.authUser!.id,
    action: 'FACULTY_DELETED',
    entityType: 'faculty',
    entityId: facultyId,
    newValue: { removedAssignments, deletedSessions: activeSessions.length },
  });

  res.json({
    success: true,
    removedAssignments,
    deletedSessions: activeSessions.length,
    message: 'Faculty account and all assigned section data were deleted.',
  });
});

adminRouter.delete('/faculty/:id/permanent', async (req: AuthRequest, res) => {
  const facultyId = positiveId(req.params.id);
  if (!facultyId) {
    res.status(400).json({ error: 'Invalid faculty ID.' });
    return;
  }
  const faculty = await db
    .prepare('SELECT profile_id FROM faculty WHERE id = ?')
    .get(facultyId) as {profile_id: number } | undefined;
  if (!faculty) {
    res.status(404).json({ error: 'Faculty not found.' });
    return;
  }
  try {
    await db.transaction(async () => {
      await db.prepare('DELETE FROM notifications WHERE recipient_profile_id = ?').run(faculty.profile_id);
      await db.prepare(
        `DELETE FROM attendance_records
         WHERE session_id IN (SELECT id FROM attendance_sessions WHERE faculty_id = ?)`
      ).run(facultyId);
      await db.prepare('DELETE FROM attendance_sessions WHERE faculty_id = ?').run(facultyId);
      await db.prepare('DELETE FROM faculty_assignments WHERE faculty_id = ?').run(facultyId);
      await db.prepare('DELETE FROM audit_logs WHERE actor_profile_id = ?').run(faculty.profile_id);
      await db.prepare('DELETE FROM faculty WHERE id = ?').run(facultyId);
      await db.prepare('DELETE FROM profiles WHERE id = ?').run(faculty.profile_id);
      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'FACULTY_PERMANENTLY_DELETED',
        entityType: 'faculty',
        entityId: facultyId,
      });
    })();
    res.json({ success: true });
  } catch (err: unknown) {
    console.error('Failed to permanently delete faculty:', err);
    res.status(500).json({ error: 'Failed to permanently delete faculty.' });
  }
});

adminRouter.post('/faculty-assignments', async (req: AuthRequest, res) => {
  const { facultyId, subjectId, sectionId, classroomId, dayOfWeek, startTime, endTime } = req.body as Record<string, string | number>;
  if (!facultyId || !subjectId || !sectionId || !classroomId) {
    res.status(400).json({ error: 'Faculty, subject, section, and classroom are required.' });
  return;
  }
  const acad = await db.prepare('SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1').get() as { id: number } | undefined;
  try {
    const result = await db
      .prepare(
        `INSERT INTO faculty_assignments (faculty_id, subject_id, section_id, classroom_id, day_of_week, start_time, end_time, academic_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        Number(facultyId),
        Number(subjectId),
        Number(sectionId),
        Number(classroomId),
        String(dayOfWeek || 'Monday'),
        String(startTime || '09:00'),
        String(endTime || '10:00'),
        acad?.id ?? 1
      );

    const academicSessionId = acad?.id ?? 1;
    const students = await db
      .prepare('SELECT id FROM students WHERE section_id = ?')
      .all(Number(sectionId)) as Array<{ id: number }>;
    const enroll = db.prepare(
      `INSERT OR IGNORE INTO student_enrollments
       (student_id, subject_id, section_id, academic_session_id)
       VALUES (?, ?, ?, ?)`
    );
    for (const student of students) {
      await enroll.run(student.id, Number(subjectId), Number(sectionId), academicSessionId);
    }

    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'FACULTY_ASSIGNED',
      entityType: 'faculty_assignments',
      entityId: Number(result.lastInsertRowid),
      newValue: req.body,
    });
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'This faculty is already assigned to this subject and section.' });
      return;
    }
    res.status(500).json({ error: 'Failed toassign faculty.' });
  }
});

// ==================== ACADEMIC STRUCTURE ====================
adminRouter.get('/academics', async (_req, res) => {
  const academicSessions = await db.prepare('SELECT * FROM academic_sessions ORDER BY id DESC').all();
  const departments = await db.prepare('SELECT * FROM departments ORDER BY code ASC').all();
  const semesters = await db
    .prepare(
      `SELECT sem.*, a.name AS academicSessionName, a.is_current AS academic_session_is_current
       FROM semesters sem
       JOIN academic_sessions a ON a.id = sem.academic_session_id
       ORDER BY sem.number ASC`
    )
    .all();
  const sections = await db
    .prepare(
      `SELECT sec.*, d.code AS departmentCode, d.name AS departmentName, sem.name AS semesterName
       FROM sections sec
       JOIN departments d ON d.id = sec.department_id
       JOIN semesters sem ON sem.id = sec.semester_id
       ORDER BY d.code, sem.number, sec.name`
    )
    .all();
  const subjects = await db
    .prepare(
      `SELECT sub.*, d.code AS departmentCode, sem.name AS semesterName,
              (SELECT se.section_id FROM student_enrollments se
               WHERE se.subject_id = sub.id
               ORDER BY se.id ASC LIMIT 1) AS section_id,
              (SELECT sec.name FROM student_enrollments se
               JOIN sections sec ON sec.id = se.section_id
               WHERE se.subject_id = sub.id
               ORDER BY se.id ASC LIMIT 1) AS sectionName
       FROM subjects sub
       JOIN departments d ON d.id = sub.department_id
       JOIN semesters sem ON sem.id = sub.semester_id
       ORDER BY sub.code ASC`
    )
    .all();

  res.json({ academicSessions, departments, semesters, sections, subjects });
});

adminRouter.post('/departments', async (req: AuthRequest, res) => {
  const { code, name } = req.body as { code?: string; name?: string };
  if (!code || !name) {
    res.status(400).json({ error: 'Department code and name are required' });
    return;
  }
  try {
    const r = await db.prepare('INSERT INTO departments (code, name) VALUES (?, ?)').run(code.trim().toUpperCase(), name.trim());
    await writeAuditLog({ actorProfileId: req.authUser!.id, action: 'DEPARTMENT_CREATED', entityType: 'departments', entityId: Number(r.lastInsertRowid), newValue: { code, name } });
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Department code already exists' });
  }
});

adminRouter.post('/academic-sessions', async (req: AuthRequest, res) => {
  const { name, startDate, endDate, isCurrent } = req.body as {
    name?: string;
    startDate?: string;
    endDate?: string;
    isCurrent?: boolean;
  };
  const isValidDate = (value: string | undefined) =>
    Boolean(
      value &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value,
    );
  if (
    !name?.trim() ||
    name.trim().length > 80 ||
    !isValidDate(startDate) ||
    !isValidDate(endDate) ||
    startDate! >= endDate!
  ) {
    res.status(400).json({ error: 'Provide a session name and valid start/end dates, with the end date after the start date.' });
 return;
  }

  try {
    const id = await db.transaction(async () => {
      if (isCurrent) {
        await db.prepare('UPDATE academic_sessions SET is_current = 0').run();
      }
      const result = await db
        .prepare('INSERT INTO academic_sessions (name, start_date, end_date, is_current) VALUES (?, ?, ?, ?)')
        .run(name.trim(), startDate, endDate, isCurrent ? 1 : 0);
      return Number(result.lastInsertRowid);
    })();
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'ACADEMIC_SESSION_CREATED',
      entityType: 'academic_sessions',
      entityId: id,
      newValue: { name: name.trim(), startDate, endDate, isCurrent: Boolean(isCurrent) },
    });
    res.status(201).json({ id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'An academic session with this name already exists.' });
      return;
    }
    console.error('Failed to create academic session:', err);
    res.status(500).json({ error: 'Failed to create academic session.' });
  }
});

adminRouter.post('/semesters', async (req: AuthRequest, res) => {
  const { number, name, academicSessionId } = req.body as { number?: number; name?: string; academicSessionId?: number };
  const semesterNumber = Number(number);
  const sessionId = Number(academicSessionId);
  if (
    !Number.isInteger(semesterNumber) ||
    semesterNumber < 1 ||
    semesterNumber > 12 ||
    !name?.trim() ||
   !Number.isInteger(sessionId) ||
    sessionId < 1
  ) {
    res.status(400).json({ error: 'Provide a semester number (1–12), name, and academic session.' });
    return;
  }
  const sessionExists = await db.prepare('SELECT id FROM academic_sessions WHERE id = ?').get(sessionId);
  if (!sessionExists) {
    res.status(400).json({ error: 'Select an existing academic session before creating a semester.' });
    return;
  }
  try {
    const r = await db.prepare('INSERT INTO semesters (number, name, academic_session_id) VALUES (?, ?, ?)').run(semesterNumber, name.trim(), sessionId);
    const id = Number(r.lastInsertRowid);
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SEMESTER_CREATED',
      entityType: 'semesters',
      entityId: id,
      newValue: { number: semesterNumber, name: name.trim(), academicSessionId: sessionId },
    });
    res.status(201).json({ id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'This semester number already exists for the selected academic session.' });
      return;
    }
    console.error('Failed to create semester:', err);
    res.status(500).json({ error: 'Failed to create semester.' });
  }
});

adminRouter.post('/sections', async (req: AuthRequest, res) => {
  const { name, yearLabel, departmentId, semesterId } = req.body as Record<string, string | number>;
  if (!name || !departmentId || !semesterId) {
    res.status(400).json({ error: 'Section name, department, and semester are required' });
 return;
  }
  const departmentNumber = Number(departmentId);
  const semesterNumber = Number(semesterId);
  if (
    !Number.isInteger(departmentNumber) ||
    !Number.isInteger(semesterNumber) ||
    !await db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentNumber) ||
!await db.prepare('SELECT id FROM semesters WHERE id = ?').get(semesterNumber)
  ) {
    res.status(400).json({ error: 'Select an existing department and semester.' });
    return;
  }
  try {
    const r = await db
      .prepare('INSERT INTO sections (name, year_label, department_id, semester_id) VALUES (?, ?, ?, ?)')
      .run(String(name).trim(), String(yearLabel || '1st Year').trim(), departmentNumber, semesterNumber);
    const id = Number(r.lastInsertRowid);
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SECTION_CREATED',
      entityType: 'sections',
      entityId: id,
      newValue: { name: String(name).trim(), yearLabel, departmentId: departmentNumber, semesterId: semesterNumber },
    });
    res.status(201).json({ id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'This section already exists for the selected department and semester.' });
      return;
    }
    console.error('Failed to create section:', err);
    res.status(500).json({ error: 'Failed to create section.' });
  }
});

adminRouter.post('/subjects', async (req: AuthRequest, res) => {
  const { code, name, subjectType, departmentId, semesterId, sectionId, credits } = req.body as Record<string, string | number>;
  if (!code || !name || !departmentId || !semesterId || !sectionId) {
    res.status(400).json({ error: 'Subject code, name, department, semester, and section are required' });
    return;
  }
  const matchingSection = await db
    .prepare('SELECT id FROM sections WHERE id = ? AND department_id = ? AND semester_id = ?')
    .get(Number(sectionId), Number(departmentId), Number(semesterId));
  if (!matchingSection) {
    res.status(400).json({ error: 'The selected section must belong to the chosen department and semester.' });
    return;
  }
  const type = subjectType === 'LAB' ? 'LAB' : 'THEORY';
  try {
    const r = await db
      .prepare('INSERT INTO subjects (code, name, subject_type, department_id, semester_id, section_id, credits) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(String(code).trim().toUpperCase(), String(name).trim(), type, Number(departmentId), Number(semesterId), Number(sectionId), Number(credits || 3));
    const subId = Number(r.lastInsertRowid);

    // Enroll only students assigned to the selected section
    const acad = await db.prepare('SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1').get() as { id: number } | undefined;
    const students = await db
      .prepare('SELECT id FROM students WHERE department_id = ? AND semester_id = ? AND section_id = ?')
      .all(Number(departmentId), Number(semesterId), Number(sectionId)) as Array<{ id: number }>;
    const enroll = db.prepare(
      'INSERT OR IGNORE INTO student_enrollments (student_id, subject_id, section_id, academic_session_id) VALUES (?, ?, ?, ?)'
    );
    for (const st of students) {
      await enroll.run(st.id, subId, Number(sectionId), acad?.id ?? 1);
    }

    await writeAuditLog({ actorProfileId: req.authUser!.id, action: 'SUBJECT_CREATED', entityType: 'subjects', entityId: subId, newValue: req.body });
    res.status(201).json({ id: subId });
  } catch {
    res.status(409).json({ error: 'Subject code already exists' });
  }
});

adminRouter.patch('/departments/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  const { code, name } = req.body as { code?: string; name?: string };
  if (!id) {
    res.status(400).json({ error: 'Invalid department ID.' });
    return;
  }
  if (!code?.trim() || !name?.trim()) {
    res.status(400).json({ error: 'Department code and name are required.' });
    return;
  }
  if (!await db.prepare('SELECT id FROM departments WHERE id = ?').get(id)) {
    res.status(404).json({ error: 'Department not found.' });
    return;
  }
  try {
    await db.prepare('UPDATE departments SET code = ?, name = ? WHERE id = ?').run(
      code.trim().toUpperCase(),
      name.trim(),
      id
    );
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'DEPARTMENT_UPDATED',
      entityType: 'departments',
      entityId: id,
      newValue: { code: code.trim().toUpperCase(), name: name.trim() },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Department code already exists.' });
    return;
    }
    console.error('Failed to update department:', err);
    res.status(500).json({ error: 'Failed to update department.' });
  }
});
adminRouter.delete('/departments/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'departments', 'departments', 'DEPARTMENT_DELETED')
);

adminRouter.patch('/academic-sessions/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid academic session ID.' });
    return;
  }
  const session = await db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(id) as
    | { id: number; name: string; start_date: string; end_date: string; is_current: number }
    | undefined;
  if (!session) {
    res.status(404).json({ error: 'Academic session not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const name = body.name === undefined ? session.name : String(body.name).trim();
  const startDate = body.startDate === undefined ? session.start_date : String(body.startDate);
  const endDate = body.endDate === undefined ? session.end_date : String(body.endDate);
  const isCurrent =
    body.isCurrent === undefined
      ? session.is_current
      : body.isCurrent === true || body.isCurrent === 'true'
        ? 1
        : 0;
  if (!name || name.length > 80 || !isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate >= endDate) {
    res.status(400).json({ error: 'Provide a session name and valid dates, with the end date after the start date.' });
    return;
  }
  try {
    await db.transaction(async () => {
      if (isCurrent) await db.prepare('UPDATE academic_sessions SET is_current = 0').run();
      await db.prepare(
        'UPDATE academic_sessions SET name = ?, start_date = ?, end_date = ?, is_current = ? WHERE id = ?'
      ).run(name, startDate, endDate, isCurrent, id);
      await writeAuditLog({
        actorProfileId: req.authUser!.id,
        action: 'ACADEMIC_SESSION_UPDATED',
        entityType: 'academic_sessions',
        entityId: id,
        newValue: { name, startDate, endDate, isCurrent: Boolean(isCurrent) },
      });
    })();
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'An academic session with this name already exists.' });
    return;
    }
    console.error('Failed to update academic session:', err);
    res.status(500).json({ error: 'Failed to update academic session.' });
  }
});
adminRouter.delete('/academic-sessions/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'academic_sessions', 'academic sessions', 'ACADEMIC_SESSION_DELETED')
);

adminRouter.patch('/semesters/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid semester ID.' });
    return;
  }
  const semester = await db.prepare('SELECT * FROM semesters WHERE id = ?').get(id) as
    | { id: number; number: number; name: string; academic_session_id: number }
    | undefined;
  if (!semester) {
    res.status(404).json({ error: 'Semester not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const number = body.number === undefined ? semester.number : Number(body.number);
  const name = body.name === undefined ? semester.name : String(body.name).trim();
  const academicSessionId =
    body.academicSessionId === undefined ? semester.academic_session_id : positiveId(body.academicSessionId);
  if (!Number.isInteger(number) || number < 1 || number > 12 || !name || !academicSessionId) {
    res.status(400).json({ error: 'Provide a semester number (1–12), name, and academic session.' });
    return;
  }
  if (!await db.prepare('SELECT id FROM academic_sessions WHERE id = ?').get(academicSessionId)) {
    res.status(400).json({ error: 'Select an existing academic session.' });
    return;
  }
  try {
    await db.prepare('UPDATE semesters SET number = ?, name = ?, academic_session_id = ? WHERE id = ?').run(
      number,
      name,
      academicSessionId,
      id
    );
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SEMESTER_UPDATED',
      entityType: 'semesters',
      entityId: id,
      newValue: { number, name, academicSessionId },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'This semester number already exists for the selected academic session.' });
      return;
    }
    console.error('Failed to update semester:', err);
    res.status(500).json({ error: 'Failed to update semester.' });
  }
});
adminRouter.delete('/semesters/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'semesters', 'semesters', 'SEMESTER_DELETED')
);

adminRouter.patch('/sections/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid section ID.' });
    return;
  }
  const section = await db.prepare('SELECT * FROM sections WHERE id = ?').get(id) as
    | { id: number; name: string; year_label: string; department_id: number; semester_id: number }
    | undefined;
  if (!section) {
    res.status(404).json({ error: 'Section not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const name = body.name === undefined ? section.name : String(body.name).trim();
  const yearLabel = body.yearLabel === undefined ? section.year_label : String(body.yearLabel).trim();
  const departmentId = body.departmentId === undefined ? section.department_id : positiveId(body.departmentId);
  const semesterId = body.semesterId === undefined ? section.semester_id : positiveId(body.semesterId);
  if (!name || !yearLabel || !departmentId || !semesterId) {
    res.status(400).json({ error: 'Section name, year, department, and semester are required.' });
    return;
  }
  if (
    !await db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentId) ||
    !await db.prepare('SELECT id FROM semesters WHERE id = ?').get(semesterId)
  ) {
    res.status(400).json({ error: 'Select an existing department and semester.' });
    return;
  }
  if (departmentId !== section.department_id || semesterId !== section.semester_id) {
    const references = (
      await db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM students WHERE section_id = ?) +
             (SELECT COUNT(*) FROM faculty_assignments WHERE section_id = ?) +
             (SELECT COUNT(*) FROM attendance_sessions WHERE section_id = ?) AS count`
        )
        .get(id, id, id) as {count: number }
    ).count;
    if (references > 0) {
      res.status(409).json({
        error: 'Department or semester cannot be changed while students, assignments, or attendance history use this section.',
      });
      return;
    }
  }
  try {
    await db.prepare(
      'UPDATE sections SET name = ?, year_label = ?, department_id = ?, semester_id = ? WHERE id = ?'
    ).run(name, yearLabel, departmentId, semesterId, id);
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SECTION_UPDATED',
      entityType: 'sections',
      entityId: id,
      newValue: { name, yearLabel, departmentId, semesterId },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'This section already exists for the selected department and semester.' });
      return;
    }
    console.error('Failed to update section:', err);
    res.status(500).json({ error: 'Failed to update section.' });
  }
});
adminRouter.delete('/sections/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'sections', 'sections', 'SECTION_DELETED')
);

adminRouter.patch('/subjects/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid subject ID.' });
    return;
  }
  const subject = await db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as
    | {
        id: number;
        code: string;
        name: string;
        subject_type: string;
        department_id: number;
        semester_id: number;
        credits: number;
      }
    | undefined;
  if (!subject) {
    res.status(404).json({ error: 'Subject not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const code = body.code === undefined ? subject.code : String(body.code).trim().toUpperCase();
  const name = body.name === undefined ? subject.name : String(body.name).trim();
  const subjectType = body.subjectType === undefined ? subject.subject_type : String(body.subjectType);
  const departmentId = body.departmentId === undefined ? subject.department_id : positiveId(body.departmentId);
  const semesterId = body.semesterId === undefined ? subject.semester_id : positiveId(body.semesterId);
  const sectionId = body.sectionId === undefined ? null : positiveId(body.sectionId);
  const credits = body.credits === undefined ? subject.credits : Number(body.credits);
  if (!code || !name || !['THEORY', 'LAB'].includes(subjectType) || !departmentId || !semesterId ||
      !Number.isInteger(credits) || credits < 1 || credits > 12) {
    res.status(400).json({ error: 'Provide a subject code, name, type, department, semester, and valid credits (1–12).' });
    return;
  }
  if (
    !await db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentId) ||
    !await db.prepare('SELECT id FROM semesters WHERE id = ?').get(semesterId)
  ) {
    res.status(400).json({ error: 'Select an existing department and semester.' });
    return;
  }
  if (sectionId) {
    const matchingSection = await db
      .prepare('SELECT id FROM sections WHERE id = ? AND department_id = ? AND semester_id = ?')
      .get(sectionId, departmentId, semesterId);
    if (!matchingSection) {
      res.status(400).json({ error: 'The selected section must belong to the chosen department and semester.' });
      return;
    }
  }
  try {
    await db.transaction(async () => {
      await db.prepare(
        `UPDATE subjects SET code = ?, name = ?, subject_type = ?, department_id = ?, semester_id = ?, section_id = ?, credits = ?
         WHERE id = ?`
      ).run(code, name, subjectType, departmentId, semesterId, sectionId, credits, id);

      if (sectionId) {
        const activeAcad = await db
          .prepare('SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1')
          .get() as { id: number } | undefined;
        const academicSessionId = activeAcad?.id ?? 1;
        await db.prepare(
          'DELETE FROM student_enrollments WHERE subject_id = ? AND academic_session_id = ?'
        ).run(id, academicSessionId);
        const students = await db
          .prepare('SELECT id FROM students WHERE department_id = ? AND semester_id = ? AND section_id = ?')
          .all(departmentId, semesterId, sectionId) as Array<{ id: number }>;
        const enroll = db.prepare(
          `INSERT OR IGNORE INTO student_enrollments
           (student_id, subject_id, section_id, academic_session_id)
           VALUES (?, ?, ?, ?)`
        );
        for (const student of students) {
          await enroll.run(student.id, id, sectionId, academicSessionId);
        }
      }
    });
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SUBJECT_UPDATED',
      entityType: 'subjects',
      entityId: id,
      newValue: { code, name, subjectType, departmentId, semesterId, credits },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Subject code already exists.' });
      return;
    }
    console.error('Failed to update subject:', err);
    res.status(500).json({ error: 'Failed to update subject.' });
  }
});
adminRouter.delete('/subjects/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'subjects', 'subjects', 'SUBJECT_DELETED')
);

adminRouter.patch('/faculty-assignments/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid faculty assignment ID.' });
    return;
  }
  const assignment = await db.prepare('SELECT * FROM faculty_assignments WHERE id = ?').get(id) as
    | {
        id: number;
        faculty_id: number;
        subject_id: number;
        section_id: number;
        classroom_id: number;
        day_of_week: string;
        start_time: string;
        end_time: string;
        academic_session_id: number;
      }
    | undefined;
  if (!assignment) {
    res.status(404).json({ error: 'Faculty assignment not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const facultyId = body.facultyId === undefined ? assignment.faculty_id : positiveId(body.facultyId);
  const subjectId = body.subjectId === undefined ? assignment.subject_id : positiveId(body.subjectId);
  const sectionId = body.sectionId === undefined ? assignment.section_id : positiveId(body.sectionId);
  const classroomId = body.classroomId === undefined ? assignment.classroom_id : positiveId(body.classroomId);
  const academicSessionId =
    body.academicSessionId === undefined ? assignment.academic_session_id : positiveId(body.academicSessionId);
  const dayOfWeek = body.dayOfWeek === undefined ? assignment.day_of_week : String(body.dayOfWeek);
  const startTime = body.startTime === undefined ? assignment.start_time : String(body.startTime);
  const endTime = body.endTime === undefined ? assignment.end_time : String(body.endTime);
  const validDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  if (
    !facultyId || !subjectId || !sectionId || !classroomId || !academicSessionId||
    !validDays.includes(dayOfWeek) || !validTime(startTime) || !validTime(endTime) || startTime >= endTime
  ) {
    res.status(400).json({ error: 'Provide valid faculty, subject, section, classroom, day, time range, and academic session values.' });
    return;
  }
  try {
    await db.prepare(
      `UPDATE faculty_assignments
       SET faculty_id = ?, subject_id = ?, section_id = ?, classroom_id = ?, day_of_week = ?,
           start_time = ?, end_time = ?, academic_session_id = ?
       WHERE id = ?`
    ).run(facultyId, subjectId, sectionId, classroomId, dayOfWeek, startTime, endTime, academicSessionId, id);

    const students = await db
      .prepare('SELECT id FROM students WHERE section_id = ?')
      .all(sectionId) as Array<{ id: number }>;
    const enroll = db.prepare(
      `INSERT OR IGNORE INTO student_enrollments
       (student_id, subject_id, section_id, academic_session_id)
       VALUES (?, ?, ?, ?)`
    );
    for (const student of students) {
      await enroll.run(student.id, subjectId, sectionId, academicSessionId);
    }

    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'FACULTY_ASSIGNMENT_UPDATED',
      entityType: 'faculty_assignments',
      entityId: id,
      newValue: { facultyId, subjectId, sectionId, classroomId, dayOfWeek, startTime, endTime, academicSessionId },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'This faculty is already assigned to this subject and section for the selected session.' });
      return;
    }
    if (message.includes('FOREIGN KEY constraint failed')) {
      res.status(400).json({ error: 'Select existing faculty, subject, section, classroom, and academic session records.' });
      return;
    }
    console.error('Failed to update faculty assignment:', err);
    res.status(500).json({ error: 'Failed to update faculty assignment.' });
  }
});
adminRouter.delete('/faculty-assignments/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'faculty_assignments', 'faculty assignments', 'FACULTY_ASSIGNMENT_DELETED')
);

// ==================== CLASSROOMS & GPS GEOFENCING ====================
adminRouter.get('/classrooms', async (_req, res) => {
  const classrooms = await db.prepare('SELECT * FROM classrooms ORDER BY code ASC').all();
  res.json({ classrooms });
});

adminRouter.post('/classrooms', async (req: AuthRequest, res) => {
  const { code, name, building, latitude, longitude, radiusMeters, capacity } = req.body as Record<string, string | number>;
  if (!code || !name || latitude === undefined || longitude === undefined) {
    res.status(400).json({ error: 'Classroom code, name, latitude, and longitude are required' });
    return;
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'Valid GPS coordinates (latitude -90..90, longitude -180..180) are required' });
    return;
  }
  try {
    const r = await db
      .prepare(
        `INSERT INTO classrooms (code, name, building, latitude, longitude, radius_meters, capacity)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(code).trim().toUpperCase(),
        String(name).trim(),
        String(building || 'Main Block').trim(),
        lat,
        lng,
        Math.max(10, Math.min(500, Number(radiusMeters || 80))),
        Number(capacity || 60)
      );
    await writeAuditLog({ actorProfileId: req.authUser!.id, action: 'CLASSROOM_CREATED', entityType: 'classrooms', entityId: Number(r.lastInsertRowid), newValue: req.body });
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Classroom code already exists' });
  }
});

adminRouter.patch('/classrooms/:id', async (req: AuthRequest, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid classroom ID.' });
    return;
  }
  const classroom = await db.prepare('SELECT * FROM classrooms WHERE id = ?').get(id) as
    | {
        id: number;
        code: string;
        name: string;
        building: string;
        latitude: number;
        longitude: number;
        radius_meters: number;
        capacity: number;
      }
    | undefined;
  if (!classroom) {
    res.status(404).json({ error: 'Classroom not found.' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const code = body.code === undefined ? classroom.code : String(body.code).trim().toUpperCase();
  const name = body.name === undefined ? classroom.name : String(body.name).trim();
  const building = body.building === undefined ? classroom.building : String(body.building).trim();
  const latitude = body.latitude === undefined ? classroom.latitude : Number(body.latitude);
  const longitude = body.longitude === undefined ? classroom.longitude : Number(body.longitude);
  const radiusMeters = body.radiusMeters === undefined ? classroom.radius_meters : Number(body.radiusMeters);
  const capacity = body.capacity === undefined ? classroom.capacity : Number(body.capacity);
  if (
    !code || !name || !building ||
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180|| longitude > 180 ||
    !Number.isInteger(radiusMeters) || radiusMeters < 10 || radiusMeters > 500 ||
    !Number.isInteger(capacity) || capacity < 1
  ) {
    res.status(400).json({ error: 'Enter valid classroom details, GPS coordinates, radius (10–500m), and capacity.' });
    return;
  }
  try {
    await db.prepare(
      `UPDATE classrooms
       SET code = ?, name = ?, building = ?, latitude = ?, longitude = ?, radius_meters = ?, capacity = ?
       WHERE id = ?`
    ).run(code, name, building, latitude, longitude, radiusMeters, capacity, id);
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'CLASSROOM_UPDATED',
      entityType: 'classrooms',
      entityId: id,
      newValue: { code, name, building, latitude, longitude, radiusMeters, capacity },
    });
    res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Classroom code already exists.' });
      return;
    }
    console.error('Failed to update classroom:', err);
    res.status(500).json({ error: 'Failed to update classroom.' });
  }
});
adminRouter.delete('/classrooms/:id', async (req: AuthRequest, res) =>
  await deleteAdminRecord(req, res, 'classrooms', 'classrooms', 'CLASSROOM_DELETED')
);

// ==================== ATTENDANCE MANAGEMENT & AUDIT CORRECTIONS ====================
adminRouter.get('/attendance', async (req, res) => {
  const { studentQuery, facultyId, subjectId, date, status } = req.query as Record<string, string | undefined>;
  const conditions: string[] = ['1=1'];
  const params: unknown[] = [];

  if (studentQuery && studentQuery.trim()) {
    conditions.push('(lower(sp.full_name) LIKE ? OR lower(s.roll_number) LIKE ?)');
    const q = `%${studentQuery.trim().toLowerCase()}%`;
    params.push(q, q);
  }
  if (facultyId) {
    conditions.push('sess.faculty_id = ?');
    params.push(Number(facultyId));
  }
  if (subjectId) {
    conditions.push('sess.subject_id = ?');
    params.push(Number(subjectId));
  }
  if (date) {
    conditions.push('date(ar.marked_at) = ?');
    params.push(date);
  }
  if (status && ['present', 'absent', 'manual_review'].includes(status)) {
    conditions.push('ar.status = ?');
    params.push(status);
  }

  const records = await db
    .prepare(
      `SELECT
         ar.id, ar.session_id AS sessionId, ar.status, ar.method, ar.marked_at AS markedAt,
         ar.qr_verified AS qrVerified, ar.otp_verified AS otpVerified,
         ar.gps_verified AS gpsVerified, ar.gps_distance_meters AS gpsDistanceMeters,
         ar.face_verified AS faceVerified, ar.face_confidence AS faceConfidence,
         ar.manual_override AS manualOverride, ar.override_reason AS overrideReason,
         sp.full_name AS studentName, s.roll_number AS rollNumber,
         fp.full_name AS facultyName, sub.code AS subjectCode, sub.name AS subjectName,
         c.name AS classroomName
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       JOIN students s ON s.id = ar.student_id
       JOIN profiles sp ON sp.id = s.profile_id
       JOIN faculty f ON f.id = sess.faculty_id
       JOIN profiles fp ON fp.id = f.profile_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN classrooms c ON c.id = sess.classroom_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ar.marked_at DESC
       LIMIT 150`
    )
    .all(...params);

  res.json({ records });
});

adminRouter.patch('/attendance/:id/correct', async (req: AuthRequest, res) => {
  const recordId = Number(req.params.id);
  const { status, reason } = req.body as { status?: 'present' | 'absent' | 'manual_review'; reason?: string };

  if (!status || !['present', 'absent', 'manual_review'].includes(status) || !reason || reason.trim().length < 4) {
    res.status(400).json({ error: 'Valid status and a correction reason (min 4 chars) are required for the audit trail.' });
    return;
  }

  const prev = await db.prepare('SELECT * FROM attendance_records WHERE id = ?').get(recordId) as Record<string, unknown> | undefined;
  if (!prev) {
    res.status(404).json({ error: 'Attendance record not found' });
    return;
  }

  await db.prepare(
    `UPDATE attendance_records
     SET status = ?, manual_override = 1, override_reason = ?, verified_by_profile_id = ?
     WHERE id = ?`
  ).run(status, reason.trim(), req.authUser!.id, recordId);

  await writeAuditLog({
    actorProfileId: req.authUser!.id,
    action: 'ATTENDANCE_CORRECTED',
    entityType: 'attendance_records',
    entityId: recordId,
    oldValue: { status: prev.status, override_reason: prev.override_reason },
    newValue: { status, override_reason: reason.trim() },
    reason: reason.trim(),
  });

  res.json({ success: true });
});

// ==================== REPORTS & CSV EXPORT ====================
adminRouter.get('/reports', async (req, res) => {
  const { type = 'student', format = 'json' } = req.query as { type?: string; format?: string };
  const settings = await getSystemSettings();

  let rows: Array<Record<string, unknown>> = [];

  if (type === 'subject') {
    rows = await db
      .prepare(
        `SELECT sub.code AS subjectCode, sub.name AS subjectName, sub.subject_type AS type,
                COUNT(DISTINCT sess.id) AS sessionsConducted,
                (SELECT COUNT(*) FROM attendance_records ar
                 JOIN attendance_sessions s2 ON s2.id = ar.session_id
                 WHERE s2.subject_id = sub.id AND s2.status = 'ended' AND ar.status = 'present') AS presentCount,
                (SELECT COUNT(*) FROM attendance_sessions s2
                JOIN student_enrollments se
                  ON se.subject_id = s2.subject_id
                 AND se.section_id = s2.section_id
                 AND se.academic_session_id = s2.academic_session_id
                WHERE s2.subject_id = sub.id AND s2.status = 'ended') AS totalSlots
         FROM subjects sub
                LEFT JOIN attendance_sessions sess ON sess.subject_id = sub.id AND sess.status = 'ended'
         GROUP BY sub.id
         ORDER BY sub.code ASC`
      )
      .all() as Array<Record<string, unknown>>;
    rows = rows.map((r) => ({
      ...r,
      percentage: computeAttendancePercentage(Number(r.presentCount), Number(r.totalSlots)),
    }));
  } else if (type === 'faculty') {
    rows = await db
      .prepare(
        `SELECT f.faculty_code AS facultyCode, p.full_name AS facultyName, d.code AS department,
                COUNT(DISTINCT CASE WHEN sess.status = 'ended' THEN sess.id END) AS sessionsConducted,
                (SELECT COUNT(*) FROM attendance_records ar
                 JOIN attendance_sessions s2 ON s2.id = ar.session_id
                 WHERE s2.faculty_id = f.id AND s2.status = 'ended' AND ar.status = 'present') AS totalPresentMarked
         FROM faculty f
         JOIN profiles p ON p.id = f.profile_id
         JOIN departments d ON d.id = f.department_id
         LEFT JOIN attendance_sessions sess ON sess.faculty_id = f.id
         GROUP BY f.id
         ORDER BY sessionsConducted DESC`
      )
      .all() as Array<Record<string, unknown>>;
  } else if (type === 'daily' || type === 'weekly' || type === 'monthly') {
    const groupExpr =
      type === 'monthly'
        ? isPostgres
          ? `TO_CHAR(sess.started_at, 'YYYY-MM')`
          : `strftime('%Y-%m', sess.started_at)`
        : type === 'weekly'
          ? isPostgres
            ? `TO_CHAR(sess.started_at, 'IYYY-"W"IW')`
            : `strftime('%Y-W%W', sess.started_at)`
          : isPostgres
            ? `CAST(sess.started_at AS DATE)`
            : `date(sess.started_at)`;
    rows = await db
      .prepare(
        `SELECT ${groupExpr} AS period,
                COUNT(DISTINCT sess.id) AS classesConducted,
                SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END) AS presentCount,
                SUM(CASE WHEN ar.status = 'manual_review' THEN 1 ELSE 0 END) AS reviewCount
 FROM attendance_sessions sess
         LEFT JOIN attendance_records ar ON ar.session_id = sess.id
         WHERE sess.status = 'ended'
         GROUP BY period
         ORDER BY period DESC
         LIMIT 30`
      )
      .all() as Array<Record<string, unknown>>;
  } else {
    // Default: student-wise report
    rows = await db
      .prepare(
        `SELECT s.roll_number AS rollNumber, s.student_code AS studentCode, p.full_name AS studentName,
                d.code AS department, sec.name AS section,
                (SELECT COUNT(*) FROM attendance_sessions sess
                JOIN student_enrollments se
                  ON se.subject_id = sess.subject_id
                 AND se.section_id = sess.section_id
                 AND se.academic_session_id = sess.academic_session_id
                WHERE se.student_id = s.id AND sess.status = 'ended') AS totalConducted,
                (SELECT COUNT(*) FROM attendance_records ar
                 JOIN attendance_sessions sess ON sess.id = ar.session_id
                 WHERE ar.student_id = s.id AND ar.status = 'present' AND sess.status = 'ended') AS attended
         FROM students s
         JOIN profiles p ON p.id = s.profile_id
         JOIN departments d ON d.id = s.department_id
         JOIN sections sec ON sec.id = s.section_id
         ORDER BY s.roll_number ASC`
      )
      .all() as Array<Record<string, unknown>>;

    rows = rows.map((r) => {
      const attended = Number(r.attended);
      const total = Number(r.totalConducted);
      const percentage = computeAttendancePercentage(attended, total);
      return {
        ...r,
        missed: Math.max(0, total - attended),
        percentage,
        status: percentage >= settings.min_attendance_percentage ? 'Eligible' : 'Shortage',
      };
    });
  }

  if (format === 'csv') {
    const headers = rows.length > 0 ? Object.keys(rows[0]) : ['No Data'];
    const lines = [headers.join(',')];
    for (const row of rows) {
      lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="college-${type}-report.csv"`);
    res.send(lines.join('\n'));
    return;
  }

  res.json({ type, threshold: settings.min_attendance_percentage, rows });
});

// ==================== SETTINGS & AUDIT LOGS ====================
adminRouter.get('/settings', async (_req, res) => {
  res.json({ settings: await getSystemSettings() });
});

adminRouter.patch('/settings', async (req: AuthRequest, res) => {
  const allowedKeys = [
    'min_attendance_percentage',
    'default_gps_radius_meters',
    'qr_expiry_seconds',
    'otp_expiry_seconds',
    'academic_year',
    'institution_name',
    'university_standard',
  ] as const;

  const prev = await getSystemSettings();
  const upsert = db.prepare(
    `INSERT INTO system_settings (key, value, updated_at, updated_by)
     VALUES (?, ?, datetime('now'), ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now'), updated_by = excluded.updated_by`
  );

  await db.transaction(async () => {
    for (const key of allowedKeys) {
      if (req.body[key] !== undefined && req.body[key] !== null) {
        await upsert.run(key, String(req.body[key]).trim(), req.authUser!.id);
      }
    }
    await writeAuditLog({
      actorProfileId: req.authUser!.id,
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'system_settings',
      oldValue: prev,
      newValue: req.body,
 });
  })();

  res.json({ settings: await getSystemSettings() });
});

adminRouter.post('/settings/delete-all-data', async (req: AuthRequest, res) => {
if (req.body.confirmationPhrase !== 'DELETE ALL DATA') {
    res.status(400).json({ error: 'Type DELETE ALL DATA exactly to confirm this operation.' });
    return;
  }

  try {
    const deletedCounts = await db.transaction(async () => {
      const counts: Record<string, number> = {};
      for (const table of WIPE_TABLES) {
        counts[table] = (
    await db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number}
        ).count;
      }
      counts.profiles = (
        await db.prepare("SELECT COUNT(*) AS count FROM profiles WHERE role <> 'admin'").get() as { count: number }
      ).count;
      for (const table of WIPE_TABLES) {
        await db.prepare(`DELETE FROM ${table}`).run();
        await db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(table);
      }
      await db.prepare("DELETE FROM profiles WHERE role <> 'admin'").run();
      return counts;
    })();

    res.json({
      success: true,
      deletedCounts,
      message: 'Application data, settings, and audit history were deleted. Admin accounts and their IDs were preserved.',
    });
  } catch (err: unknown) {
    console.error('Failed to delete all application data:', err);
    res.status(500).json({ error: 'Failed to delete all data. No changes were committed.' });
  }
});

adminRouter.get('/audit-logs', async (_req, res) => {
  const logs = await db
    .prepare(
      `SELECT al.id, al.action, al.entity_type AS entityType, al.entity_id AS entityId,
              al.old_value_json AS oldValueJson, al.new_value_json AS newValueJson,
              al.reason, al.created_at AS createdAt,
              p.full_name AS actorName, p.role AS actorRole
       FROM audit_logs al
       JOIN profiles p ON p.id = al.actor_profile_id
       ORDER BY al.id DESC
       LIMIT 100`
    )
    .all();
  res.json({ logs });
});
