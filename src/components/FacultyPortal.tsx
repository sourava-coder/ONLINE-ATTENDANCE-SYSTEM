import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  Play,
  QrCode,
  RefreshCw,
  Square,
  Users,
} from 'lucide-react';
import { apiFetch, useRealtimePolling } from '../lib/api';
import type {
  AuthUser,
  FacultyAssignmentItem,
  LiveAttendanceRow,
  LiveSessionInfo,
  NotificationItem,
  SystemSettings,
} from '../shared/types';
import { PortalHeader } from './PortalHeader';
import { DashboardLoadingScreen } from './DashboardLoadingScreen';

interface FacultyPortalProps {
  user: AuthUser;
  onLogout: () => void;
}

interface FacultyDashboardPayload {
  profile: AuthUser;
  settings: SystemSettings;
  stats: {
    assignedSubjects: number;
    totalStudents: number;
    presentInActive: number;
    pendingInActive: number;
    activeSessionsCount: number;
  };
  assignments: FacultyAssignmentItem[];
  classrooms: Array<{
    id: number;
    code: string;
    name: string;
    building: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  }>;
  liveSession: {
    session: LiveSessionInfo;
    roster: LiveAttendanceRow[];
  } | null;
  recentSessions: Array<{
    id: number;
    subjectCode: string;
    subjectName: string;
    sectionName: string;
    classroomName: string;
    status: string;
    startedAt: string;
    endedAt: string | null;
    totalEnrolled: number;
    presentCount: number;
  }>;
}

export function FacultyPortal({ user, onLogout }: FacultyPortalProps) {
  const [data, setData] = useState<FacultyDashboardPayload | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Start Session Selection
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<number>(0);
  const [selectedClassroomId, setSelectedClassroomId] = useState<number>(0);
  const [actionBusy, setActionBusy] = useState(false);

  // Live QR canvas + Countdown
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [copiedToken, setCopiedToken] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      setError(null);
      const [dash, notifRes] = await Promise.all([
        apiFetch<FacultyDashboardPayload>('/api/faculty/dashboard'),
        apiFetch<{ notifications: NotificationItem[] }>('/api/auth/notifications'),
      ]);
      setData(dash);
      setNotifications(notifRes.notifications);
      if (dash.assignments.length > 0) {
        setSelectedAssignmentId((current) =>
          current === 0 ? dash.assignments[0].assignmentId : current,
        );
        setSelectedClassroomId((current) =>
          current === 0 ? dash.assignments[0].classroomId : current,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load faculty dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Poll the serverless API for check-ins and QR/OTP changes.
  useRealtimePolling(!loading, (event) => {
    if (event.type === 'session:token_rotated' && data?.liveSession) {
      const p = event.payload as {
        sessionId: number;
        currentQrToken: string;
        currentOtp: string;
        tokenExpiresAt: string;
      };
      if (p.sessionId === data.liveSession.session.id) {
        setData((prev) =>
          prev && prev.liveSession
            ? {
                ...prev,
                liveSession: {
                  ...prev.liveSession,
                  session: {
                    ...prev.liveSession.session,
                    currentQrToken: p.currentQrToken,
                    currentOtp: p.currentOtp,
                    tokenExpiresAt: p.tokenExpiresAt,
                  },
                },
              }
            : prev
        );
      }
    } else if (
      event.type === 'session:started' ||
      event.type === 'attendance:marked' ||
      event.type === 'session:ended'
    ) {
      loadDashboard();
    }
  }, 'faculty');

  // Render real QR code to canvas whenever currentQrToken changes
  const activeQrToken = data?.liveSession?.session.currentQrToken;
  useEffect(() => {
    if (!activeQrToken || !qrCanvasRef.current) return;
    QRCode.toCanvas(qrCanvasRef.current, activeQrToken, {
      width: 220,
      margin: 2,
      color: { dark: '#12365A', light: '#FFFFFF' },
    }).catch(() => {});
  }, [activeQrToken]);

  // Live 1-second countdown timer for QR & 4-digit code expiry
  const tokenExpiresAt = data?.liveSession?.session.tokenExpiresAt;
  useEffect(() => {
    if (!tokenExpiresAt) return;
    const tick = () => {
      const diff = Math.max(0, Math.ceil((new Date(tokenExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [tokenExpiresAt]);

  const handleStartAttendance = async () => {
    const assignment = data?.assignments.find((a) => a.assignmentId === selectedAssignmentId);
    if (!assignment) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch('/api/faculty/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: assignment.subjectId,
          sectionId: assignment.sectionId,
          classroomId: selectedClassroomId || assignment.classroomId,
        }),
      });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start attendance session.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRotateNow = async () => {
    if (!data?.liveSession) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/faculty/sessions/${data.liveSession.session.id}/rotate`, {
        method: 'POST',
      });
      await loadDashboard();
    } finally {
      setActionBusy(false);
    }
  };

  const handleStopAttendance = async () => {
    if (!data?.liveSession) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/faculty/sessions/${data.liveSession.session.id}/stop`, {
        method: 'POST',
      });
      await loadDashboard();
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyToken = async () => {
    if (!activeQrToken) return;
    await navigator.clipboard.writeText(activeQrToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const live = data?.liveSession;
  const ttlTotal = data?.settings.qr_expiry_seconds || 30;
  const selectedAssignment = data?.assignments.find(
    (assignment) => assignment.assignmentId === selectedAssignmentId
  );

  return (
    <div className="min-h-screen bg-[#EAF7FF] pb-12">
      <PortalHeader
        user={data?.profile || user}
        institutionName={data?.settings.institution_name || 'College Attendance System'}
        unreadCount={notifications.filter((n) => !n.isRead).length}
        notifications={notifications}
        onRefresh={loadDashboard}
        onLogout={onLogout}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {loading && !data ? (
          <DashboardLoadingScreen role="faculty" />
        ) : data ? (
          <>
            {/* Faculty Gradient Hero */}
            <section className="rounded-3xl bg-gradient-to-br from-[#087CF0] via-[#0784F2] to-[#0066D9] text-white p-6 sm:p-7 shadow-[0_14px_34px_rgba(8,124,240,0.22)]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div>
                  <span className="inline-block px-3 py-1 rounded-full bg-white/18 border border-white/25 text-[11px] font-bold tracking-wide">
                    FACULTY PORTAL · {data.profile.facultyCode}
                  </span>
                  <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight">
                    Welcome, {data.profile.fullName}
                  </h1>
                  <p className="text-sm text-white/90 mt-1">
                    {data.profile.departmentName} · Academic Year {data.settings.academic_year}
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-2xl bg-white/15 border border-white/25 px-4 py-3">
                    <p className="text-[11px] text-white/80 font-semibold">Assigned Classes</p>
                    <p className="text-2xl font-extrabold tabular-nums mt-0.5">
                      {data.stats.assignedSubjects}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/15 border border-white/25 px-4 py-3">
                    <p className="text-[11px] text-white/80 font-semibold">Total Students</p>
                    <p className="text-2xl font-extrabold tabular-nums mt-0.5">
                      {data.stats.totalStudents}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/15 border border-white/25 px-4 py-3">
                    <p className="text-[11px] text-white/80 font-semibold">Present (Live)</p>
                    <p className="text-2xl font-extrabold text-[#98FFDA] tabular-nums mt-0.5">
                      {data.stats.presentInActive}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/15 border border-white/25 px-4 py-3">
                    <p className="text-[11px] text-white/80 font-semibold">Active Sessions</p>
                    <p className="text-2xl font-extrabold tabular-nums mt-0.5">
                      {data.stats.activeSessionsCount}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {error && (
              <div className="p-4 rounded-2xl bg-[#FFF2F3] border border-[#FF5364]/40 text-xs font-bold text-[#D62839]">
                {error}
              </div>
            )}

            {/* Start Attendance Launcher OR Active Session Control */}
            {!live ? (
              <section className="bg-white rounded-3xl p-6 border border-[#DCEEFF] shadow-[0_8px_24px_rgba(18,54,90,0.04)]">
                <div className="flex items-center gap-2.5 mb-5">
                  <div className="w-10 h-10 rounded-2xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-extrabold text-[#12365A]">
                      Start Live Attendance Session
                    </h2>
                    <p className="text-xs text-[#71859B]">
                      Generates a server-signed {ttlTotal}s rotating QR code + 4-digit OTP and notifies enrolled students in real time
                    </p>
                  </div>
                </div>

                {data.assignments.length === 0 ? (
                  <p className="text-sm text-[#71859B]">
                    No classes are currently assigned to your account. Contact Admin to assign subjects and sections.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                    <div className="md:col-span-5">
                      <label htmlFor="fac-assign" className="block text-xs font-bold text-[#12365A] mb-1.5">
                        Assigned Subject & Section
                      </label>
                      <select
                        id="fac-assign"
                        value={selectedAssignmentId}
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          setSelectedAssignmentId(id);
                          const found = data.assignments.find((a) => a.assignmentId === id);
                          if (found) setSelectedClassroomId(found.classroomId);
                        }}
                        className="w-full px-3.5 py-3 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-semibold text-[#12365A]"
                      >
                        {data.assignments.map((a) => (
                          <option key={a.assignmentId} value={a.assignmentId}>
                            {a.subjectCode} — {a.subjectName} ({a.sectionName} · {a.enrolledCount} students)
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedAssignment && (
                      <div className="md:col-span-3 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] px-4 py-3">
                        <p className="text-[10px] uppercase font-extrabold text-[#71859B]">Section {selectedAssignment.sectionName}</p>
                        <p className="mt-1 text-lg font-extrabold text-[#12365A]">
                          {selectedAssignment.enrolledCount} Students
                        </p>
                      </div>
                    )}

                    <div className="md:col-span-4">
                      <label htmlFor="fac-room" className="block text-xs font-bold text-[#12365A] mb-1.5">
                        Classroom (GPS Geofence)
                      </label>
                      <select
                        id="fac-room"
                        value={selectedClassroomId}
                        onChange={(e) => setSelectedClassroomId(Number(e.target.value))}
                        className="w-full px-3.5 py-3 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-semibold text-[#12365A]"
                      >
                        {data.classrooms.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name} ({c.radiusMeters}m GPS)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-3">
                      <button
                        type="button"
                        onClick={handleStartAttendance}
                        disabled={actionBusy}
                        className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] hover:from-[#0066D9] hover:to-[#0055B8] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-60"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>{actionBusy ? 'Starting...' : 'START ATTENDANCE'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Live Rotating QR + 4-Digit Backup Code + Countdown */}
                <div className="lg:col-span-5 bg-white rounded-3xl p-6 border-2 border-[#087CF0] shadow-[0_12px_30px_rgba(8,124,240,0.12)] flex flex-col items-center text-center">
                  <div className="w-full flex items-center justify-between gap-2 mb-3">
                    <span className="px-3 py-1 rounded-full bg-[#E6FAF3] text-[#0E9F6E] text-xs font-extrabold">
                      LIVE SESSION #{live.session.id}
                    </span>
                    <span className="text-xs font-bold text-[#71859B] tabular-nums">
                      {live.session.presentCount} / {live.session.totalEnrolled} Present
                    </span>
                  </div>

                  <h2 className="text-lg font-extrabold text-[#12365A]">
                    {live.session.subjectCode} — {live.session.subjectName}
                  </h2>
                  <p className="text-xs text-[#71859B] mt-0.5">
                    {live.session.sectionName} · {live.session.classroomName} ({live.session.radiusMeters}m GPS)
                  </p>

                  {/* Real QR Code Canvas */}
                  <div className="mt-4 p-3 rounded-2xl bg-[#F8FCFF] border border-[#DCEEFF]">
                    <canvas ref={qrCanvasRef} className="rounded-xl" />
                  </div>

                  {/* 4-Digit Backup Attendance Code */}
                  <div className="mt-4 w-full rounded-2xl bg-[#EAF7FF] border border-[#DCEEFF] p-3.5">
                    <p className="text-[11px] font-bold text-[#71859B] uppercase tracking-wider">
                      Four-Digit Backup Code
                    </p>
                    <p
                      data-testid="live-otp-code"
                      className="text-3xl font-mono font-extrabold tracking-[0.35em] text-[#0066D9] tabular-nums mt-1"
                    >
                      {live.session.currentOtp}
                    </p>
                  </div>

                  {/* Countdown Progress */}
                  <div className="mt-4 w-full space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[#71859B]">Auto-refreshes every {ttlTotal}s</span>
                      <span className="text-[#087CF0] tabular-nums">{secondsLeft}s remaining</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#EAF7FF] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#087CF0] to-[#19C9F4] transition-all duration-500"
                        style={{ width: `${Math.min(100, (secondsLeft / ttlTotal) * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-5 w-full grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleRotateNow}
                      disabled={actionBusy}
                      className="py-2.5 px-3 rounded-xl bg-[#EAF7FF] hover:bg-[#DCEEFF] text-[#0066D9] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate Now
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="py-2.5 px-3 rounded-xl bg-[#EAF7FF] hover:bg-[#DCEEFF] text-[#12365A] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedToken ? 'Copied Token' : 'Copy QR Token'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleStopAttendance}
                    disabled={actionBusy}
                    className="mt-3 w-full py-3 px-4 rounded-xl bg-[#FF5364] hover:bg-[#E13C4E] text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    STOP ATTENDANCE
                  </button>
                </div>

                {/* Right: Real-Time Live Attendance Roster */}
                <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_24px_rgba(18,54,90,0.04)] flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-[#12365A]">
                        Live Attendance Roster (Real-Time)
                      </h3>
                      <p className="text-xs text-[#71859B]">
                        Updates automatically when students mark attendance by QR, OTP, or GPS
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
                      <span className="px-2.5 py-1 rounded-lg bg-[#E6FAF3] text-[#0E9F6E]">
                        {live.roster.filter((r) => r.status === 'present').length} Present
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#F1F5F9] text-[#475569]">
                        {live.roster.filter((r) => r.status === 'pending').length} Pending
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#FFF0F2] text-[#D62839]">
                        {live.roster.filter((r) => r.status === 'absent').length} Absent
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto flex-1">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                          <th className="py-2.5 pr-3">Student</th>
                          <th className="py-2.5 px-2">Option</th>
                          <th className="py-2.5 px-2">GPS</th>
                          <th className="py-2.5 px-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAF7FF] text-xs">
                        {live.roster.map((row) => (
                          <tr key={row.studentId} className="hover:bg-[#F8FCFF]">
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-full bg-[#EAF7FF] text-[#087CF0] font-extrabold text-xs flex items-center justify-center shrink-0">
                                  {row.fullName.charAt(0)}
                                </div>
                                <div>
                                  <p className="font-bold text-[#12365A]">{row.fullName}</p>
                                  <p className="text-[11px] font-mono text-[#71859B]">
                                    {row.rollNumber}
                                    {row.markedAt
                                      ? ` · ${new Date(row.markedAt).toLocaleTimeString()}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-2">
                              {row.method === 'qr' ? (
                                <span className="text-[#0E9F6E] font-bold">1: QR</span>
                              ) : row.method === 'gps' ? (
                                <span className="text-[#087CF0] font-bold">2: GPS</span>
                              ) : row.method === 'otp' ? (
                                <span className="text-[#0066D9] font-bold">3: 4-Digit</span>
                              ) : row.method === 'manual' ? (
                                <span className="text-[#71859B] font-bold">Manual</span>
                              ) : (
                                <span className="text-[#71859B]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-2 tabular-nums">
                              {row.gpsVerified ? (
                                <span className="inline-flex items-center gap-1 text-[#0E9F6E] font-bold">
                                  <MapPin className="w-3 h-3" />
                                  {row.gpsDistanceMeters !== null ? `${row.gpsDistanceMeters}m` : 'OK'}
                                </span>
                              ) : row.method === 'gps' ? (
                                <span className="text-[#B45309] font-semibold">Flagged</span>
                              ) : (
                                <span className="text-[#71859B]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-extrabold capitalize ${
                                  row.status === 'present'
                                    ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                                    : row.status === 'manual_review'
                                      ? 'bg-[#FFFBEB] text-[#B45309]'
                                      : row.status === 'pending'
                                        ? 'bg-[#F1F5F9] text-[#475569]'
                                        : 'bg-[#FFF0F2] text-[#D62839]'
                                }`}
                              >
                                {row.status === 'manual_review' ? 'unconfirmed' : row.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* Assigned Timetable + Recent Sessions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)]">
                <div className="flex items-center gap-2 mb-4">
                  <Calendar className="w-5 h-5 text-[#087CF0]" />
                  <h3 className="text-base font-extrabold text-[#12365A]">Assigned Timetable</h3>
                </div>
                <div className="space-y-3">
                  {data.assignments.map((a) => (
                    <div
                      key={a.assignmentId}
                      className="p-3.5 rounded-2xl bg-[#F8FCFF] border border-[#DCEEFF] flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs font-extrabold text-[#0066D9]">
                          {a.subjectCode} · {a.subjectName}
                        </p>
                        <p className="text-xs text-[#71859B] mt-0.5">
                          {a.departmentCode} {a.sectionName} · {a.classroomName}
                        </p>
                        <p className="text-xs font-extrabold text-[#087CF0] mt-1">
                          {a.enrolledCount} students enrolled
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-bold text-[#12365A]">{a.dayOfWeek}</p>
                        <p className="text-[11px] font-mono text-[#71859B] tabular-nums">
                          {a.startTime}–{a.endTime}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)]">
                <div className="flex items-center gap-2 mb-4">
                  <Clock className="w-5 h-5 text-[#087CF0]" />
                  <h3 className="text-base font-extrabold text-[#12365A]">Recent Sessions</h3>
                </div>
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {data.recentSessions.map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-2xl bg-[#F8FCFF] border border-[#DCEEFF] flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#12365A]">
                          {s.subjectCode} · {s.sectionName}
                        </p>
                        <p className="text-[11px] text-[#71859B] tabular-nums">
                          {new Date(s.startedAt).toLocaleString()} · {s.classroomName}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="font-extrabold text-[#0E9F6E]">
                          {s.presentCount}/{s.totalEnrolled}
                        </span>
                        <p className="text-[10px] uppercase font-bold text-[#71859B]">{s.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        ) : null}
      </main>

    </div>
  );
}
