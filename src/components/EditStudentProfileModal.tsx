import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  UserCog,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser } from '../shared/types';

interface EditStudentProfileModalProps {
  open: boolean;
  user: AuthUser;
  initialFocusReg?: boolean;
  initialOpenPassword?: boolean;
  onClose: () => void;
  onUpdated: (updatedUser: AuthUser) => void;
}

function toIsoDateValue(raw?: string | null): string {
  if (!raw) return '';
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoLoose = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (isoLoose) {
    return `${isoLoose[1]}-${isoLoose[2].padStart(2, '0')}-${isoLoose[3].padStart(2, '0')}`;
  }
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    if (b > 12 && a <= 12) {
      return `${slash[3]}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    }
    return `${slash[3]}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
  }
  return '';
}

function formatShortSection(sectionName?: string): string {
  if (!sectionName) return 'Sec A';
  return sectionName.replace(/^Section\s+/i, 'Sec ');
}

export function EditStudentProfileModal({
  open,
  user,
  initialFocusReg = false,
  initialOpenPassword = false,
  onClose,
  onUpdated,
}: EditStudentProfileModalProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [dob, setDob] = useState(toIsoDateValue(user.dob));
  const [gender, setGender] = useState(user.gender || 'Male');
  const [regNumber, setRegNumber] = useState(user.regNumber || '');
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Integrated Password Reset / Change section
  const [showPasswordSection, setShowPasswordSection] = useState(initialOpenPassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(user.fullName);
    setDob(toIsoDateValue(user.dob));
    setGender(user.gender || 'Male');
    setRegNumber(user.regNumber || '');
    setProfileError(null);
    setProfileSuccess(null);
    setShowPasswordSection(initialOpenPassword);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwError(null);
    setPwSuccess(null);
  }, [open, user, initialOpenPassword]);

  if (!open) return null;

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    if (fullName.trim().length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: fullName.trim(),
          dob: dob.trim(),
          gender,
          regNumber: regNumber.trim(),
        }),
      });
      onUpdated(res.user);
      setProfileSuccess('Profile changes saved successfully.');
      setTimeout(() => {
        onClose();
      }, 650);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Enter your current password to verify your identity.');
      return;
    }
    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirm password do not match.');
      return;
    }

    setPwSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSuccess('Password updated successfully! Use your new password on your next login.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Password update failed.');
    } finally {
      setPwSaving(false);
    }
  };

  const deptCode = user.departmentCode || 'CSE';
  const yearLabel = user.yearLabel || '1st Year';
  const shortSec = formatShortSection(user.sectionName);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-student-profile-title"
      className="fixed inset-0 z-50 bg-[#0A223D]/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[460px] bg-white rounded-[28px] shadow-[0_24px_60px_rgba(8,36,72,0.32)] overflow-hidden my-auto border border-[#DCEEFF]">
        {/* Blue Header Matching Uploaded Reference Screenshot */}
        <div className="bg-gradient-to-r from-[#0077EC] via-[#087CF0] to-[#0066D9] px-5 py-4 sm:px-6 sm:py-5 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/18 border border-white/25 flex items-center justify-center shrink-0">
              <UserCog className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2
                id="edit-student-profile-title"
                className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight"
              >
                Edit Student Profile
              </h2>
              <p className="text-xs text-white/85 font-medium mt-0.5">
                Update personal details &amp; contact
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile modal"
            className="w-9 h-9 rounded-full hover:bg-white/18 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Full Name */}
          <div>
            <label
              htmlFor="modal-full-name"
              className="block text-[11px] font-extrabold tracking-wider uppercase text-[#1E3A5F] mb-1.5"
            >
              Full Name
            </label>
            <input
              id="modal-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              className="w-full px-4 py-3 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm font-medium text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white transition-all"
            />
          </div>

          {/* Date of Birth + Gender */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="modal-dob"
                className="block text-[11px] font-extrabold tracking-wider uppercase text-[#1E3A5F] mb-1.5"
              >
                Date of Birth
              </label>
              <input
                id="modal-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm font-medium text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white transition-all"
              />
            </div>

            <div>
              <label
                htmlFor="modal-gender"
                className="block text-[11px] font-extrabold tracking-wider uppercase text-[#1E3A5F] mb-1.5"
              >
                Gender
              </label>
              <select
                id="modal-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl border border-[#DCEEFF] bg-[#F4F8FC] text-sm font-medium text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0] focus:bg-white transition-all"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </div>
          </div>

          {/* Highlighted BPUT / University Registration Number Box */}
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <label
                htmlFor="modal-reg-number"
                className="text-xs font-extrabold tracking-wide uppercase text-[#451A03] leading-snug"
              >
                BPUT / University Registration Number
              </label>
              <span className="px-2.5 py-1 rounded-lg bg-[#FEF08A] text-[#92400E] text-[11px] font-extrabold leading-tight shrink-0">
                Permanent ID
              </span>
            </div>

            <input
              id="modal-reg-number"
              type="text"
              autoFocus={initialFocusReg}
              value={regNumber}
              onChange={(e) => setRegNumber(e.target.value.toUpperCase())}
              placeholder="E.G. 2401297001"
              className="w-full px-4 py-3 rounded-xl border-2 border-[#FACC15] bg-white text-sm font-mono font-bold tracking-wider text-[#12365A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />

            <p className="text-[11px] font-medium text-[#92400E] leading-relaxed">
              Update this once college issues your permanent registration number. You can log in using it.
            </p>
          </div>

          {/* Read-only Institutional Temp ID & Roster Box */}
          <div className="rounded-2xl bg-[#F4F8FC] border border-[#DCEEFF] p-4 font-mono text-xs text-[#2B4360] leading-relaxed">
            <p className="font-semibold">Institutional Temp ID:</p>
            <p className="break-all text-[#12365A] font-bold">{user.email}</p>
            <p className="mt-0.5 text-[#3B5574]">
              Roster: {deptCode} • {yearLabel} • {shortSec}
            </p>
          </div>

          {/* Integrated Password Reset / Change Option */}
          <div className="rounded-2xl border border-[#DCEEFF] bg-[#F8FCFF] overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setShowPasswordSection((prev) => !prev);
                setPwError(null);
                setPwSuccess(null);
              }}
              aria-expanded={showPasswordSection}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#EAF7FF] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0066D9]">
                <KeyRound className="w-4 h-4 text-[#087CF0]" />
                Reset / Change Password
              </span>
              {showPasswordSection ? (
                <ChevronUp className="w-4 h-4 text-[#71859B]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#71859B]" />
              )}
            </button>

            {showPasswordSection && (
              <div className="px-4 pb-4 pt-2 border-t border-[#DCEEFF] space-y-3 bg-white">
                <div>
                  <label
                    htmlFor="modal-current-pw"
                    className="block text-[11px] font-bold text-[#12365A] mb-1"
                  >
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="modal-current-pw"
                      type={showCurrentPw ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      autoComplete="current-password"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71859B] hover:text-[#12365A] p-1"
                    >
                      {showCurrentPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="modal-new-pw"
                      className="block text-[11px] font-bold text-[#12365A] mb-1"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="modal-new-pw"
                        type={showNewPw ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        autoComplete="new-password"
                        className="w-full pl-3.5 pr-9 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw((v) => !v)}
                        aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#71859B] hover:text-[#12365A] p-1"
                      >
                        {showNewPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="modal-confirm-pw"
                      className="block text-[11px] font-bold text-[#12365A] mb-1"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="modal-confirm-pw"
                      type={showNewPw ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A] focus:outline-none focus:ring-2 focus:ring-[#087CF0]"
                    />
                  </div>
                </div>

                {pwError && (
                  <p role="alert" className="text-xs font-semibold text-[#D62839] bg-[#FFF2F3] border border-[#FF5364]/35 px-3 py-2 rounded-xl">
                    {pwError}
                  </p>
                )}

                {pwSuccess && (
                  <p className="text-xs font-semibold text-[#0E9F6E] bg-[#ECFDF5] border border-[#12C98B]/35 px-3 py-2 rounded-xl flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{pwSuccess}</span>
                  </p>
                )}

                <button
                  type="button"
                  onClick={handlePasswordReset}
                  disabled={pwSaving}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0066D9] hover:bg-[#0055B8] text-white text-xs font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {pwSaving ? 'Updating Password...' : 'Update / Reset Password'}
                </button>
              </div>
            )}
          </div>

          {profileError && (
            <p
              role="alert"
              className="text-xs font-semibold text-[#D62839] bg-[#FFF2F3] border border-[#FF5364]/35 px-3.5 py-2.5 rounded-xl"
            >
              {profileError}
            </p>
          )}

          {profileSuccess && (
            <p className="text-xs font-semibold text-[#0E9F6E] bg-[#ECFDF5] border border-[#12C98B]/35 px-3.5 py-2.5 rounded-xl flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileSuccess}</span>
            </p>
          )}

          {/* Footer Action Buttons matching Reference Screenshot */}
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#EEF4FA] hover:bg-[#DCEEFF] text-[#12365A] text-sm font-bold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] hover:from-[#0066D9] hover:to-[#0055B8] text-white text-sm font-bold shadow-[0_6px_16px_rgba(8,124,240,0.3)] inline-flex items-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
