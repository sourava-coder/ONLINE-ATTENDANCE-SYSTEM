import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FlaskConical,
  KeyRound,
  MapPin,
  Pencil,
  Radio,
  RefreshCw,
  ScanFace,
  Search,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedCsv, useRealtimePolling } from '../lib/api';
import {
  captureVideoFrame,
  extractFaceDescriptorFromVideo,
  loadFaceRecognitionModels,
} from '../lib/faceCapture';
import type {
  AttendanceLogItem,
  AuthUser,
  NotificationItem,
  StudentDashboardData,
  StudentSubjectSnapshot,
} from '../shared/types';
import { PortalHeader } from './PortalHeader';
import { AttendanceScannerModal } from './AttendanceScannerModal';
import { EditStudentProfileModal } from './EditStudentProfileModal';
import { DashboardLoadingScreen } from './DashboardLoadingScreen';

interface StudentPortalProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
}

type StudentTab = 'overview' | 'subjects' | 'logs' | 'profile';

export function StudentPortal({ user, onUserUpdated, onLogout }: StudentPortalProps) {
  const [tab, setTab] = useState<StudentTab>('overview');
  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Scanner modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerSessionId, setScannerSessionId] = useState<number | null>(null);
  const [scannerMode, setScannerMode] = useState<'qr' | 'session'>('qr');
  const [syncingAttendance, setSyncingAttendance] = useState(false);
  const promptedSessionsRef = useRef(new Set<number>());
  const pendingAttendanceSessions =
    dashboard?.activeSessions.filter((session) => !session.alreadyMarked) ?? [];

  const openScanner = (sessionId?: number | null, mode: 'qr' | 'session' = 'qr') => {
    if (dashboard) {
      const requestedSession = sessionId
        ? dashboard.activeSessions.find((session) => session.sessionId === sessionId)
        : undefined;
      if (requestedSession?.alreadyMarked) return;
      if (
        !sessionId &&
        dashboard.activeSessions.length > 0 &&
        pendingAttendanceSessions.length === 0
      ) {
        return;
      }
    }

    setScannerSessionId(sessionId ?? null);
    setScannerMode(mode);
    setScannerOpen(true);
  };

  // Subject filter state
  const [subjectSearch, setSubjectSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<'all' | 'shortage' | 'safe' | 'THEORY' | 'LAB'>('all');

  // Edit Student Profile popup modal state
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalFocusReg, setProfileModalFocusReg] = useState(false);
  const [profileModalOpenPassword, setProfileModalOpenPassword] = useState(false);

  // Profile edit & BPUT reg form state (Profile tab)
  const [editFullName, setEditFullName] = useState(user.fullName);
  const [editDob, setEditDob] = useState(user.dob || '');
  const [editGender, setEditGender] = useState(user.gender || 'Male');
  const [editPhone, setEditPhone] = useState(user.phone || '');
  const [editRegNo, setEditRegNo] = useState(user.regNumber || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);

  // Biometric Face Enrollment state
  const [consentChecked, setConsentChecked] = useState(Boolean(user.faceConsentGiven));
  const [enrollCameraOn, setEnrollCameraOn] = useState(false);
  const [enrollFacingMode, setEnrollFacingMode] = useState<'user' | 'environment'>('user');
  const [enrollMsg, setEnrollMsg] = useState<string | null>(null);
  const [enrollPreview, setEnrollPreview] = useState<string | null>(null);
  const [enrollDescriptor, setEnrollDescriptor] = useState<number[] | null>(null);
  const [enrollSaving, setEnrollSaving] = useState(false);
  const enrollVideoRef = useRef<HTMLVideoElement | null>(null);
  const enrollStreamRef = useRef<MediaStream | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [dash, logsRes, notifRes] = await Promise.all([
        apiFetch<StudentDashboardData>('/api/student/dashboard'),
        apiFetch<{ logs: AttendanceLogItem[] }>('/api/student/logs'),
        apiFetch<{ notifications: NotificationItem[] }>('/api/auth/notifications'),
      ]);
      setDashboard(dash);
      setLogs(logsRes.logs);
      setNotifications(notifRes.notifications);
      onUserUpdated(dash.profile);
      setEditFullName(dash.profile.fullName);
      setEditDob(dash.profile.dob || '');
      setEditGender(dash.profile.gender || 'Male');
      setEditPhone(dash.profile.phone || '');
      setEditRegNo(dash.profile.regNumber || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student dashboard.');
    } finally {
      setLoading(false);
    }
  }, [onUserUpdated]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open the location/PIN popup as soon as faculty starts a live class.
  useRealtimePolling(!loading, (event) => {
    if (event.type === 'session:started') {
      const sessionId = Number(event.payload.sessionId);
      if (Number.isInteger(sessionId) && sessionId > 0) {
        promptedSessionsRef.current.add(sessionId);
        openScanner(sessionId, 'session');
      }
    }
    if (event.type === 'session:started' || event.type === 'session:ended' || event.type === 'attendance:marked') {
      loadData();
    }
  }, 'student');

  useEffect(() => {
    const pendingSession = dashboard?.activeSessions.find(
      (session) => !session.alreadyMarked && !promptedSessionsRef.current.has(session.sessionId)
    );
    if (pendingSession) {
      promptedSessionsRef.current.add(pendingSession.sessionId);
      openScanner(pendingSession.sessionId, 'session');
    }
  }, [dashboard]);

  useEffect(() => {
    if (!scannerOpen || !dashboard) return;

    if (scannerMode === 'session' && scannerSessionId) {
      const session = dashboard.activeSessions.find(
        (activeSession) => activeSession.sessionId === scannerSessionId
      );
      if (session?.alreadyMarked) setScannerOpen(false);
    } else if (
      scannerMode === 'qr' &&
      dashboard.activeSessions.length > 0 &&
      pendingAttendanceSessions.length === 0
    ) {
      setScannerOpen(false);
    }
  }, [
    dashboard,
    pendingAttendanceSessions.length,
    scannerMode,
    scannerOpen,
    scannerSessionId,
  ]);

  const stopEnrollCamera = () => {
    if (enrollStreamRef.current) {
      enrollStreamRef.current.getTracks().forEach((t) => t.stop());
      enrollStreamRef.current = null;
    }
    setEnrollCameraOn(false);
  };

  useEffect(() => {
    return () => stopEnrollCamera();
  }, []);

  const startEnrollCamera = async (facingMode: 'user' | 'environment' = enrollFacingMode) => {
    setEnrollMsg(null);
    setEnrollPreview(null);
    setEnrollDescriptor(null);
    if (!window.isSecureContext) {
      setEnrollMsg('Camera requires HTTPS. Open this site using its secure HTTPS address on your phone.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setEnrollMsg('Camera is unavailable in this browser.');
      return;
    }
    stopEnrollCamera();
    setEnrollFacingMode(facingMode);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: 400, height: 300 },
        audio: false,
      });
      enrollStreamRef.current = stream;
      setEnrollCameraOn(true);
      setEnrollMsg('Loading the on-device face model. Camera images stay on this device.');
      await loadFaceRecognitionModels();
      setEnrollMsg('Face model ready. Center your face in the camera.');
      requestAnimationFrame(() => {
        if (enrollVideoRef.current) {
          enrollVideoRef.current.srcObject = stream;
          enrollVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      stopEnrollCamera();
      setEnrollMsg(
        err instanceof Error
          ? `Camera or face model unavailable: ${err.message}`
          : 'Unable to start camera or load the face model.'
      );
    }
  };

  const handleEnrollFace = async () => {
    if (!consentChecked) {
      setEnrollMsg('Please check the biometric consent box before enrolling.');
      return;
    }
    if (!enrollVideoRef.current) {
      setEnrollMsg('Start the camera first to capture your facial reference.');
      return;
    }
    try {
      const captured = await extractFaceDescriptorFromVideo(enrollVideoRef.current);
      const preview = captureVideoFrame(enrollVideoRef.current);
      if (!captured || !preview) {
        setEnrollMsg('Keep exactly one face centered in the camera and try again.');
        return;
      }
      setEnrollDescriptor(captured.descriptor);
      setEnrollPreview(preview);
      setEnrollMsg('Photo captured. Review it, then enroll or retake.');
      stopEnrollCamera();
    } catch (err) {
      setEnrollMsg(err instanceof Error ? err.message : 'Face capture failed.');
    }
  };

  const handleSaveEnrolledFace = async () => {
    if (!consentChecked) {
      setEnrollMsg('Please check the biometric consent box before enrolling.');
      return;
    }
    if (!enrollDescriptor) {
      setEnrollMsg('Capture a face photo before enrolling.');
      return;
    }
    setEnrollSaving(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/student/face/enroll', {
        method: 'POST',
        body: JSON.stringify({
          descriptor: enrollDescriptor,
          consentGiven: true,
        }),
      });
      onUserUpdated(res.user);
      setEnrollMsg('Face embedding created on this device. The raw camera image is never uploaded.');
      setEnrollPreview(null);
      setEnrollDescriptor(null);
      void loadData();
    } catch (err) {
      setEnrollMsg(err instanceof Error ? err.message : 'Face enrollment failed.');
    } finally {
      setEnrollSaving(false);
    }
  };

  const handleDeleteBiometrics = async () => {
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/student/face/enroll', {
        method: 'DELETE',
      });
      onUserUpdated(res.user);
      setConsentChecked(false);
      setEnrollMsg('Biometric facial template deleted and consent revoked.');
      setEnrollPreview(null);
      setEnrollDescriptor(null);
      void loadData();
    } catch (err) {
      setEnrollMsg(err instanceof Error ? err.message : 'Failed to delete biometric data.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editFullName,
          dob: editDob,
          gender: editGender,
          phone: editPhone,
          regNumber: editRegNo,
        }),
      });
      onUserUpdated(res.user);
      setProfileMsg('Profile updated in database.');
      loadData();
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg('Password changed successfully.');
    } catch (err) {
      setPasswordMsg(err instanceof Error ? err.message : 'Password change failed.');
    }
  };

  const handleDownloadCsv = async () => {
    try {
      await downloadAuthenticatedCsv(
        '/api/student/report.csv',
        `BEC-Attendance-${user.rollNumber || user.id}.csv`
      );
    } catch {
      setError('Failed to download attendance CSV report.');
    }
  };

  const handleSyncAttendance = async () => {
    if (syncingAttendance) return;
    setSyncingAttendance(true);
    try {
      await loadData();
    } finally {
      setSyncingAttendance(false);
    }
  };

  const handleMarkRead = async (id: number) => {
    await apiFetch(`/api/auth/notifications/${id}/read`, { method: 'PATCH' });
    loadData();
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/api/auth/notifications/read-all', { method: 'POST' });
    loadData();
  };

  const openEditProfileModal = (opts?: { focusReg?: boolean; openPassword?: boolean }) => {
    setProfileModalFocusReg(Boolean(opts?.focusReg));
    setProfileModalOpenPassword(Boolean(opts?.openPassword));
    setProfileModalOpen(true);
  };

  const firstName = (dashboard?.profile.fullName || user.fullName).split(' ')[0];
  const threshold = dashboard?.settings.min_attendance_percentage ?? 75;
  const gpsRadius = dashboard?.settings.default_gps_radius_meters ?? 80;

  const filteredSubjects = (dashboard?.subjects || []).filter((sub) => {
    if (subjectFilter === 'shortage' && sub.status !== 'shortage') return false;
    if (subjectFilter === 'safe' && sub.status !== 'safe') return false;
    if (subjectFilter === 'THEORY' && sub.subjectType !== 'THEORY') return false;
    if (subjectFilter === 'LAB' && sub.subjectType !== 'LAB') return false;
    if (subjectSearch.trim()) {
      const q = subjectSearch.toLowerCase();
      return (
        sub.subjectCode.toLowerCase().includes(q) ||
        sub.subjectName.toLowerCase().includes(q) ||
        sub.facultyName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-[#EAF7FF] pb-24 sm:pb-12">
      <PortalHeader
        user={dashboard?.profile || user}
        institutionName={dashboard?.settings.institution_name || 'BEC Attendance'}
        unreadCount={dashboard?.unreadNotifications || 0}
        notifications={notifications}
        onRefresh={loadData}
        onHome={() => setTab('overview')}
        onMarkNotificationRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
        onOpenSessionFromNotification={(sid) => openScanner(sid, 'session')}
        onLogout={onLogout}
      />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {loading && !dashboard ? (
          <DashboardLoadingScreen role="student" />
        ) : error && !dashboard ? (
          <div className="p-6 bg-white rounded-3xl border border-[#FF5364]/40 text-center">
            <p className="text-sm font-bold text-[#FF5364]">{error}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-3 px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold"
            >
              Retry
            </button>
          </div>
        ) : dashboard ? (
          <>
            {/* Live Active Attendance Banner (appears in real time when Faculty starts a class) */}
            {pendingAttendanceSessions.length > 0 && (
              <div className="bg-white rounded-2xl p-4 border-2 border-[#19C9F4] shadow-[0_8px_24px_rgba(25,201,244,0.16)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center shrink-0">
                    <Radio className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-[#087CF0]">
                      LIVE ATTENDANCE SESSION ACTIVE
                    </p>
                    <p className="text-sm font-bold text-[#12365A]">
                      {pendingAttendanceSessions[0].subjectCode} — {pendingAttendanceSessions[0].subjectName}
                    </p>
                    <p className="text-xs text-[#71859B]">
                      {pendingAttendanceSessions[0].facultyName} · {pendingAttendanceSessions[0].classroomName} ({pendingAttendanceSessions[0].radiusMeters}m GPS range)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openScanner(pendingAttendanceSessions[0].sessionId, 'session')}
                  className="px-4 py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark Attendance Now
                </button>
              </div>
            )}

            {/* TOP HERO BLUE GRADIENT CARD — Matching Uploaded Reference Screenshot */}
            <section className="rounded-3xl bg-gradient-to-br from-[#087CF0] via-[#0B87F4] to-[#0066D9] text-white p-5 sm:p-7 shadow-[0_14px_34px_rgba(8,124,240,0.24)]">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                {/* Left Identity & Status Metadata */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    <span className="px-3 py-1 rounded-full bg-white/18 border border-white/25 tracking-wide">
                      STUDENT PORTAL
                    </span>
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#12C98B]/25 border border-[#12C98B]/50 text-[#D8FFF1]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Account Verified & Active
                    </span>
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#19C9F4]/25 border border-[#19C9F4]/50 text-[#E0F9FF]">
                      <MapPin className="w-3.5 h-3.5" />
                      GPS On Track ({gpsRadius}m Campus Range)
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditProfileModal()}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/30 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit Profile
                    </button>
                  </div>

                  <div>
                    <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                      Hi, {firstName} <span aria-hidden="true">👋</span>
                    </h1>
                    <p className="text-sm text-white/90 font-medium mt-1">
                      {dashboard.profile.departmentName} · {dashboard.profile.yearLabel} ·{' '}
                      {dashboard.profile.sectionName} (Sem {dashboard.profile.semesterNumber})
                    </p>
                  </div>

                  {/* Temp ID / Registration Box */}
                  <div className="rounded-2xl bg-white/14 border border-white/25 p-3.5 max-w-md space-y-2">
                    <div className="text-xs font-mono leading-snug break-all">
                      <span className="text-white/80">
                        {dashboard.profile.regNumber ? 'BPUT Reg No: ' : 'Temp ID: '}
                      </span>
                      <span className="font-bold text-white">
                        {dashboard.profile.regNumber || dashboard.profile.email}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/90">
                      <span className="font-mono">Roll: {dashboard.profile.rollNumber}</span>
                      <span>·</span>
                      <span className="font-mono">ID: {dashboard.profile.studentCode}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {!dashboard.profile.regNumber && (
                      <button
                        type="button"
                        onClick={() => openEditProfileModal({ focusReg: true })}
                        className="px-3 py-1 rounded-lg bg-[#FFC727] hover:bg-[#F5B800] text-[#12365A] text-xs font-extrabold shadow-xs cursor-pointer"
                      >
                        + Add BPUT Reg No
                      </button>
                    )}
                    <p className="text-xs text-white/90">
                      DOB: {dashboard.profile.dob || 'Not set'} · Gender: {dashboard.profile.gender || 'Not set'} · Email: {dashboard.profile.email}
                    </p>
                  </div>
                </div>

                {/* Right Quick Attendance Action Stack (Exact Reference Card) */}
                <div className="lg:col-span-5 space-y-2.5">
                  {pendingAttendanceSessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openScanner(undefined, 'qr')}
                      className="w-full bg-white hover:bg-[#F5FBFF] text-[#12365A] rounded-2xl p-4 shadow-md flex items-center justify-center sm:justify-start gap-4 transition-transform active:scale-[0.99] cursor-pointer"
                    >
                      <div className="w-12 h-12 rounded-2xl bg-[#087CF0] text-white flex items-center justify-center shadow-sm shrink-0">
                        <Camera className="w-6 h-6" />
                      </div>
                      <div className="text-left">
                        <p className="text-[11px] font-extrabold tracking-wider text-[#087CF0]">
                          INSTANT ATTENDANCE
                        </p>
                        <p className="text-lg font-extrabold text-[#12365A] leading-tight">
                          SCAN QR CODE
                        </p>
                      </div>
                    </button>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      aria-label="Download attendance CSV report"
                      className="w-full py-3 px-4 rounded-xl bg-[#12C98B] hover:bg-[#0EB57C] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Report</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSyncAttendance()}
                      disabled={syncingAttendance}
                      aria-label="Sync attendance records"
                      aria-busy={syncingAttendance}
                      className="w-full py-3 px-4 rounded-xl bg-white/18 hover:bg-white/28 border border-white/25 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-70"
                    >
                      <RefreshCw className={`w-4 h-4 ${syncingAttendance ? 'animate-spin' : ''}`} />
                      <span>{syncingAttendance ? 'Syncing...' : 'Sync Attendance'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* MANDATORY ATTENDANCE SHORTAGE ALERT CARD (Red warning when < threshold) */}
            {!dashboard.summary.examEligible && (
              <section
                role="alert"
                className="rounded-3xl bg-[#FFF4F5] border-2 border-[#FF5364]/45 p-5 shadow-[0_6px_20px_rgba(255,83,100,0.08)]"
              >
                <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                  <div className="w-11 h-11 rounded-2xl bg-[#FFE3E6] text-[#FF5364] flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-base sm:text-lg font-extrabold text-[#A81424] leading-snug">
                        Mandatory Attendance Shortage Alert (&lt;{threshold}%)
                      </h2>
                      <span className="px-3 py-1 rounded-xl bg-[#FFE3E6] text-[#D62839] text-xs font-extrabold tabular-nums shrink-0">
                        {dashboard.summary.overallPercentage}% Current
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs sm:text-sm text-[#B82030] leading-relaxed">
                      Your cumulative attendance is currently{' '}
                      <strong className="tabular-nums">{dashboard.summary.overallPercentage}%</strong>, below the required{' '}
                      <strong className="tabular-nums">
                        {threshold}% {dashboard.settings.university_standard.split(' ')[0]} exam eligibility threshold
                      </strong>
                      . Please scan QR codes in every ongoing lecture or contact the administrator if you have medical exemptions.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* SEGMENTED NAVIGATION BAR (Overview / Subjects / Logs / Profile) */}
            <nav
              aria-label="Student portal sections"
              className="bg-white rounded-2xl p-1.5 border border-[#DCEEFF] shadow-[0_4px_14px_rgba(18,54,90,0.04)] flex items-center gap-1 overflow-x-auto"
            >
              {(
                [
                  { id: 'overview', label: 'Overview', icon: BarChart3 },
                  {
                    id: 'subjects',
                    label: `Subjects (${dashboard.summary.totalSubjects})`,
                    icon: BookOpen,
                  },
                  { id: 'logs', label: `Logs (${dashboard.recentLogsCount})`, icon: Clock },
                  { id: 'profile', label: 'Profile', icon: User },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex-1 min-w-[100px] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                      active
                        ? 'bg-[#087CF0] text-white shadow-sm'
                        : 'text-[#12365A] hover:bg-[#EAF7FF]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* ==================== TAB 1: OVERVIEW ==================== */}
            {tab === 'overview' && (
              <div className="space-y-5">
                {/* 3 KPI Stat Cards matching the uploaded screenshot */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Card 1: TOTAL ATTENDANCE */}
                  <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold tracking-wider text-[#71859B]">
                        TOTAL ATTENDANCE
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center">
                        <Award className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="mt-3 flex items-baseline gap-2.5">
                      <span
                        className={`text-4xl font-extrabold tabular-nums ${
                          dashboard.summary.examEligible ? 'text-[#12C98B]' : 'text-[#FF5364]'
                        }`}
                      >
                        {dashboard.summary.overallPercentage}%
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                          dashboard.summary.examEligible
                            ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                            : 'bg-[#FFF0F2] text-[#FF5364]'
                        }`}
                      >
                        {dashboard.summary.examEligible ? `≥ ${threshold}%` : `Below ${threshold}%`}
                      </span>
                    </div>
                    <div className="mt-4">
                      <div className="w-full h-2.5 rounded-full bg-[#EAF2FA] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            dashboard.summary.examEligible ? 'bg-[#12C98B]' : 'bg-[#FF5364]'
                          }`}
                          style={{ width: `${Math.max(dashboard.summary.overallPercentage, 3)}%` }}
                        />
                      </div>
                      <p className="mt-3 text-xs text-[#71859B]">
                        Exam Status:{' '}
                        <strong className="text-[#12365A]">
                          {dashboard.summary.examEligible
                            ? 'Eligible for Exams'
                            : 'Ineligible for Exams'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Card 2: LECTURES ATTENDED */}
                  <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold tracking-wider text-[#71859B]">
                        LECTURES ATTENDED
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-[#E6FAF3] text-[#12C98B] flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="mt-3">
                      <div className="flex items-baseline gap-1.5 tabular-nums">
                        <span className="text-4xl font-extrabold text-[#12365A]">
                          {dashboard.summary.totalAttended}
                        </span>
                        <span className="text-lg font-semibold text-[#71859B]">
                          / {dashboard.summary.totalConducted} classes
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-[#71859B]">
                        Across all {dashboard.summary.totalSubjects} subjects in{' '}
                        {dashboard.profile.semesterName}.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-[#EAF7FF] flex items-center justify-between text-xs">
                      <span className="text-[#71859B] tabular-nums">
                        Missed:{' '}
                        <strong className="text-[#12365A]">
                          {dashboard.summary.totalMissed} classes
                        </strong>
                      </span>
                      <span className="font-mono font-bold text-[#087CF0]">
                        {dashboard.settings.university_standard}
                      </span>
                    </div>
                  </div>

                  {/* Card 3: SUBJECT HEALTH */}
                  <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold tracking-wider text-[#71859B]">
                        SUBJECT HEALTH
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center">
                        <BarChart3 className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-[#E8FBF3] border border-[#12C98B]/25 py-3.5 px-2 text-center">
                        <p className="text-2xl font-extrabold text-[#0E9F6E] tabular-nums">
                          {dashboard.summary.safeSubjects}
                        </p>
                        <p className="text-[10px] font-extrabold text-[#0E9F6E] mt-0.5">
                          SAFE (≥{threshold}%)
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#FFF0F2] border border-[#FF5364]/25 py-3.5 px-2 text-center">
                        <p className="text-2xl font-extrabold text-[#D62839] tabular-nums">
                          {dashboard.summary.shortageSubjects}
                        </p>
                        <p className="text-[10px] font-extrabold text-[#D62839] mt-0.5">
                          SHORTAGE (&lt;{threshold}%)
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-[#71859B]">
                      {dashboard.summary.shortageSubjects} subject(s) require attendance
                    </p>
                  </div>
                </div>

                {/* ENROLLED SUBJECTS SNAPSHOT */}
                <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_24px_rgba(18,54,90,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                    <div>
                      <h2 className="text-lg sm:text-xl font-extrabold text-[#12365A]">
                        Enrolled Subjects Snapshot
                      </h2>
                      <p className="text-xs text-[#71859B] mt-0.5">
                        Fast preview of your subjects & attendance percentage
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('subjects')}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#087CF0] hover:text-[#0066D9] cursor-pointer"
                    >
                      <span>View Detailed Breakdown</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {dashboard.subjects.map((sub) => (
                      <SubjectAttendanceCard key={sub.subjectId} subject={sub} />
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* ==================== TAB 2: SUBJECTS DETAILED BREAKDOWN ==================== */}
            {tab === 'subjects' && (
              <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_24px_rgba(18,54,90,0.04)] space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#12365A]">
                      Subject-Wise Attendance Breakdown
                    </h2>
                    <p className="text-xs text-[#71859B]">
                      Minimum eligibility threshold: {threshold}% · All counts calculated live from database
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-[#71859B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={subjectSearch}
                      onChange={(e) => setSubjectSearch(e.target.value)}
                      placeholder="Search code, subject, faculty..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All Subjects' },
                      { id: 'shortage', label: `Shortage (<${threshold}%)` },
                      { id: 'safe', label: `Safe (≥${threshold}%)` },
                      { id: 'THEORY', label: 'Theory' },
                      { id: 'LAB', label: 'Lab' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSubjectFilter(f.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        subjectFilter === f.id
                          ? 'bg-[#087CF0] text-white'
                          : 'bg-[#EAF7FF] text-[#12365A] hover:bg-[#DCEEFF]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {filteredSubjects.length === 0 ? (
                  <p className="text-center py-8 text-xs text-[#71859B]">
                    No subjects match your current filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredSubjects.map((sub) => (
                      <SubjectAttendanceCard key={sub.subjectId} subject={sub} showRecoveryHint threshold={threshold} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* ==================== TAB 3: ATTENDANCE LOGS ==================== */}
            {tab === 'logs' && (
              <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_24px_rgba(18,54,90,0.04)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#12365A]">
                      Verified Attendance Logs
                    </h2>
                    <p className="text-xs text-[#71859B]">
                      Complete history of your QR, 4-digit OTP, GPS, and Face verification records
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>

                {logs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#71859B]">
                    No attendance logs recorded yet. Scan a classroom QR code during a live lecture to mark attendance.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                          <th className="py-3 pr-3">Subject</th>
                          <th className="py-3 px-3">Date & Time</th>
                          <th className="py-3 px-3">Method</th>
                          <th className="py-3 px-3">GPS Check</th>
                          <th className="py-3 px-3">Face Score</th>
                          <th className="py-3 pl-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAF7FF] text-xs">
                        {logs.map((log) => (
                          <tr key={log.id} className="hover:bg-[#F8FCFF]">
                            <td className="py-3 pr-3">
                              <p className="font-bold text-[#12365A]">
                                {log.subjectCode} · {log.subjectName}
                              </p>
                              <p className="text-[11px] text-[#71859B]">
                                {log.facultyName} · {log.classroomName}
                              </p>
                            </td>
                            <td className="py-3 px-3 tabular-nums text-[#12365A] whitespace-nowrap">
                              {new Date(log.markedAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-3 font-semibold uppercase text-[#0066D9]">
                              {log.method}
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              {log.gpsVerified ? (
                                <span className="text-[#0E9F6E] font-bold">
                                  Verified{log.gpsDistanceMeters !== null ? ` (${log.gpsDistanceMeters}m)` : ''}
                                </span>
                              ) : (
                                <span className="text-[#71859B] font-semibold">
                                  {log.method === 'gps' ? 'Unverified' : 'Not used'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              {log.faceVerified ? (
                                <span className="text-[#0E9F6E] font-bold">
                                  {log.faceConfidence !== null ? `${log.faceConfidence}%` : 'Verified'}
                                </span>
                              ) : (
                                <span className="text-[#71859B] font-semibold">
                                  {log.status === 'manual_review'
                                    ? log.faceConfidence !== null
                                      ? `${log.faceConfidence}% (Review)`
                                      : 'Review'
                                    : 'Not required'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <span
                                className={`inline-block px-2.5 py-1 rounded-lg text-[11px] font-extrabold capitalize ${
                                  log.status === 'present'
                                    ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                                    : log.status === 'manual_review'
                                      ? 'bg-[#FFFBEB] text-[#B45309]'
                                      : 'bg-[#FFF0F2] text-[#D62839]'
                                }`}
                              >
                                {log.status.replace('_', ' ')}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* ==================== TAB 4: PROFILE, BIOMETRICS & SECURITY ==================== */}
            {tab === 'profile' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Edit Profile & BPUT Registration Number */}
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] space-y-4"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center">
                        <User className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-extrabold text-[#12365A]">Student Profile</h2>
                        <p className="text-xs text-[#71859B]">Update your registration &amp; contact details</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditProfileModal()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EAF7FF] hover:bg-[#DCEEFF] text-[#087CF0] text-xs font-extrabold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Quick Edit Popup
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="sm:col-span-2">
                      <label htmlFor="prof-name" className="block text-xs font-bold text-[#12365A] mb-1">
                        Full Name
                      </label>
                      <input
                        id="prof-name"
                        type="text"
                        value={editFullName}
                        onChange={(e) => setEditFullName(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A]"
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-dob" className="block text-xs font-bold text-[#12365A] mb-1">
                        Date of Birth
                      </label>
                      <input
                        id="prof-dob"
                        type="date"
                        value={editDob}
                        onChange={(e) => setEditDob(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A]"
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-gender" className="block text-xs font-bold text-[#12365A] mb-1">
                        Gender
                      </label>
                      <select
                        id="prof-gender"
                        value={editGender}
                        onChange={(e) => setEditGender(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A]"
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                        <option value="Prefer not to say">Prefer not to say</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="prof-reg" className="block text-xs font-bold text-[#12365A] mb-1">
                        BPUT Registration Number
                      </label>
                      <input
                        id="prof-reg"
                        type="text"
                        value={editRegNo}
                        onChange={(e) => setEditRegNo(e.target.value.toUpperCase())}
                        placeholder="E.G. 2401297001"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-mono text-[#12365A]"
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-phone" className="block text-xs font-bold text-[#12365A] mb-1">
                        Phone Number
                      </label>
                      <input
                        id="prof-phone"
                        type="text"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A]"
                      />
                    </div>
                  </div>

                  {profileMsg && (
                    <p className="text-xs font-bold text-[#0E9F6E] bg-[#ECFDF5] px-3 py-2 rounded-xl">
                      {profileMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="w-full py-3 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold cursor-pointer"
                  >
                    {profileSaving ? 'Saving...' : 'Save Profile Changes'}
                  </button>
                </form>

                {/* Biometric Face Enrollment & Privacy Controls + Password */}
                <div className="space-y-5">
                  <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[#EAF7FF] text-[#087CF0] flex items-center justify-center">
                          <ScanFace className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-base font-extrabold text-[#12365A]">
                            Biometric Face Enrollment
                          </h2>
                          <p className="text-xs text-[#71859B]">
                            Used for QR attendance face matching · Images stay on this device
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                          dashboard.profile.faceEnrolled
                            ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                            : 'bg-[#FFFBEB] text-[#B45309]'
                        }`}
                      >
                        {dashboard.profile.faceEnrolled ? 'Enrolled' : 'Not Enrolled'}
                      </span>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-[#12365A] bg-[#F4FAFF] p-3 rounded-xl border border-[#DCEEFF] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                        className="mt-0.5 rounded border-[#DCEEFF]"
                      />
                      <span>
                        I consent to storing my mathematical facial descriptor template strictly for classroom attendance verification. I understand I may delete this template at any time.
                      </span>
                    </label>

                    {enrollCameraOn && (
                      <div className="rounded-2xl overflow-hidden border-2 border-[#087CF0] bg-[#12365A]">
                        <video ref={enrollVideoRef} playsInline muted className="w-full h-48 object-cover" />
                      </div>
                    )}
                    {enrollPreview && (
                      <div className="rounded-2xl overflow-hidden border-2 border-[#12C98B] bg-[#12365A]">
                        <img
                          src={enrollPreview}
                          alt="Captured face enrollment photo preview"
                          className={`w-full h-48 object-cover ${enrollFacingMode === 'user' ? '-scale-x-100' : ''}`}
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {!enrollCameraOn && !enrollPreview ? (
                        <button
                          type="button"
                          onClick={() => void startEnrollCamera()}
                          className="px-4 py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-bold cursor-pointer"
                        >
                          Open Camera for Enrollment
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              startEnrollCamera(enrollFacingMode === 'user' ? 'environment' : 'user')
                            }
                            className="px-4 py-2.5 rounded-xl bg-[#EAF7FF] text-[#12365A] text-xs font-bold cursor-pointer"
                          >
                            Switch to {enrollFacingMode === 'user' ? 'rear' : 'front'} camera
                          </button>
                          <button
                            type="button"
                            onClick={handleEnrollFace}
                            className="px-4 py-2.5 rounded-xl bg-[#12C98B] hover:bg-[#0EB57C] text-white text-xs font-bold cursor-pointer"
                          >
                            Capture Photo
                          </button>
                          <button
                            type="button"
                            onClick={stopEnrollCamera}
                            className="px-4 py-2.5 rounded-xl bg-[#EAF7FF] text-[#12365A] text-xs font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {enrollPreview && (
                        <>
                          <button
                            type="button"
                            onClick={() => void startEnrollCamera(enrollFacingMode)}
                            className="px-4 py-2.5 rounded-xl bg-[#EAF7FF] text-[#12365A] text-xs font-bold cursor-pointer"
                          >
                            Retake Photo
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEnrolledFace()}
                            disabled={enrollSaving || !consentChecked}
                            className="px-4 py-2.5 rounded-xl bg-[#12C98B] hover:bg-[#0EB57C] text-white text-xs font-bold cursor-pointer disabled:cursor-wait disabled:opacity-60"
                          >
                            {enrollSaving ? 'Enrolling...' : 'Enroll Face'}
                          </button>
                        </>
                      )}

                      {dashboard.profile.faceEnrolled && (
                        <button
                          type="button"
                          onClick={handleDeleteBiometrics}
                          className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-[#FFF0F2] hover:bg-[#FFE3E6] text-[#D62839] text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Biometric Data
                        </button>
                      )}
                    </div>

                    {enrollMsg && (
                      <p className="text-xs font-semibold text-[#0066D9]">{enrollMsg}</p>
                    )}
                  </div>

                  {/* Change Password */}
                  <form
                    onSubmit={handleChangePassword}
                    className="bg-white rounded-3xl p-5 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#087CF0]" />
                      <h3 className="text-sm font-extrabold text-[#12365A]">Change Password</h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Current password"
                        aria-label="Current password"
                        className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                      />
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 6 chars)"
                        aria-label="New password"
                        className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                      />
                    </div>
                    {passwordMsg && <p className="text-xs font-semibold text-[#0066D9]">{passwordMsg}</p>}
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-[#12365A] hover:bg-[#0066D9] text-white text-xs font-bold cursor-pointer"
                    >
                      Update Password
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* PROMINENT BOTTOM BLUE CTA BUTTON (Matching Uploaded Screenshot) */}
      {pendingAttendanceSessions.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 p-3 bg-white/95 backdrop-blur-md border-t border-[#DCEEFF] sm:hidden no-print">
          <button
            type="button"
            onClick={() => openScanner(undefined, 'qr')}
            className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(8,124,240,0.35)]"
          >
            <Camera className="w-5 h-5" />
            <span>SCAN ATTENDANCE QR</span>
          </button>
        </div>
      )}

      {/* Live QR/OTP + GPS attendance modal */}
      <AttendanceScannerModal
        open={scannerOpen}
        mode={scannerMode}
        activeSessions={dashboard?.activeSessions || []}
        initialSessionId={scannerSessionId}
        faceEnrolled={dashboard?.profile.faceEnrolled ?? user.faceEnrolled ?? false}
        faceConsentGiven={dashboard?.profile.faceConsentGiven ?? user.faceConsentGiven ?? false}
        gpsRadiusDefault={gpsRadius}
        onClose={() => setScannerOpen(false)}
        onSuccess={(markedSessionId) => {
          setScannerOpen(false);
          if (markedSessionId) {
            setDashboard((current) =>
              current
                ? {
                    ...current,
                    activeSessions: current.activeSessions.map((session) =>
                      session.sessionId === markedSessionId
                        ? { ...session, alreadyMarked: true }
                        : session
                    ),
                  }
                : current
            );
          }
          void loadData();
        }}
        onRequestEnroll={() => setTab('profile')}
      />

      {/* Edit Student Profile & Password Reset Popup */}
      <EditStudentProfileModal
        open={profileModalOpen}
        user={dashboard?.profile || user}
        initialFocusReg={profileModalFocusReg}
        initialOpenPassword={profileModalOpenPassword}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(updatedUser) => {
          onUserUpdated(updatedUser);
          loadData();
        }}
      />
    </div>
  );
}

function SubjectAttendanceCard({
  subject,
  showRecoveryHint = false,
  threshold = 75,
}: {
  subject: StudentSubjectSnapshot;
  showRecoveryHint?: boolean;
  threshold?: number;
}) {
  const isSafe = subject.status === 'safe';
  // Calculate how many consecutive classes needed to reach threshold
  const classesNeeded =
    !isSafe && threshold < 100
      ? Math.max(
          0,
          Math.ceil((threshold * subject.conducted - 100 * subject.attended) / (100 - threshold))
        )
      : 0;

  return (
    <article
      className={`rounded-2xl p-4 border transition-colors ${
        isSafe
          ? 'bg-[#F3FCF8] border-[#B9F0DA]'
          : 'bg-[#FFF8F8] border-[#FFD6DC]'
      }`}
    >
      {/* Top row: Subject code + Type + Percentage */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-extrabold">
          <span className="px-2 py-0.5 rounded-md bg-[#EAF4FF] text-[#0066D9] font-mono">
            {subject.subjectCode}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${
              subject.subjectType === 'LAB'
                ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                : 'bg-[#EEF5FF] text-[#087CF0]'
            }`}
          >
            {subject.subjectType === 'LAB' ? (
              <FlaskConical className="w-3 h-3" />
            ) : (
              <BookOpen className="w-3 h-3" />
            )}
            {subject.subjectType}
          </span>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold tabular-nums ${
            isSafe ? 'bg-[#DFF8EE] text-[#0E9F6E]' : 'bg-[#FFE5E9] text-[#D62839]'
          }`}
        >
          {subject.percentage}%
        </span>
      </div>

      {/* Subject Name */}
      <h3 className="mt-2 text-sm sm:text-base font-extrabold text-[#12365A] leading-snug truncate">
        {subject.subjectName}
      </h3>

      {/* Inner White Metrics Bar (Exact screenshot detail) */}
      <div className="mt-3 rounded-xl bg-white border border-[#EAF2FA] px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums">
        <span className="text-[#71859B]">
          Attended:{' '}
          <strong className={isSafe ? 'text-[#0E9F6E]' : 'text-[#D62839]'}>
            {subject.attended}
          </strong>{' '}
          / Teacher Taken: <strong className="text-[#12365A]">{subject.conducted}</strong>
        </span>
        <span
          className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
            isSafe ? 'bg-[#E6FAF3] text-[#0E9F6E]' : 'bg-[#FFF0F2] text-[#D62839]'
          }`}
        >
          {subject.attended} / {subject.conducted}
        </span>
      </div>

      {/* Progress Bar */}
      <div className="mt-3 w-full h-1.5 rounded-full bg-[#E5EEF7] overflow-hidden">
        <div
          className={`h-full rounded-full ${isSafe ? 'bg-[#12C98B]' : 'bg-[#FF5364]'}`}
          style={{ width: `${subject.percentage}%` }}
        />
      </div>

      {/* Footer: Missed lectures & Faculty name */}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[#71859B]">
        <span className="tabular-nums">{subject.missed} lecture(s) missed</span>
        <span className="truncate font-medium">Faculty: {subject.facultyName}</span>
      </div>

      {showRecoveryHint && !isSafe && classesNeeded > 0 && (
        <p className="mt-2 pt-2 border-t border-[#FFD6DC]/60 text-[11px] font-semibold text-[#B82030]">
          Attend the next <strong className="tabular-nums">{classesNeeded}</strong> consecutive lecture(s) to reach {threshold}%.
        </p>
      )}
    </article>
  );
}
