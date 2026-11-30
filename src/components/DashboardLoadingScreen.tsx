import { GraduationCap, ShieldCheck, UsersRound } from 'lucide-react';

type DashboardRole = 'student' | 'faculty' | 'admin';

interface DashboardLoadingScreenProps {
  role: DashboardRole;
  fullScreen?: boolean;
}

const ROLE_LOADING: Record<
  DashboardRole,
  { title: string; description: string; Icon: typeof GraduationCap }
> = {
  student: {
    title: 'Loading Student Dashboard',
    description: 'Getting your attendance, subjects, and notifications ready.',
    Icon: GraduationCap,
  },
  faculty: {
    title: 'Loading Faculty Dashboard',
    description: 'Getting your classes, live sessions, and attendance roster ready.',
    Icon: UsersRound,
  },
  admin: {
    title: 'Loading Admin Dashboard',
    description: 'Getting administration, academic records, and reports ready.',
    Icon: ShieldCheck,
  },
};

export function DashboardLoadingScreen({
  role,
  fullScreen = false,
}: DashboardLoadingScreenProps) {
  const { title, description, Icon } = ROLE_LOADING[role];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`grid place-items-center px-4 ${
        fullScreen ? 'min-h-screen' : 'min-h-[56vh]'
      }`}
    >
      <div className="w-full max-w-sm rounded-3xl border border-[#DCEEFF] bg-white px-7 py-9 text-center shadow-[0_14px_38px_rgba(18,54,90,0.08)] animate-loader-enter">
        <div className="relative mx-auto mb-6 flex h-20 w-20 items-center justify-center">
          <div className="absolute inset-0 rounded-full border-[3px] border-[#DCEEFF] border-t-[#087CF0] animate-spin" />
          <div className="absolute inset-3 flex items-center justify-center rounded-full bg-[#EAF7FF]">
            <Icon className="h-8 w-8 text-[#087CF0] animate-pulse" aria-hidden="true" />
          </div>
        </div>
        <h1 className="text-lg font-extrabold text-[#12365A]">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#71859B]">{description}</p>
        <div className="mt-6 flex justify-center gap-2" aria-hidden="true">
          <span className="h-2 w-2 rounded-full bg-[#087CF0] animate-loading-dot" />
          <span className="h-2 w-2 rounded-full bg-[#19C9F4] animate-loading-dot [animation-delay:160ms]" />
          <span className="h-2 w-2 rounded-full bg-[#12C98B] animate-loading-dot [animation-delay:320ms]" />
        </div>
      </div>
    </div>
  );
}
