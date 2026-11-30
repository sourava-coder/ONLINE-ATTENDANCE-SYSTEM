export type UserRole = 'admin' | 'faculty' | 'student';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  dob?: string | null;
  gender?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  studentId?: number;
  studentCode?: string;
  rollNumber?: string;
  regNumber?: string | null;
  facultyId?: number;
  facultyCode?: string;
  departmentName?: string;
  departmentCode?: string;
  semesterName?: string;
  semesterNumber?: number;
  sectionName?: string;
  yearLabel?: string;
  faceEnrolled?: boolean;
  faceConsentGiven?: boolean;
}

export interface SystemSettings {
  min_attendance_percentage: number;
  default_gps_radius_meters: number;
  qr_expiry_seconds: number;
  otp_expiry_seconds: number;
  academic_year: string;
  institution_name: string;
  university_standard: string;
}

export interface StudentSubjectSnapshot {
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectType: 'THEORY' | 'LAB';
  facultyName: string;
  attended: number;
  conducted: number;
  missed: number;
  percentage: number;
  status: 'safe' | 'shortage';
}

export interface ActiveSessionBanner {
  sessionId: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  classroomName: string;
  classroomCode: string;
  classroomLat: number;
  classroomLng: number;
  radiusMeters: number;
  startedAt: string;
  tokenExpiresAt: string;
  alreadyMarked: boolean;
}

export interface StudentDashboardData {
  profile: AuthUser;
  settings: SystemSettings;
  summary: {
    overallPercentage: number;
    totalConducted: number;
    totalAttended: number;
    totalMissed: number;
    safeSubjects: number;
    shortageSubjects: number;
    totalSubjects: number;
    examEligible: boolean;
  };
  subjects: StudentSubjectSnapshot[];
  activeSessions: ActiveSessionBanner[];
  recentLogsCount: number;
  unreadNotifications: number;
}

export interface AttendanceLogItem {
  id: number;
  sessionId: number;
  subjectCode: string;
  subjectName: string;
  subjectType: string;
  facultyName: string;
  classroomName: string;
  status: string;
  method: string;
  markedAt: string;
  qrVerified: boolean;
  otpVerified: boolean;
  gpsVerified: boolean;
  gpsDistanceMeters: number | null;
  faceVerified: boolean;
  faceConfidence: number | null;
  manualOverride: boolean;
  overrideReason: string | null;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: string;
  relatedSessionId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface FacultyAssignmentItem {
  assignmentId: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectType: string;
  sectionId: number;
  sectionName: string;
  departmentCode: string;
  semesterName: string;
  classroomId: number;
  classroomCode: string;
  classroomName: string;
  classroomLat: number;
  classroomLng: number;
  radiusMeters: number;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  enrolledCount: number;
}

export interface LiveSessionInfo {
  id: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  sectionId: number;
  sectionName: string;
  classroomId: number;
  classroomCode: string;
  classroomName: string;
  classroomLat: number;
  classroomLng: number;
  radiusMeters: number;
  status: 'active' | 'ended';
  currentQrToken: string;
  currentOtp: string;
  tokenExpiresAt: string;
  startedAt: string;
  endedAt: string | null;
  totalEnrolled: number;
  presentCount: number;
}

export interface LiveAttendanceRow {
  studentId: number;
  profileId: number;
  fullName: string;
  rollNumber: string;
  studentCode: string;
  avatarUrl: string | null;
  recordId: number | null;
  status: 'present' | 'manual_review' | 'absent' | 'pending';
  method: string | null;
  markedAt: string | null;
  qrVerified: boolean;
  otpVerified: boolean;
  gpsVerified: boolean;
  gpsDistanceMeters: number | null;
  faceVerified: boolean;
  faceConfidence: number | null;
  facePhotoData?: string | null;
  manualOverride: boolean;
  overrideReason: string | null;
}
