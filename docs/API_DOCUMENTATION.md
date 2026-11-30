# BEC Smart College Attendance Management System — REST API Documentation

All protected endpoints require an `Authorization: Bearer <token>` header returned by `POST /api/auth/login`. Attendance checks (QR HMAC signature, enrolled face match for QR, 4-digit OTP rate limit & expiry, GPS Haversine distance, enrollment, and duplicate prevention) are enforced on the server. A valid method records `present` immediately without faculty review.

## 1. Authentication & Profile
- `POST /api/auth/login` — Body: `{ identifier, password, role? }`. Authenticates Admin, Faculty, or Student by email, Student ID, Roll Number, or Faculty ID. Public registration is disabled.
- Students created by Admin use the registered date of birth as their initial password, formatted `DD-MM-YYYY`. Updating a student's date of birth resets that password.
- `GET /api/auth/me` — Returns current authenticated user profile.
- `PATCH /api/auth/profile` — Updates `fullName`, `dob`, `phone`, and (for students) `regNumber`.
- `POST /api/auth/change-password` — Body: `{ currentPassword, newPassword }`.
- `GET /api/auth/notifications` — Returns latest 50 notifications for the logged-in user.
- `PATCH /api/auth/notifications/:id/read` — Marks notification as read.
- `POST /api/auth/notifications/read-all` — Marks all notifications as read.

## 2. Student Portal (`/api/student/*`, Role: `student`)
- `GET /api/student/dashboard` — Returns student profile, configurable settings, cumulative & subject-wise attendance summary, all enrolled subject snapshots, and currently active live sessions.
- `GET /api/student/logs` — Returns attendance logs with QR/OTP verification, GPS distance, and legacy review status where applicable.
- `POST /api/student/attendance/submit` — Transaction-safe attendance submission:
  - Body: `{ verificationOption?: 'qr'|'gps'|'otp', sessionId?, qrToken?, faceDescriptor?, otpCode?, latitude?, longitude? }`
  - QR submissions also include `faceDescriptor` and require a consented face enrollment; the server checks the model embedding distance. GPS and OTP submissions do not require face enrollment. All valid options count as present immediately; no faculty review is involved.
- `POST /api/student/face/enroll` — Stores a 128-value face embedding with explicit consent (`{ descriptor, consentGiven: true }`). Embedding generation is local; camera images are not uploaded.
- `DELETE /api/student/face/enroll` — Deletes stored biometric template and revokes consent (audited).
- `GET /api/student/report.csv` — Streams RFC-4180 formula-safe CSV attendance report.

## 3. Faculty Portal (`/api/faculty/*`, Role: `faculty`)
- `GET /api/faculty/dashboard` — Returns faculty profile, assigned subjects/sections/timetable, classrooms, live active session (if any), and recent session history.
- `POST /api/faculty/sessions/start` — Body: `{ subjectId, sectionId, classroomId }`. Validates faculty assignment, creates and persists an active session with HMAC QR + 4-digit OTP; dashboards discover it through polling.
- `POST /api/faculty/sessions/:id/rotate` — Immediately rotates QR nonce, signed QR token, and 4-digit OTP.
- `POST /api/faculty/sessions/:id/stop` — Ends active session and notifies connected clients.
- `GET /api/faculty/sessions/:id/live` — Returns active session credentials + complete student attendance roster.

## 4. Admin Console (`/api/admin/*`, Role: `admin`)
- `GET /api/admin/overview` — Institutional KPIs, department breakdown, and recent audit logs.
- `GET / POST / PATCH / DELETE /api/admin/students` — Provision, edit, deactivate, or permanently delete student accounts & enrollments. Permanent deletion may be blocked when audit history references the account.
- `GET / POST / PATCH / DELETE /api/admin/faculty` — Provision, edit, deactivate, or permanently delete faculty; permanent deletion may be blocked by attendance/audit history.
- `/api/admin/faculty-assignments` — Create, edit, and delete faculty assignments.
- `GET /api/admin/academics` & `POST / PATCH / DELETE /api/admin/{academic-sessions,departments,semesters,sections,subjects}` — Manage academic structure.
- `GET / POST / PATCH / DELETE /api/admin/classrooms` — Manage classrooms with GPS coordinates & geofence radius.
- `GET /api/admin/attendance` & `PATCH /api/admin/attendance/:id/correct` — Filter records & apply audited corrections.
- `GET /api/admin/reports?type=student|subject|faculty|daily|weekly|monthly&format=json|csv` — Dynamic analytics & CSV export.
- `GET / PATCH /api/admin/settings` — Configure min attendance %, GPS radius, QR/OTP expiry, and academic year.
- `POST /api/admin/settings/delete-all-data` — Permanently deletes non-admin accounts, application records, settings, and audit history while preserving Admin accounts and their IDs. Requires `{ confirmationPhrase: "DELETE ALL DATA" }` and the Admin UI presents an additional final confirmation.
- `GET /api/admin/audit-logs` — Immutable audit log viewer.

## 5. Dashboard Refresh
The web and Android dashboards refresh through periodic REST requests; there is no
WebSocket endpoint. The web app polls more frequently while a live session is active.
Android dashboards refresh every 10 seconds. Faculty session credentials are refreshed
through the authenticated live-session/dashboard endpoints.
