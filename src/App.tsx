/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useEffect, useState } from 'react';
import { ApiError, apiFetch, getAuthToken, setAuthToken } from './lib/api';
import type { AuthUser } from './shared/types';
import { LoginPortal } from './components/LoginPortal';
import { DashboardLoadingScreen } from './components/DashboardLoadingScreen';

const StudentPortal = lazy(() =>
  import('./components/StudentPortal').then((module) => ({ default: module.StudentPortal })),
);
const FacultyPortal = lazy(() =>
  import('./components/FacultyPortal').then((module) => ({ default: module.FacultyPortal })),
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((module) => ({ default: module.AdminPortal })),
);

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(() => Boolean(getAuthToken()));
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  useEffect(() => {
    if (!getAuthToken()) {
      setIsRestoringSession(false);
      return;
    }

    let active = true;
    setIsRestoringSession(true);
    setSessionRestoreError(null);

    apiFetch<{ user: AuthUser }>('/api/auth/me')
      .then(({ user: restoredUser }) => {
        if (active) setUser(restoredUser);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          setAuthToken(null);
          return;
        }
        setSessionRestoreError(
          error instanceof Error ? error.message : 'Unable to restore your session.',
        );
      })
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });

    return () => {
      active = false;
    };
  }, [restoreAttempt]);

  const preloadPortal = (role: AuthUser['role']): Promise<void> => {
    if (role === 'student') {
      return import('./components/StudentPortal').then(() => undefined);
    }
    if (role === 'faculty') {
      return import('./components/FacultyPortal').then(() => undefined);
    }
    return import('./components/AdminPortal').then(() => undefined);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
  };

  if (isRestoringSession) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#EAF7FF] px-4">
        <div className="text-center" role="status" aria-live="polite">
          <div className="mx-auto mb-4 h-10 w-10 rounded-full border-4 border-[#DCEEFF] border-t-[#087CF0] animate-spin" />
          <p className="text-sm font-semibold text-[#12365A]">Restoring your session...</p>
        </div>
      </main>
    );
  }

  if (sessionRestoreError) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#EAF7FF] px-4">
        <div className="w-full max-w-sm rounded-3xl border border-[#DCEEFF] bg-white p-7 text-center shadow-[0_14px_38px_rgba(18,54,90,0.08)]">
          <h1 className="text-lg font-extrabold text-[#12365A]">Could not restore session</h1>
          <p className="mt-2 text-sm text-[#71859B]">{sessionRestoreError}</p>
          <button
            type="button"
            onClick={() => setRestoreAttempt((attempt) => attempt + 1)}
            className="mt-5 rounded-xl bg-[#087CF0] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0668CC]"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (!user) {
    return <LoginPortal onLoginSuccess={setUser} onRoleSelect={preloadPortal} />;
  }

  return (
    <Suspense fallback={<DashboardLoadingScreen role={user.role} fullScreen />}>
      {user.role === 'student' ? (
        <StudentPortal user={user} onUserUpdated={setUser} onLogout={handleLogout} />
      ) : user.role === 'faculty' ? (
        <FacultyPortal user={user} onLogout={handleLogout} />
      ) : (
        <AdminPortal user={user} onLogout={handleLogout} />
      )}
    </Suspense>
  );
}
