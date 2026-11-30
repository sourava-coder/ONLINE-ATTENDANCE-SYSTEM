import { useState, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  MapPin,
  QrCode,
  ScanFace,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser, UserRole } from '../shared/types';

interface LoginPortalProps {
  onLoginSuccess: (user: AuthUser) => void;
  onRoleSelect: (role: UserRole) => Promise<void>;
}

const ROLE_CONFIG: Record<
  UserRole,
  {
    label: string;
    subtitle: string;
    placeholder: string;
  }
> = {
  student: {
    label: 'Student',
    subtitle: 'View live attendance, scan classroom QR codes, verify GPS & biometrics.',
    placeholder: 'Email, Roll Number, or BPUT Reg No',
  },
  faculty: {
    label: 'Faculty',
    subtitle: 'Start rotating 30s QR & 4-digit OTP sessions and monitor live check-ins.',
    placeholder: 'Faculty Email or Faculty ID (e.g. FAC-101)',
  },
  admin: {
    label: 'Admin',
    subtitle: 'Manage accounts, academics, GPS classrooms, audited corrections & reports.',
    placeholder: 'Administrator Email',
  },
};

export function LoginPortal({ onLoginSuccess, onRoleSelect }: LoginPortalProps) {
  const [role, setRole] = useState<UserRole>('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Forgot / Reset Password modal state
  const [resetOpen, setResetOpen] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetDob, setResetDob] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const cfg = ROLE_CONFIG[role];

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);
    if (!resetIdentifier.trim() || !resetDob.trim()) {
      setResetError('Enter your registered email/ID/BPUT Reg No and Date of Birth.');
      return;
    }
    if (resetNewPw.length < 6) {
      setResetError('New password must be at least 6 characters long.');
      return;
    }
    if (resetNewPw !== resetConfirmPw) {
      setResetError('New password and confirmation do not match.');
      return;
    }
    setResetLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier: resetIdentifier.trim(),
          dob: resetDob.trim(),
          newPassword: resetNewPw,
        }),
      });
      setResetSuccess(res.message || 'Password reset successful. Sign in with your new password.');
      setIdentifier(resetIdentifier.trim());
      setPassword('');
      setResetNewPw('');
      setResetConfirmPw('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Please enter your institutional email/ID and password.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          role,
        }),
      });
      setAuthToken(data.token);
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleSelect = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
    void onRoleSelect(nextRole).catch(() => {
      setError('Portal files could not be preloaded. They will be retried after sign-in.');
    });
  };

  return (
    <div className="min-h-screen bg-[#EAF7FF] flex flex-col">
      {/* Top College Gradient Bar */}
      <header className="bg-gradient-to-r from-[#0066D9] via-[#087CF0] to-[#19C9F4] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white text-[#0066D9] flex items-center justify-center font-extrabold text-sm shadow-sm">
              BEC
            </div>
            <div>
              <h1 className="font-extrabold text-base sm:text-lg leading-tight tracking-tight">
                BEC Attendance
              </h1>
              <p className="text-[11px] text-white/85 font-medium">
                Smart College Attendance Management System
              </p>
            </div>
          </div>
          <div className="hidden md:flex items-center gap-6 text-xs font-semibold text-white/95">
            <span>BPUT Standard</span>
            <span>·</span>
            <span>80m Campus GPS Geofencing</span>
            <span>·</span>
            <span>Dynamic 30s QR + Biometrics</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Institutional Hero Card */}
        <section className="lg:col-span-6 bg-gradient-to-br from-[#087CF0] via-[#0682EE] to-[#0066D9] text-white rounded-3xl p-7 sm:p-9 shadow-[0_14px_38px_rgba(8,124,240,0.22)]">
          <p className="text-xs font-bold tracking-wider uppercase text-[#B6E9FF]">
            Institutional Portal Access
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight">
            Verified Smart Attendance for Campus & Classroom
          </h2>
          <p className="mt-3 text-sm text-white/90 leading-relaxed">
            Unified college attendance platform shared across Web and Android. Every lecture check-in is protected by server-signed 30-second QR codes, rotating 4-digit OTP backup codes, GPS classroom geofencing, and consent-based biometric verification.
          </p>

          <div className="mt-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white/14 border border-white/25 rounded-2xl p-4">
              <QrCode className="w-5 h-5 text-[#9EEBFF] mb-2" />
              <p className="text-xs font-bold">30s Rotating QR</p>
              <p className="text-[11px] text-white/80 mt-1">
                HMAC-signed tokens prevent replay & duplicate check-ins.
              </p>
            </div>
            <div className="bg-white/14 border border-white/25 rounded-2xl p-4">
              <MapPin className="w-5 h-5 text-[#9EEBFF] mb-2" />
              <p className="text-xs font-bold">80m GPS Check</p>
              <p className="text-[11px] text-white/80 mt-1">
                Server-side Haversine validation per classroom radius.
              </p>
            </div>
            <div className="bg-white/14 border border-white/25 rounded-2xl p-4">
              <ScanFace className="w-5 h-5 text-[#9EEBFF] mb-2" />
              <p className="text-xs font-bold">Instant Attendance</p>
              <p className="text-[11px] text-white/80 mt-1">
                QR requires a face match; live-session location and PIN are alternatives.
              </p>
            </div>
          </div>

          <div className="mt-7 pt-5 border-t border-white/20 flex flex-wrap items-center justify-between gap-3 text-xs text-white/90">
            <span>Public sign-up is disabled. Accounts are provisioned by Admin.</span>
          </div>
        </section>

        {/* Right Role Login Card */}
        <section className="lg:col-span-6 bg-white rounded-3xl p-6 sm:p-8 border border-[#DCEEFF] shadow-[0_12px_32px_rgba(18,54,90,0.06)]">
          <div className="flex items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-xl font-extrabold text-[#12365A]">Portal Sign In</h3>
              <p className="text-xs text-[#71859B] mt-0.5">{cfg.subtitle}</p>
            </div>
          </div>

          {/* 3 Independent Portal Selector */}
          <div
            role="tablist"
            aria-label="Select portal role"
            className="grid grid-cols-3 gap-1.5 p-1.5 bg-[#EAF7FF] rounded-2xl border border-[#DCEEFF] mb-6"
          >
            {(
              [
                { id: 'student', label: 'Student', icon: GraduationCap },
                { id: 'faculty', label: 'Faculty', icon: UserCheck },
                { id: 'admin', label: 'Admin', icon: ShieldCheck },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = role === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleRoleSelect(item.id)}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#087CF0] text-white shadow-sm'
                      : 'text-[#12365A] hover:bg-white/70'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-xs font-bold text-[#12365A] mb-1.5"
              >
                {role === 'student'
                  ? 'Student Email / Roll Number'
                  : role === 'faculty'
                    ? 'Faculty Email / Faculty ID'
                    : 'Administrator Email'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#71859B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-identifier"
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={cfg.placeholder}
                  autoComplete="username"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A] placeholder:text-[#71859B]/70 focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white transition-all"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-bold text-[#12365A]"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetIdentifier(identifier);
                    setResetError(null);
                    setResetSuccess(null);
                    setResetOpen(true);
                  }}
                  className="text-xs font-bold text-[#087CF0] hover:text-[#0066D9] cursor-pointer"
                >
                  Forgot / Reset Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#71859B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={role === 'student' ? 'Date of birth (DD-MM-YYYY)' : 'Enter your password'}
                  autoComplete="current-password"
                  className="w-full pl-10 pr-11 py-3 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm text-[#12365A] placeholder:text-[#71859B]/70 focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71859B] hover:text-[#12365A] p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {role === 'student' && (
                <p className="mt-1 text-[11px] text-[#71859B]">Use the date of birth registered by your Admin, formatted DD-MM-YYYY.</p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-[#FFF2F3] border border-[#FF5364]/40 text-xs font-semibold text-[#D62839]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] hover:from-[#0066D9] hover:to-[#0055B8] text-white font-bold text-sm shadow-[0_6px_18px_rgba(8,124,240,0.3)] transition-all disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Signing in...
                </span>
              ) : (
                `Sign in to ${cfg.label} Portal`
              )}
            </button>
          </form>

        </section>
      </main>

      {/* Self-Service Forgot / Reset Password Modal */}
      {resetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-modal-title"
          className="fixed inset-0 z-50 bg-[#0A223D]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-[26px] shadow-[0_24px_60px_rgba(8,36,72,0.3)] overflow-hidden border border-[#DCEEFF]">
            <div className="bg-gradient-to-r from-[#0077EC] via-[#087CF0] to-[#0066D9] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/18 border border-white/25 flex items-center justify-center">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="reset-password-modal-title" className="text-base font-extrabold">
                    Reset Password
                  </h3>
                  <p className="text-[11px] text-white/85">
                    Verify your institutional account &amp; Date of Birth
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                aria-label="Close reset password modal"
                className="w-8 h-8 rounded-full hover:bg-white/18 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-5 space-y-3.5">
              <div>
                <label htmlFor="reset-id" className="block text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A5F] mb-1">
                  Email / Roll Number / BPUT Reg No
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#71859B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reset-id"
                    type="text"
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder="Registered email, roll number, or registration number"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reset-dob" className="block text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A5F] mb-1">
                  Date of Birth
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-[#71859B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reset-dob"
                    type="date"
                    value={resetDob}
                    onChange={(e) => setResetDob(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reset-new-pw" className="block text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A5F] mb-1">
                    New Password
                  </label>
                  <input
                    id="reset-new-pw"
                    type="password"
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="reset-confirm-pw" className="block text-[11px] font-extrabold uppercase tracking-wider text-[#1E3A5F] mb-1">
                    Confirm Password
                  </label>
                  <input
                    id="reset-confirm-pw"
                    type="password"
                    value={resetConfirmPw}
                    onChange={(e) => setResetConfirmPw(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white"
                  />
                </div>
              </div>

              {resetError && (
                <p role="alert" className="text-xs font-semibold text-[#D62839] bg-[#FFF2F3] border border-[#FF5364]/35 px-3 py-2 rounded-xl">
                  {resetError}
                </p>
              )}

              {resetSuccess && (
                <p className="text-xs font-semibold text-[#0E9F6E] bg-[#ECFDF5] border border-[#12C98B]/35 px-3 py-2 rounded-xl flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{resetSuccess}</span>
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setResetOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#EEF4FA] hover:bg-[#DCEEFF] text-[#12365A] text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={resetLoading}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] hover:from-[#0066D9] hover:to-[#0055B8] text-white text-xs font-extrabold shadow-[0_6px_16px_rgba(8,124,240,0.3)] disabled:opacity-60 cursor-pointer"
                >
                  {resetLoading ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Resetting...
                    </span>
                  ) : (
                    'Reset Password'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
