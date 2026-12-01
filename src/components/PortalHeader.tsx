import { Bell, GraduationCap, Home, LogOut, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';
import type { AuthUser, NotificationItem } from '../shared/types';
import { useState } from 'react';

interface PortalHeaderProps {
  user: AuthUser;
  institutionName?: string;
  unreadCount?: number;
  notifications?: NotificationItem[];
  onRefresh?: () => void;
  onHome?: () => void;
  onMarkNotificationRead?: (id: number) => void;
  onMarkAllRead?: () => void;
  onOpenSessionFromNotification?: (sessionId: number) => void;
  onLogout: () => void;
}

export function PortalHeader({
  user,
  institutionName = 'College Attendance System',
  unreadCount = 0,
  notifications = [],
  onRefresh,
  onHome,
  onMarkNotificationRead,
  onMarkAllRead,
  onOpenSessionFromNotification,
  onLogout,
}: PortalHeaderProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const roleLabel =
    user.role === 'admin' ? 'Admin' : user.role === 'faculty' ? 'Faculty' : 'Student';
  const RoleIcon =
    user.role === 'admin' ? ShieldCheck : user.role === 'faculty' ? UserCheck : GraduationCap;

  return (
    <header className="sticky top-0 z-40 bg-gradient-to-r from-[#0066D9] via-[#087CF0] to-[#19C9F4] text-white shadow-sm no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Brand Emblem + Title */}
        <button
          type="button"
          onClick={onHome}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-white rounded-lg py-1"
          aria-label="Go to portal home"
        >
          <div className="w-9 h-9 rounded-full bg-white text-[#0066D9] flex items-center justify-center shadow-sm font-extrabold text-xs tracking-tight border-2 border-white/80 shrink-0">
            CAS
          </div>
          <span className="min-w-0 truncate font-bold text-base sm:text-lg tracking-tight">
            {institutionName}
          </span>
        </button>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/18 border border-white/30 text-xs font-semibold whitespace-nowrap">
            <RoleIcon className="w-3.5 h-3.5" />
            <span>{roleLabel}</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF5364] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setNotifOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white text-[#12365A] rounded-2xl shadow-xl border border-[#DCEEFF] z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#DCEEFF] flex items-center justify-between bg-[#F4FAFF]">
                    <span className="font-bold text-sm">Notifications</span>
                    {unreadCount > 0 && onMarkAllRead && (
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="text-xs font-semibold text-[#087CF0] hover:text-[#0066D9]"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#EAF7FF]">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#71859B]">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-3.5 text-left transition-colors ${
                            n.isRead ? 'bg-white' : 'bg-[#EAF7FF]/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#12365A]">{n.title}</p>
                            {!n.isRead && onMarkNotificationRead && (
                              <button
                                type="button"
                                onClick={() => onMarkNotificationRead(n.id)}
                                className="text-[11px] font-semibold text-[#087CF0] shrink-0"
                              >
                                Read
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-[#71859B] mt-1 leading-relaxed">{n.message}</p>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-[#71859B] tabular-nums">
                              {new Date(n.createdAt).toLocaleString()}
                            </span>
                            {n.relatedSessionId && onOpenSessionFromNotification && (
                              <button
                                type="button"
                                onClick={() => {
                                  setNotifOpen(false);
                                  onOpenSessionFromNotification(n.relatedSessionId!);
                                }}
                                className="text-[11px] font-bold text-white bg-[#087CF0] hover:bg-[#0066D9] px-2.5 py-1 rounded-lg"
                              >
                                Open Scanner
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {onRefresh && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center transition-colors disabled:cursor-wait disabled:opacity-70"
              aria-label={refreshing ? 'Refreshing data' : 'Refresh data'}
              aria-busy={refreshing}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}

          {onHome && (
            <button
              type="button"
              onClick={onHome}
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center transition-colors"
              aria-label="Home"
            >
              <Home className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-[#FF5364] border border-white/25 flex items-center justify-center transition-colors"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
