import { useEffect, useRef, useState } from 'react';

const AUTH_TOKEN_STORAGE_KEY = 'bec-attendance-auth-token';

let memoryToken: string | null =
  typeof window === 'undefined' ? null : window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  if (typeof window !== 'undefined') {
    if (token) {
      window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    let errData: unknown = undefined;
    try {
      const json = await res.json();
      errData = json;
      if (json && typeof json.error === 'string') errMsg = json.error;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(errMsg, res.status, errData);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadAuthenticatedCsv(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error('Failed to export CSV report');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export interface RealtimeEvent {
  type: string;
  payload: Record<string, unknown>;
}

type StudentDashboardSnapshot = {
  activeSessions?: Array<{ sessionId: number; alreadyMarked: boolean }>;
};

type FacultyDashboardSnapshot = {
  liveSession?: {
    session: {
      id: number;
      currentQrToken: string;
      currentOtp: string;
      tokenExpiresAt: string;
    };
    roster: Array<{ studentId: number; status: string }>;
  } | null;
};

export function useRealtimePolling(
  enabled: boolean,
  onEvent: (event: RealtimeEvent) => void,
  role: 'student' | 'faculty'
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled || !memoryToken) {
      setConnected(false);
      return;
    }

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let previous: StudentDashboardSnapshot | FacultyDashboardSnapshot | null = null;

    const emitChanges = (
      before: StudentDashboardSnapshot | FacultyDashboardSnapshot | null,
      after: StudentDashboardSnapshot | FacultyDashboardSnapshot
    ) => {
      if (!before) return;

      if (role === 'student') {
        const oldSessions = 'activeSessions' in before ? before.activeSessions ?? [] : [];
        const newSessions = 'activeSessions' in after ? after.activeSessions ?? [] : [];
        const oldById = new Map(oldSessions.map((session) => [session.sessionId, session]));
        const newById = new Map(newSessions.map((session) => [session.sessionId, session]));

        for (const session of newSessions) {
          const previousSession = oldById.get(session.sessionId);
          if (!previousSession) {
            onEventRef.current({ type: 'session:started', payload: { sessionId: session.sessionId } });
          } else if (!previousSession.alreadyMarked && session.alreadyMarked) {
            onEventRef.current({ type: 'attendance:marked', payload: { sessionId: session.sessionId } });
          }
        }
        for (const session of oldSessions) {
          if (!newById.has(session.sessionId)) {
            onEventRef.current({ type: 'session:ended', payload: { sessionId: session.sessionId } });
          }
        }
        return;
      }

      const oldLive = 'liveSession' in before ? before.liveSession : undefined;
      const newLive = 'liveSession' in after ? after.liveSession : undefined;
      if (!oldLive && newLive) {
        onEventRef.current({ type: 'session:started', payload: { sessionId: newLive.session.id } });
        return;
      }
      if (oldLive && !newLive) {
        onEventRef.current({ type: 'session:ended', payload: { sessionId: oldLive.session.id } });
        return;
      }
      if (!oldLive || !newLive || oldLive.session.id !== newLive.session.id) return;

      if (
        oldLive.session.currentQrToken !== newLive.session.currentQrToken ||
        oldLive.session.currentOtp !== newLive.session.currentOtp ||
        oldLive.session.tokenExpiresAt !== newLive.session.tokenExpiresAt
      ) {
        onEventRef.current({
          type: 'session:token_rotated',
          payload: {
            sessionId: newLive.session.id,
            currentQrToken: newLive.session.currentQrToken,
            currentOtp: newLive.session.currentOtp,
            tokenExpiresAt: newLive.session.tokenExpiresAt,
          },
        });
      }

      const oldRoster = new Map(oldLive.roster.map((row) => [row.studentId, row.status]));
      if (newLive.roster.some((row) => oldRoster.get(row.studentId) !== row.status)) {
        onEventRef.current({ type: 'attendance:marked', payload: { sessionId: newLive.session.id } });
      }
    };

    const poll = async () => {
      let nextDelay = 10000;
      try {
        const snapshot = await apiFetch<StudentDashboardSnapshot | FacultyDashboardSnapshot>(
          role === 'student' ? '/api/student/dashboard' : '/api/faculty/dashboard'
        );
        if (disposed) return;
        emitChanges(previous, snapshot);
        previous = snapshot;
        const hasLiveActivity =
          role === 'student'
            ? ('activeSessions' in snapshot && (snapshot.activeSessions?.length ?? 0) > 0)
            : ('liveSession' in snapshot && Boolean(snapshot.liveSession));
        if (hasLiveActivity) nextDelay = 3000;
        setConnected(true);
      } catch {
        if (!disposed) setConnected(false);
      } finally {
        if (!disposed) timer = setTimeout(poll, nextDelay);
      }
    };

    void poll();

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, role]);

  return { connected };
}
