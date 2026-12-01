import { useState, type FormEvent } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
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
    placeholder: string;
  }
> = {
  student: {
    placeholder: 'Email, Roll Number, or BPUT Reg No',
  },
  faculty: {
    placeholder: 'Faculty Email or Faculty ID (e.g. FAC-101)',
  },
  admin: {
    placeholder: 'Administrator Email',
  },
};

const ROLE_ORDER: UserRole[] = ['student', 'faculty', 'admin'];
const ROLE_FLIP_TRANSITION = {
  duration: 0.35,
  ease: [0.4, 0, 0.2, 1] as const,
};
const LOGIN_FORM_VARIANTS = {
  enter: (direction: number) => ({
    opacity: 0,
    rotateY: direction * -90,
    scale: 0.96,
    transition: ROLE_FLIP_TRANSITION,
  }),
  center: {
    opacity: 1,
    scale: 1,
    rotateY: 0,
    transition: ROLE_FLIP_TRANSITION,
  },
  exit: (direction: number) => ({
    opacity: 0,
    rotateY: direction * 90,
    scale: 0.96,
    transition: ROLE_FLIP_TRANSITION,
  }),
};

export function LoginPortal({ onLoginSuccess, onRoleSelect }: LoginPortalProps) {
  const [role, setRole] = useState<UserRole>('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flipDirection, setFlipDirection] = useState(1);

  const cfg = ROLE_CONFIG[role];
  const roleIndex = ROLE_ORDER.indexOf(role);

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
    if (nextRole === role) return;
    setFlipDirection(ROLE_ORDER.indexOf(nextRole) > roleIndex ? 1 : -1);
    setRole(nextRole);
    setError(null);
    void onRoleSelect(nextRole).catch(() => {
      setError('Portal files could not be preloaded. They will be retried after sign-in.');
    });
  };

  return (
    <div className="min-h-screen bg-[#EAF7FF] flex flex-col">
      <header className="bg-gradient-to-r from-[#0066D9] via-[#087CF0] to-[#19C9F4] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white text-[#0066D9] flex items-center justify-center font-extrabold text-sm shadow-sm">
              CAS
            </div>
            <div>
              <h1 className="font-extrabold text-base sm:text-lg leading-tight tracking-tight">
                College Attendance System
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
            <span>Dynamic 30s QR + GPS + PIN</span>
          </div>
        </div>
      </header>

      <main className="flex-1 bg-[#EAF7FF] flex items-center justify-center px-4 py-8">
        <section
          className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 border border-[#DCEEFF] shadow-[0_12px_32px_rgba(18,54,90,0.1)]"
        >
          <h2 className="text-center text-2xl font-extrabold text-[#12365A] mb-6">Login</h2>

          <div
            role="tablist"
            aria-label="Select portal role"
            className="grid grid-cols-3 gap-1.5 p-1.5 bg-[#EAF7FF] rounded-2xl border border-[#DCEEFF] mb-6"
          >
            {ROLE_ORDER.map((item) => {
              const active = role === item;
              const label = item === 'admin'
                ? 'Admin'
                : item.charAt(0).toUpperCase() + item.slice(1);
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleRoleSelect(item)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#087CF0] text-white shadow-sm'
                      : 'text-[#12365A] hover:bg-white/70'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid min-h-[14rem] [perspective:1200px] [transform-style:preserve-3d]">
            <MotionConfig reducedMotion="user">
              <AnimatePresence initial={false} custom={flipDirection} mode="wait">
                <motion.form
                  key={role}
                  custom={flipDirection}
                  variants={LOGIN_FORM_VARIANTS}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  style={{ backfaceVisibility: 'hidden', transformStyle: 'preserve-3d' }}
                  onSubmit={handleSubmit}
                  className="col-start-1 row-start-1 space-y-4"
                >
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
              <label
                htmlFor="login-password"
                className="block text-xs font-bold text-[#12365A] mb-1.5"
              >
                Password
              </label>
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
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71859B] hover:text-[#12365A] p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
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
                'Login'
              )}
            </button>
                </motion.form>
              </AnimatePresence>
            </MotionConfig>
          </div>
        </section>
      </main>
    </div>
  );
}
