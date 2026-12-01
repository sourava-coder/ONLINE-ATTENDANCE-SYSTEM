import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardCheck,
  Download,
  FileText,
  GraduationCap,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedCsv } from '../lib/api';
import type { AuthUser, SystemSettings } from '../shared/types';
import { PortalHeader } from './PortalHeader';
import { DashboardLoadingScreen } from './DashboardLoadingScreen';

interface AdminPortalProps {
  user: AuthUser;
  onLogout: () => void;
}

type AdminSection =
  | 'overview'
  | 'students'
  | 'faculty'
  | 'academics'
  | 'classrooms'
  | 'attendance'
  | 'reports'
  | 'settings';

type EditableEntity =
  | 'students'
  | 'faculty'
  | 'academic-sessions'
  | 'departments'
  | 'semesters'
  | 'sections'
  | 'subjects'
  | 'classrooms'
  | 'faculty-assignments';

interface EditField {
  key: string;
  label: string;
  type?: 'text' | 'email' | 'tel' | 'date' | 'number' | 'time' | 'select' | 'checkbox';
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
}

interface EditingRecord {
  entity: EditableEntity;
  id: number;
  values: Record<string, string>;
}

export function AdminPortal({ user, onLogout }: AdminPortalProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [facultyData, setFacultyData] = useState<{ faculty: any[]; assignments: any[] }>({
    faculty: [],
    assignments: [],
  });
  const [academics, setAcademics] = useState<any>(null);
  const [classrooms, setClassrooms] = useState<any[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [reportType, setReportType] = useState<'student' | 'subject' | 'faculty' | 'daily' | 'weekly' | 'monthly'>('student');
  const [reportRows, setReportRows] = useState<any[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editingRecord, setEditingRecord] = useState<EditingRecord | null>(null);
  const [wipePhrase, setWipePhrase] = useState('');
  const [isWipingData, setIsWipingData] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  const activeAcademicSession =
    academics?.academicSessions?.find((session: any) => session.is_current) ??
    academics?.academicSessions?.[0];
  const availableSemesters = (academics?.semesters ?? []).filter(
    (semester: any) =>
      !activeAcademicSession || semester.academic_session_id === activeAcademicSession.id,
  );
  const departmentOptions = (academics?.departments ?? []).map((department: any) => ({
    value: String(department.id),
    label: `${department.code} — ${department.name}`,
  }));
  const semesterOptions = (academics?.semesters ?? []).map((semester: any) => ({
    value: String(semester.id),
    label: `${semester.name} · ${semester.academicSessionName}`,
  }));
  const sectionOptions = (academics?.sections ?? []).map((item: any) => ({
    value: String(item.id),
    label: `${item.departmentCode} · ${item.semesterName} · ${item.name}`,
  }));
  const editFieldsFor = (entity: EditableEntity): EditField[] => {
    switch (entity) {
      case 'students':
        return [
          { key: 'fullName', label: 'Full name', required: true },
          { key: 'email', label: 'Email', type: 'email', required: true },
          { key: 'studentCode', label: 'Student ID', required: true },
          { key: 'rollNumber', label: 'Roll number', required: true },
          { key: 'regNumber', label: 'Registration number' },
          { key: 'dob', label: 'Date of birth (password)', type: 'date', required: true },
          { key: 'phone', label: 'Phone number', type: 'tel' },
          { key: 'departmentId', label: 'Department', type: 'select', required: true, options: departmentOptions },
          { key: 'semesterId', label: 'Semester', type: 'select', required: true, options: semesterOptions },
          { key: 'sectionId', label: 'Section', type: 'select', required: true, options: sectionOptions },
        ];
      case 'faculty':
        return [
          { key: 'fullName', label: 'Full name', required: true },
          { key: 'email', label: 'Email', type: 'email', required: true },
          { key: 'facultyCode', label: 'Faculty ID', required: true },
          { key: 'designation', label: 'Designation', required: true },
          { key: 'departmentId', label: 'Department', type: 'select', required: true, options: departmentOptions },
          { key: 'phone', label: 'Phone number', type: 'tel' },
        ];
      case 'academic-sessions':
        return [
          { key: 'name', label: 'Session name', required: true },
          { key: 'startDate', label: 'Start date', type: 'date', required: true },
          { key: 'endDate', label: 'End date', type: 'date', required: true },
          { key: 'isCurrent', label: 'Current academic session', type: 'checkbox' },
        ];
      case 'departments':
        return [
          { key: 'code', label: 'Department code', required: true },
          { key: 'name', label: 'Department name', required: true },
        ];
      case 'semesters':
        return [
          { key: 'number', label: 'Semester number', type: 'number', required: true },
          { key: 'name', label: 'Display name', required: true },
          { key: 'academicSessionId', label: 'Academic session', type: 'select', required: true, options: (academics?.academicSessions ?? []).map((item: any) => ({ value: String(item.id), label: item.name })) },
        ];
      case 'sections':
        return [
          { key: 'name', label: 'Section name', required: true },
          { key: 'yearLabel', label: 'Year', type: 'select', required: true, options: ['1st Year', '2nd Year', '3rd Year', '4th Year'].map((value) => ({ value, label: value })) },
          { key: 'departmentId', label: 'Department', type: 'select', required: true, options: departmentOptions },
          { key: 'semesterId', label: 'Semester', type: 'select', required: true, options: semesterOptions },
        ];
      case 'subjects':
        return [
          { key: 'code', label: 'Subject code', required: true },
          { key: 'name', label: 'Subject name', required: true },
          { key: 'subjectType', label: 'Subject type', type: 'select', required: true, options: [{ value: 'THEORY', label: 'Theory' }, { value: 'LAB', label: 'Lab' }] },
          { key: 'departmentId', label: 'Department', type: 'select', required: true, options: departmentOptions },
          { key: 'semesterId', label: 'Semester', type: 'select', required: true, options: semesterOptions },
          { key: 'sectionId', label: 'Section', type: 'select', required: true, options: sectionOptions },
          { key: 'credits', label: 'Credits', type: 'number', required: true },
        ];
      case 'classrooms':
        return [
          { key: 'code', label: 'Classroom code', required: true },
          { key: 'name', label: 'Classroom name', required: true },
          { key: 'building', label: 'Building', required: true },
          { key: 'latitude', label: 'Latitude', type: 'number', required: true },
          { key: 'longitude', label: 'Longitude', type: 'number', required: true },
          { key: 'radiusMeters', label: 'Geofence radius (meters)', type: 'number', required: true },
          { key: 'capacity', label: 'Capacity', type: 'number', required: true },
        ];
      case 'faculty-assignments':
        return [
          { key: 'facultyId', label: 'Faculty', type: 'select', required: true, options: facultyData.faculty.map((item) => ({ value: String(item.id), label: `${item.fullName} (${item.facultyCode})` })) },
          { key: 'subjectId', label: 'Subject', type: 'select', required: true, options: (academics?.subjects ?? []).map((item: any) => ({ value: String(item.id), label: `${item.code} — ${item.name}` })) },
          { key: 'sectionId', label: 'Section', type: 'select', required: true, options: sectionOptions },
          { key: 'classroomId', label: 'Classroom', type: 'select', required: true, options: classrooms.map((item) => ({ value: String(item.id), label: `${item.code} — ${item.name}` })) },
          { key: 'dayOfWeek', label: 'Day', type: 'select', required: true, options: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((value) => ({ value, label: value })) },
          { key: 'startTime', label: 'Start time', type: 'time', required: true },
          { key: 'endTime', label: 'End time', type: 'time', required: true },
          { key: 'academicSessionId', label: 'Academic session', type: 'select', required: true, options: (academics?.academicSessions ?? []).map((item: any) => ({ value: String(item.id), label: item.name })) },
        ];
    }
  };
  // Filters for Attendance tab
  const [attFilterStudent, setAttFilterStudent] = useState('');
  const [attFilterSubject, setAttFilterSubject] = useState('');
  const [attFilterStatus, setAttFilterStatus] = useState('');
  const [correctingRecord, setCorrectingRecord] = useState<any | null>(null);
  const [correctStatus, setCorrectStatus] = useState<'present' | 'absent' | 'manual_review'>('present');
  const [correctReason, setCorrectReason] = useState('');

  // Form states for creating records
  const [stuForm, setStuForm] = useState({
    fullName: '',
    email: '',
    studentCode: '',
    rollNumber: '',
    regNumber: '',
    dob: '',
    phone: '',
    departmentId: '',
    semesterId: '',
    sectionId: '',
  });
  const matchingStudentSections = (academics?.sections ?? []).filter(
    (section: any) =>
      String(section.department_id) === stuForm.departmentId &&
      String(section.semester_id) === stuForm.semesterId,
  );
  const [facForm, setFacForm] = useState({
    fullName: '',
    email: '',
    password: '',
    facultyCode: '',
    departmentId: '',
    designation: 'Assistant Professor',
    phone: '',
  });
  const [assignForm, setAssignForm] = useState({
    facultyId: '',
    subjectId: '',
    sectionId: '',
    classroomId: '',
    dayOfWeek: 'Monday',
    startTime: '10:00',
    endTime: '11:00',
  });
  const [deptForm, setDeptForm] = useState({ code: '', name: '' });
  const [academicSessionForm, setAcademicSessionForm] = useState({
    name: '',
    startDate: '',
    endDate: '',
    isCurrent: true,
  });
  const [semesterForm, setSemesterForm] = useState({
    number: '',
    name: '',
    academicSessionId: '',
  });
  const [sectionForm, setSectionForm] = useState({
    name: '',
    yearLabel: '',
    departmentId: '',
    semesterId: '',
  });
  const [subjectForm, setSubjectForm] = useState({
    code: '',
    name: '',
    subjectType: 'THEORY',
    departmentId: '',
    semesterId: '',
    sectionId: '',
    credits: '3',
  });
  const [roomForm, setRoomForm] = useState({
    code: '',
    name: '',
    building: 'Academic Block A',
    latitude: '20.2961',
    longitude: '85.8245',
    radiusMeters: '80',
    capacity: '60',
  });

  const notify = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const startEditing = (entity: EditableEntity, record: any) => {
    const asText = (value: unknown) => (value === null || value === undefined ? '' : String(value));
    const valuesByEntity: Record<EditableEntity, Record<string, string>> = {
      students: {
        fullName: asText(record.fullName),
        email: asText(record.email),
        studentCode: asText(record.studentCode),
        rollNumber: asText(record.rollNumber),
        regNumber: asText(record.regNumber),
        dob: asText(record.dob),
        phone: asText(record.phone),
        departmentId: asText(record.departmentId),
        semesterId: asText(record.semesterId),
        sectionId: asText(record.sectionId),
      },
      faculty: {
        fullName: asText(record.fullName),
        email: asText(record.email),
        facultyCode: asText(record.facultyCode),
        designation: asText(record.designation),
        departmentId: asText(record.departmentId),
        phone: asText(record.phone),
      },
      'academic-sessions': {
        name: asText(record.name),
        startDate: asText(record.start_date),
        endDate: asText(record.end_date),
        isCurrent: record.is_current ? 'true' : 'false',
      },
      departments: { code: asText(record.code), name: asText(record.name) },
      semesters: {
        number: asText(record.number),
        name: asText(record.name),
        academicSessionId: asText(record.academic_session_id),
      },
      sections: {
        name: asText(record.name),
        yearLabel: asText(record.year_label),
        departmentId: asText(record.department_id),
        semesterId: asText(record.semester_id),
      },
      subjects: {
        code: asText(record.code),
        name: asText(record.name),
        subjectType: asText(record.subject_type),
        departmentId: asText(record.department_id),
        semesterId: asText(record.semester_id),
        sectionId: asText(record.section_id),
        credits: asText(record.credits),
      },
      classrooms: {
        code: asText(record.code),
        name: asText(record.name),
        building: asText(record.building),
        latitude: asText(record.latitude),
        longitude: asText(record.longitude),
        radiusMeters: asText(record.radius_meters),
        capacity: asText(record.capacity),
      },
      'faculty-assignments': {
        facultyId: asText(record.facultyId),
        subjectId: asText(record.subjectId),
        sectionId: asText(record.sectionId),
        classroomId: asText(record.classroomId),
        dayOfWeek: asText(record.dayOfWeek),
        startTime: asText(record.startTime),
        endTime: asText(record.endTime),
        academicSessionId: asText(record.academicSessionId),
      },
    };
    setEditingRecord({ entity, id: Number(record.id), values: valuesByEntity[entity] });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    const numberFields = new Set([
      'departmentId', 'semesterId', 'sectionId', 'academicSessionId', 'number',
      'credits', 'latitude', 'longitude', 'radiusMeters', 'capacity', 'facultyId',
      'subjectId', 'classroomId',
    ]);
    const payload = Object.fromEntries(
      Object.entries(editingRecord.values).map(([key, value]) => [
        key,
        key === 'isCurrent' ? value === 'true' : numberFields.has(key) ? Number(value) : value,
      ]),
    );
    try {
      await apiFetch(`/api/admin/${editingRecord.entity}/${editingRecord.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      notify('ok', 'Record updated.');
      setEditingRecord(null);
      void loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to update record.');
    }
  };

  const handleDeleteRecord = async (
    entity: Exclude<EditableEntity, 'faculty'>,
    id: number,
    label: string,
  ) => {
    if (!window.confirm(`Permanently delete ${label}? This will also remove directly linked data.`)) return;
    try {
      await apiFetch(`/api/admin/${entity}/${id}`, { method: 'DELETE' });
      setEditingRecord(null);
      notify('ok', `${label} deleted.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : `Failed to delete ${label}.`);
    }
  };

  const handlePermanentDeleteFaculty = async (faculty: any) => {
    if (!window.confirm(`Permanently delete ${faculty.fullName} and all assigned data?`)) {
      return;
    }
    try {
      await apiFetch(`/api/admin/faculty/${faculty.id}/permanent`, { method: 'DELETE' });
      notify('ok', `${faculty.fullName} permanently deleted.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to permanently delete faculty.');
    }
  };

  const handleDeleteAllData = async () => {
    if (wipePhrase !== 'DELETE ALL DATA') {
      notify('err', 'Type DELETE ALL DATA exactly to continue.');
      return;
    }
    if (!window.confirm(
      'FINAL CONFIRMATION: Permanently delete all students, faculty, attendance, academic records, settings, and audit history? Admin accounts and their IDs will be preserved. This cannot be undone.',
    )) {
      return;
    }
    setIsWipingData(true);
    try {
      const result = await apiFetch<{ message: string }>('/api/admin/settings/delete-all-data', {
        method: 'POST',
        body: JSON.stringify({ confirmationPhrase: wipePhrase }),
      });
      setWipePhrase('');
      window.alert(result.message);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to delete all data.');
    } finally {
      setIsWipingData(false);
    }
  };

  const loadAll = useCallback(async () => {
    try {
      const [ov, st, fac, ac, cr, setRes, aud] = await Promise.all([
        apiFetch<any>('/api/admin/overview'),
        apiFetch<{ students: any[] }>('/api/admin/students'),
        apiFetch<{ faculty: any[]; assignments: any[] }>('/api/admin/faculty'),
        apiFetch<any>('/api/admin/academics'),
        apiFetch<{ classrooms: any[] }>('/api/admin/classrooms'),
        apiFetch<{ settings: SystemSettings }>('/api/admin/settings'),
        apiFetch<{ logs: any[] }>('/api/admin/audit-logs'),
      ]);
      setOverview(ov);
      setStudents(st.students);
      setFacultyData(fac);
      setAcademics(ac);
      setClassrooms(cr.classrooms);
      setSettings(setRes.settings);
      setAuditLogs(aud.logs);

      setStuForm((previous) => {
        const departmentId = ac.departments.some((department: any) => String(department.id) === previous.departmentId)
          ? previous.departmentId
          : String(ac.departments[0]?.id ?? '');
        const session = ac.academicSessions.find((item: any) => item.is_current) ?? ac.academicSessions[0];
        const semesters = session
          ? ac.semesters.filter((semester: any) => semester.academic_session_id === session.id)
          : ac.semesters;
        const semesterId = semesters.some((semester: any) => String(semester.id) === previous.semesterId)
          ? previous.semesterId
          : String(semesters[0]?.id ?? '');
        const sections = ac.sections.filter(
          (item: any) =>
            String(item.department_id) === departmentId &&
            String(item.semester_id) === semesterId,
        );
        const sectionId = sections.some((item: any) => String(item.id) === previous.sectionId)
          ? previous.sectionId
          : String(sections[0]?.id ?? '');
        return { ...previous, departmentId, semesterId, sectionId };
      });
      setFacForm((previous) => ({
        ...previous,
        departmentId: ac.departments.some((department: any) => String(department.id) === previous.departmentId)
          ? previous.departmentId
          : String(ac.departments[0]?.id ?? ''),
      }));
      setSubjectForm((previous) => {
        const departmentId = ac.departments.some((department: any) => String(department.id) === previous.departmentId)
          ? previous.departmentId
          : String(ac.departments[0]?.id ?? '');
        const session = ac.academicSessions.find((item: any) => item.is_current) ?? ac.academicSessions[0];
        const semesters = session
          ? ac.semesters.filter((semester: any) => semester.academic_session_id === session.id)
          : ac.semesters;
        const semesterId = semesters.some((semester: any) => String(semester.id) === previous.semesterId)
          ? previous.semesterId
          : String(semesters[0]?.id ?? '');
        return { ...previous, departmentId, semesterId };
      });
      setSemesterForm((previous) => ({
        ...previous,
        academicSessionId: ac.academicSessions.some(
          (session: any) => String(session.id) === previous.academicSessionId,
        )
          ? previous.academicSessionId
          : String(
              (ac.academicSessions.find((session: any) => session.is_current) ?? ac.academicSessions[0])?.id ??
                '',
            ),
      }));
      setSectionForm((previous) => {
        const session = ac.academicSessions.find((item: any) => item.is_current) ?? ac.academicSessions[0];
        const semesters = session
          ? ac.semesters.filter((semester: any) => semester.academic_session_id === session.id)
          : ac.semesters;
        return {
          ...previous,
          departmentId: ac.departments.some((department: any) => String(department.id) === previous.departmentId)
            ? previous.departmentId
            : String(ac.departments[0]?.id ?? ''),
          semesterId: semesters.some((semester: any) => String(semester.id) === previous.semesterId)
            ? previous.semesterId
            : String(semesters[0]?.id ?? ''),
        };
      });
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to load admin data');
    } finally {
      setInitialLoading(false);
    }
  }, []);

  const loadAttendance = useCallback(async () => {
    const params = new URLSearchParams();
    if (attFilterStudent.trim()) params.set('studentQuery', attFilterStudent.trim());
    if (attFilterSubject) params.set('subjectId', attFilterSubject);
    if (attFilterStatus) params.set('status', attFilterStatus);
    const res = await apiFetch<{ records: any[] }>(`/api/admin/attendance?${params.toString()}`);
    setAttendanceRecords(res.records);
  }, [attFilterStudent, attFilterSubject, attFilterStatus]);

  const loadReport = useCallback(async () => {
    const res = await apiFetch<{ rows: any[] }>(`/api/admin/reports?type=${reportType}`);
    setReportRows(res.rows);
  }, [reportType]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (section === 'attendance') loadAttendance();
  }, [section, loadAttendance]);

  useEffect(() => {
    if (section === 'reports') loadReport();
  }, [section, loadReport]);

  const handleCreateStudent = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          ...stuForm,
          departmentId: Number(stuForm.departmentId),
          semesterId: Number(stuForm.semesterId),
          sectionId: Number(stuForm.sectionId),
        }),
      });
      setStuForm((p) => ({
        ...p,
        fullName: '',
        email: '',
        studentCode: '',
        rollNumber: '',
        regNumber: '',
        dob: '',
        phone: '',
      }));
      notify('ok', 'Student account created and enrolled in semester subjects.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create student');
    }
  };

  const handleToggleStudentActive = async (stu: any) => {
    await apiFetch(`/api/admin/students/${stu.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !stu.isActive }),
    });
    notify('ok', `Student ${stu.fullName} ${stu.isActive ? 'deactivated' : 'reactivated'}.`);
    loadAll();
  };

  const handleCreateFaculty = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/faculty', {
        method: 'POST',
        body: JSON.stringify({ ...facForm, departmentId: Number(facForm.departmentId) }),
      });
      setFacForm((p) => ({ ...p, fullName: '', email: '', password: '', facultyCode: '', phone: '' }));
      notify('ok', 'Faculty account created.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create faculty');
    }
  };

  const handleDeleteFaculty = async (faculty: any) => {
    if (!window.confirm(
      `Remove ${faculty.fullName} from all sections? Their account will be deactivated, active sessions ended, and historical attendance preserved.`
    )) {
      return;
    }

    try {
      const result = await apiFetch<{ message: string }>(`/api/admin/faculty/${faculty.id}`, {
        method: 'DELETE',
      });
      notify('ok', result.message);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to remove faculty');
    }
  };

  const handleToggleFacultyActive = async (faculty: any) => {
    try {
      await apiFetch(`/api/admin/faculty/${faculty.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !faculty.isActive }),
      });
      notify('ok', `Faculty ${faculty.fullName} ${faculty.isActive ? 'deactivated' : 'reactivated'}.`);
      void loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to update faculty status.');
    }
  };

  const handleCreateAssignment = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/faculty-assignments', {
        method: 'POST',
        body: JSON.stringify({
          facultyId: Number(assignForm.facultyId),
          subjectId: Number(assignForm.subjectId),
          sectionId: Number(assignForm.sectionId),
          classroomId: Number(assignForm.classroomId),
          dayOfWeek: assignForm.dayOfWeek,
          startTime: assignForm.startTime,
          endTime: assignForm.endTime,
        }),
      });
      notify('ok', 'Faculty assigned to subject & section.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to assign faculty');
    }
  };

  const handleCreateDept = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/departments', { method: 'POST', body: JSON.stringify(deptForm) });
      setDeptForm({ code: '', name: '' });
      notify('ok', 'Department added.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to add department');
    }
  };

  const handleCreateAcademicSession = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<{ id: number }>('/api/admin/academic-sessions', {
        method: 'POST',
        body: JSON.stringify(academicSessionForm),
      });
      setSemesterForm((previous) => ({
        ...previous,
        academicSessionId: String(created.id),
      }));
      setAcademicSessionForm({ name: '', startDate: '', endDate: '', isCurrent: false });
      notify('ok', 'Academic session created.');
      void loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create academic session');
    }
  };

  const handleCreateSemester = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/semesters', {
        method: 'POST',
        body: JSON.stringify({
          number: Number(semesterForm.number),
          name: semesterForm.name,
          academicSessionId: Number(semesterForm.academicSessionId),
        }),
      });
      setSemesterForm((previous) => ({ ...previous, number: '', name: '' }));
      notify('ok', 'Semester created.');
      void loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create semester');
    }
  };

  const handleCreateSection = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/sections', {
        method: 'POST',
        body: JSON.stringify({
          ...sectionForm,
          departmentId: Number(sectionForm.departmentId),
          semesterId: Number(sectionForm.semesterId),
        }),
      });
      setSectionForm((previous) => ({ ...previous, name: '' }));
      notify('ok', 'Section created.');
      void loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to create section');
    }
  };

  const handleCreateSubject = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/subjects', {
        method: 'POST',
        body: JSON.stringify({
          ...subjectForm,
          departmentId: Number(subjectForm.departmentId),
          semesterId: Number(subjectForm.semesterId),
          sectionId: Number(subjectForm.sectionId),
          credits: Number(subjectForm.credits),
        }),
      });
      setSubjectForm((p) => ({ ...p, code: '', name: '', sectionId: '' }));
      notify('ok', 'Subject created and enrolled only for students in the selected section.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to add subject');
    }
  };

  const handleCreateClassroom = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/classrooms', {
        method: 'POST',
        body: JSON.stringify({
          ...roomForm,
          latitude: Number(roomForm.latitude),
          longitude: Number(roomForm.longitude),
          radiusMeters: Number(roomForm.radiusMeters),
          capacity: Number(roomForm.capacity),
        }),
      });
      setRoomForm((p) => ({ ...p, code: '', name: '' }));
      notify('ok', 'Classroom added with GPS geofencing coordinates.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to add classroom');
    }
  };

  const handleCorrectAttendance = async (e: FormEvent) => {
    e.preventDefault();
    if (!correctingRecord) return;
    try {
      await apiFetch(`/api/admin/attendance/${correctingRecord.id}/correct`, {
        method: 'PATCH',
        body: JSON.stringify({ status: correctStatus, reason: correctReason }),
      });
      setCorrectingRecord(null);
      setCorrectReason('');
      notify('ok', 'Attendance record updated with immutable audit trail.');
      loadAttendance();
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Correction failed');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      const res = await apiFetch<{ settings: SystemSettings }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      notify('ok', 'System settings updated and audited.');
      loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save settings');
    }
  };

  const navItems: Array<{ id: AdminSection; label: string; icon: any }> = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'students', label: 'Students', icon: GraduationCap },
    { id: 'faculty', label: 'Faculty', icon: Users },
    { id: 'academics', label: 'Academics', icon: BookOpen },
    { id: 'classrooms', label: 'Classrooms', icon: MapPin },
    { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  if (initialLoading) {
    return <DashboardLoadingScreen role="admin" fullScreen />;
  }

  return (
    <div className="min-h-screen bg-[#EAF7FF] pb-12">
      <PortalHeader
        user={user}
        institutionName={settings?.institution_name || 'College Attendance System'}
        onRefresh={loadAll}
        onHome={() => setSection('overview')}
        onLogout={onLogout}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Sidebar Navigation */}
        <aside className="lg:col-span-3 no-print">
          <div className="bg-white rounded-3xl p-3 border border-[#DCEEFF] shadow-[0_8px_22px_rgba(18,54,90,0.04)] sticky top-20">
            <div className="px-3 py-2.5 mb-2 rounded-2xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] text-white">
              <p className="text-[10px] font-bold tracking-wider uppercase text-[#B5EAFF]">
                ADMIN CONSOLE
              </p>
              <p className="text-sm font-extrabold truncate">{user.fullName}</p>
            </div>
            <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#087CF0] text-white shadow-xs'
                        : 'text-[#12365A] hover:bg-[#EAF7FF]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Main Admin Content */}
        <main className="lg:col-span-9 space-y-5">
          {banner && (
            <div
              role="status"
              className={`p-3.5 rounded-2xl border text-xs font-bold ${
                banner.type === 'ok'
                  ? 'bg-[#ECFDF5] border-[#12C98B]/40 text-[#0E9F6E]'
                  : 'bg-[#FFF2F3] border-[#FF5364]/40 text-[#D62839]'
              }`}
            >
              {banner.text}
            </div>
          )}

          {/* ==================== OVERVIEW ==================== */}
          {section === 'overview' && overview && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {[
                  { label: 'Total Students', value: overview.stats.totalStudents, tone: 'blue' },
                  { label: 'Total Faculty', value: overview.stats.totalFaculty, tone: 'blue' },
                  { label: 'Departments', value: overview.stats.totalDepartments, tone: 'blue' },
                  { label: 'Subjects', value: overview.stats.totalSubjects, tone: 'blue' },
                  { label: 'Sections', value: overview.stats.totalSections, tone: 'blue' },
                  { label: "Today's Classes", value: overview.stats.todaysClasses, tone: 'cyan' },
                  { label: 'Present Marks', value: overview.stats.presentRecords, tone: 'green' },
                  { label: 'Absent Marks', value: overview.stats.absentRecords, tone: 'red' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white rounded-2xl p-4 border border-[#DCEEFF] shadow-[0_6px_18px_rgba(18,54,90,0.03)]"
                  >
                    <p className="text-[11px] font-bold text-[#71859B]">{kpi.label}</p>
                    <p
                      className={`text-2xl font-extrabold tabular-nums mt-1 ${
                        kpi.tone === 'green'
                          ? 'text-[#12C98B]'
                          : kpi.tone === 'red'
                            ? 'text-[#FF5364]'
                            : 'text-[#12365A]'
                      }`}
                    >
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Overall Attendance Banner */}
              <div className="bg-gradient-to-r from-[#087CF0] to-[#19C9F4] text-white rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-white/85">
                    Institutional Cumulative Attendance
                  </p>
                  <p className="text-4xl font-extrabold tabular-nums mt-1">
                    {overview.stats.overallAttendancePercentage}%
                  </p>
                  <p className="text-xs text-white/90 mt-1">
                    Active live sessions: {overview.stats.activeSessions} · Threshold: {overview.settings.min_attendance_percentage}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('reports')}
                  className="px-4 py-2.5 rounded-xl bg-white text-[#0066D9] font-extrabold text-xs whitespace-nowrap cursor-pointer"
                >
                  Open Analytics & Reports
                </button>
              </div>

              {/* Department Breakdown & Audit Trail */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF]">
                  <h3 className="text-sm font-extrabold text-[#12365A] mb-3 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#087CF0]" />
                    Departments Overview
                  </h3>
                  <div className="space-y-2.5">
                    {overview.deptBreakdown.map((d: any) => (
                      <div
                        key={d.id}
                        className="p-3 rounded-xl bg-[#F8FCFF] border border-[#DCEEFF] flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#12365A]">
                            {d.code} — {d.name}
                          </p>
                          <p className="text-[11px] text-[#71859B]">
                            {d.subjectCount} Subjects · {d.facultyCount} Faculty
                          </p>
                        </div>
                        <span className="font-extrabold text-[#087CF0] tabular-nums">
                          {d.studentCount} Students
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF]">
                  <h3 className="text-sm font-extrabold text-[#12365A] mb-3 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#087CF0]" />
                    Recent Audit Trail
                  </h3>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {overview.recentAudits.map((a: any) => (
                      <div
                        key={a.id}
                        className="p-2.5 rounded-xl bg-[#F8FCFF] border border-[#DCEEFF] text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#0066D9]">{a.action}</span>
                          <span className="text-[10px] text-[#71859B] tabular-nums">
                            {new Date(a.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#12365A] mt-0.5">
                          By {a.actorName} ({a.actorRole}){a.reason ? ` — ${a.reason}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== STUDENTS MANAGEMENT ==================== */}
          {section === 'students' && academics && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateStudent}
                className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-4"
              >
                <h2 className="text-base font-extrabold text-[#12365A] flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#087CF0]" />
                  Create Student Account (Admin Provisioned)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="student-full-name" className="block text-xs font-bold text-[#12365A] mb-1">Full name <span className="text-[#D62839]">*</span></label>
                    <input id="student-full-name" required placeholder="e.g. Ananya Kumar" value={stuForm.fullName} onChange={(e) => setStuForm({ ...stuForm, fullName: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-email" className="block text-xs font-bold text-[#12365A] mb-1">Institutional email <span className="text-[#D62839]">*</span></label>
                    <input id="student-email" required type="email" placeholder="student@college.edu" value={stuForm.email} onChange={(e) => setStuForm({ ...stuForm, email: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-code" className="block text-xs font-bold text-[#12365A] mb-1">Student ID <span className="text-[#D62839]">*</span></label>
                    <input id="student-code" required placeholder="e.g. CAS-25-CSE-006" value={stuForm.studentCode} onChange={(e) => setStuForm({ ...stuForm, studentCode: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-roll" className="block text-xs font-bold text-[#12365A] mb-1">Roll number <span className="text-[#D62839]">*</span></label>
                    <input id="student-roll" required placeholder="e.g. 25CSE006" value={stuForm.rollNumber} onChange={(e) => setStuForm({ ...stuForm, rollNumber: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-reg" className="block text-xs font-bold text-[#12365A] mb-1">BPUT registration number <span className="font-normal text-[#71859B]">(optional)</span></label>
                    <input id="student-reg" placeholder="BPUT registration number" value={stuForm.regNumber} onChange={(e) => setStuForm({ ...stuForm, regNumber: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-dob" className="block text-xs font-bold text-[#12365A] mb-1">Date of birth <span className="text-[#D62839]">*</span></label>
                    <input id="student-dob" required type="date" value={stuForm.dob} onChange={(e) => setStuForm({ ...stuForm, dob: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    <p className="mt-1 text-[10px] text-[#71859B]">Student password will be this date in DD-MM-YYYY format.</p>
                  </div>
                  <div>
                    <label htmlFor="student-phone" className="block text-xs font-bold text-[#12365A] mb-1">Phone number <span className="font-normal text-[#71859B]">(optional)</span></label>
                    <input id="student-phone" type="tel" placeholder="e.g. 9876543210" value={stuForm.phone} onChange={(e) => setStuForm({ ...stuForm, phone: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="student-department" className="block text-xs font-bold text-[#12365A] mb-1">Department <span className="text-[#D62839]">*</span></label>
                    <select id="student-department" required value={stuForm.departmentId} onChange={(e) => {
                      const departmentId = e.target.value;
                      const sections = academics.sections.filter((item: any) =>
                        String(item.department_id) === departmentId &&
                        String(item.semester_id) === stuForm.semesterId,
                      );
                      setStuForm((previous) => ({
                        ...previous,
                        departmentId,
                        sectionId: String(sections[0]?.id ?? ''),
                      }));
                    }} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select a department</option>
                      {academics.departments.map((d: any) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="student-semester" className="block text-xs font-bold text-[#12365A] mb-1">Semester <span className="text-[#D62839]">*</span></label>
                    <select id="student-semester" required value={stuForm.semesterId} onChange={(e) => {
                      const semesterId = e.target.value;
                      const sections = academics.sections.filter((item: any) =>
                        String(item.department_id) === stuForm.departmentId &&
                        String(item.semester_id) === semesterId,
                      );
                      setStuForm((previous) => ({
                        ...previous,
                        semesterId,
                        sectionId: String(sections[0]?.id ?? ''),
                      }));
                    }} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select a semester</option>
                      {availableSemesters.map((s: any) => <option key={s.id} value={s.id}>{s.name} · {s.academicSessionName}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="student-section" className="block text-xs font-bold text-[#12365A] mb-1">Section <span className="text-[#D62839]">*</span></label>
                    <select id="student-section" required value={stuForm.sectionId} onChange={(e) => setStuForm({ ...stuForm, sectionId: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select a section</option>
                      {matchingStudentSections.map((sec: any) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
                    </select>
                  </div>
                </div>
                {(!academics.departments.length || !availableSemesters.length || !matchingStudentSections.length) && (
                  <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3">
                    Before creating a student, add a department, current academic session, semester, and matching section under Academics.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={!academics.departments.length || !availableSemesters.length || !matchingStudentSections.length}
                  className="px-5 py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Create Student Account
                </button>
              </form>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] overflow-x-auto">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Registered Students ({students.length})
                </h3>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                      <th className="py-2.5 pr-3">Student</th>
                      <th className="py-2.5 px-2">Roll / ID</th>
                      <th className="py-2.5 px-2">Academic</th>
                      <th className="py-2.5 px-2">Biometrics</th>
                      <th className="py-2.5 pl-2 text-right">Status</th>
                      <th className="py-2.5 pl-3 text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF7FF]">
                    {students.map((st) => (
                      <tr key={st.id} className="hover:bg-[#F8FCFF]">
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-[#12365A]">{st.fullName}</p>
                          <p className="text-[11px] text-[#71859B]">{st.email}</p>
                        </td>
                        <td className="py-2.5 px-2 font-mono">
                          <p className="font-bold text-[#0066D9]">{st.rollNumber}</p>
                          <p className="text-[11px] text-[#71859B]">{st.studentCode}</p>
                        </td>
                        <td className="py-2.5 px-2">
                          {st.departmentCode} · {st.semesterName} · {st.sectionName}
                        </td>
                        <td className="py-2.5 px-2">
                          {st.faceEnrolled ? (
                            <span className="text-[#0E9F6E] font-bold">Enrolled</span>
                          ) : (
                            <span className="text-[#71859B]">Not set</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleToggleStudentActive(st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              st.isActive
                                ? 'bg-[#E6FAF3] text-[#0E9F6E] hover:bg-[#FFF0F2] hover:text-[#D62839]'
                                : 'bg-[#FFF0F2] text-[#D62839] hover:bg-[#E6FAF3] hover:text-[#0E9F6E]'
                            }`}
                          >
                            {st.isActive ? 'Active (Deactivate)' : 'Inactive (Activate)'}
                          </button>
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => startEditing('students', st)}
                            aria-label={`Edit ${st.fullName}`}
                            className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord('students', st.id, `student ${st.fullName}`)}
                            aria-label={`Delete ${st.fullName}`}
                            className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== FACULTY MANAGEMENT ==================== */}
          {section === 'faculty' && academics && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleCreateFaculty}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Create Faculty Account</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="faculty-full-name" className="block text-xs font-bold text-[#12365A] mb-1">Full name <span className="text-[#D62839]">*</span></label>
                      <input id="faculty-full-name" required placeholder="e.g. Dr. Rohan Das" value={facForm.fullName} onChange={(e) => setFacForm({ ...facForm, fullName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="faculty-email" className="block text-xs font-bold text-[#12365A] mb-1">Institutional email <span className="text-[#D62839]">*</span></label>
                      <input id="faculty-email" required type="email" placeholder="faculty@college.edu" value={facForm.email} onChange={(e) => setFacForm({ ...facForm, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="faculty-password" className="block text-xs font-bold text-[#12365A] mb-1">Initial password <span className="text-[#D62839]">*</span></label>
                      <input id="faculty-password" required type="password" autoComplete="new-password" placeholder="Set the faculty member's sign-in password" value={facForm.password} onChange={(e) => setFacForm({ ...facForm, password: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="faculty-code" className="block text-xs font-bold text-[#12365A] mb-1">Faculty ID <span className="text-[#D62839]">*</span></label>
                      <input id="faculty-code" required placeholder="e.g. FAC-108" value={facForm.facultyCode} onChange={(e) => setFacForm({ ...facForm, facultyCode: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="faculty-department" className="block text-xs font-bold text-[#12365A] mb-1">Department <span className="text-[#D62839]">*</span></label>
                      <select id="faculty-department" required value={facForm.departmentId} onChange={(e) => setFacForm({ ...facForm, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                        <option value="">Select a department</option>
                        {academics.departments.map((d: any) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="faculty-designation" className="block text-xs font-bold text-[#12365A] mb-1">Designation</label>
                      <select id="faculty-designation" value={facForm.designation} onChange={(e) => setFacForm({ ...facForm, designation: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                        {['Assistant Professor', 'Associate Professor', 'Professor', 'Lecturer'].map((designation) => <option key={designation} value={designation}>{designation}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="faculty-phone" className="block text-xs font-bold text-[#12365A] mb-1">Phone number <span className="font-normal text-[#71859B]">(optional)</span></label>
                      <input id="faculty-phone" type="tel" placeholder="e.g. 9876543210" value={facForm.phone} onChange={(e) => setFacForm({ ...facForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                  </div>
                  {!academics.departments.length && (
                    <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3">
                      Add a department under Academics before creating a faculty account.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={!academics.departments.length}
                    className="w-full py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Create Faculty
                  </button>
                </form>

                <form
                  onSubmit={handleCreateAssignment}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Assign Subject & Section</h2>
                  <select
                    required
                    value={assignForm.facultyId}
                    onChange={(e) => setAssignForm({ ...assignForm, facultyId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                  >
                    <option value="">Select Faculty...</option>
                    {facultyData.faculty.map((f) => (
                      <option key={f.id} value={f.id}>{f.fullName} ({f.facultyCode})</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      required
                      value={assignForm.subjectId}
                      onChange={(e) => setAssignForm({ ...assignForm, subjectId: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                    >
                      <option value="">Select Subject...</option>
                      {academics.subjects.map((s: any) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                    </select>
                    <select
                      required
                      value={assignForm.sectionId}
                      onChange={(e) => setAssignForm({ ...assignForm, sectionId: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                    >
                      <option value="">Select Section...</option>
                      {academics.sections.map((s: any) => (
                        <option key={s.id} value={s.id}>{s.departmentCode} · {s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      required
                      value={assignForm.classroomId}
                      onChange={(e) => setAssignForm({ ...assignForm, classroomId: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                    >
                      <option value="">Select Classroom...</option>
                      {classrooms.map((c) => (
                        <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                      ))}
                    </select>
                    <select
                      value={assignForm.dayOfWeek}
                      onChange={(e) => setAssignForm({ ...assignForm, dayOfWeek: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                    >
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#0066D9] hover:bg-[#087CF0] text-white text-xs font-extrabold cursor-pointer"
                  >
                    Assign Faculty to Class
                  </button>
                </form>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] overflow-x-auto">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Faculty Assignments ({facultyData.assignments.length})
                </h3>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                      <th className="py-2 pr-3">Faculty</th>
                      <th className="py-2 px-2">Subject / Section</th>
                      <th className="py-2 px-2">Classroom</th>
                      <th className="py-2 px-2">Schedule</th>
                      <th className="py-2 pl-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF7FF]">
                    {facultyData.assignments.map((assignment) => (
                      <tr key={assignment.id}>
                        <td className="py-2.5 pr-3 font-bold text-[#12365A]">{assignment.facultyName}</td>
                        <td className="py-2.5 px-2">
                          <p className="font-bold text-[#0066D9]">{assignment.subjectCode} — {assignment.subjectName}</p>
                          <p className="text-[11px] text-[#71859B]">{assignment.sectionName}</p>
                        </td>
                        <td className="py-2.5 px-2">{assignment.classroomCode}</td>
                        <td className="py-2.5 px-2">{assignment.dayOfWeek} · {assignment.startTime}–{assignment.endTime}</td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => startEditing('faculty-assignments', assignment)}
                            aria-label={`Edit assignment for ${assignment.facultyName}`}
                            className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord('faculty-assignments', assignment.id, `assignment for ${assignment.facultyName}`)}
                            aria-label={`Delete assignment for ${assignment.facultyName}`}
                            className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {facultyData.assignments.length === 0 && (
                      <tr><td colSpan={5} className="py-3 text-center text-[#71859B]">No faculty assignments yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] overflow-x-auto">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Faculty Directory ({facultyData.faculty.length})
                </h3>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                      <th className="py-2 pr-3">Faculty</th>
                      <th className="py-2 px-2">ID</th>
                      <th className="py-2 px-2">Department</th>
                      <th className="py-2 pl-2 text-right">Assigned Classes</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF7FF]">
                    {facultyData.faculty.map((f) => (
                      <tr key={f.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-[#12365A]">{f.fullName}</p>
                          <p className="text-[11px] text-[#71859B]">{f.email}</p>
                        </td>
                        <td className="py-2.5 px-2 font-mono font-bold text-[#0066D9]">{f.facultyCode}</td>
                        <td className="py-2.5 px-2">{f.departmentName} · {f.designation}</td>
                        <td className="py-2.5 pl-2 text-right font-bold tabular-nums">{f.assignedClasses}</td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => startEditing('faculty', f)}
                            aria-label={`Edit ${f.fullName}`}
                            title="Edit faculty"
                            className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => f.isActive ? handleDeleteFaculty(f) : handleToggleFacultyActive(f)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              f.isActive
                                ? 'bg-[#FFF0F2] text-[#D62839] hover:bg-[#FFDDE1]'
                                : 'bg-[#E6FAF3] text-[#0E9F6E] hover:bg-[#D1FAE5]'
                            }`}
                          >
                            {f.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePermanentDeleteFaculty(f)}
                            aria-label={`Permanently delete ${f.fullName}`}
                           title="Delete permanently"
                            className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== ACADEMICS ==================== */}
          {section === 'academics' && academics && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleCreateAcademicSession}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Create Academic Session</h2>
                  <div>
                    <label htmlFor="academic-session-name" className="block text-xs font-bold text-[#12365A] mb-1">Session name <span className="text-[#D62839]">*</span></label>
                    <input id="academic-session-name" required placeholder="e.g. 2026-27" value={academicSessionForm.name} onChange={(e) => setAcademicSessionForm({ ...academicSessionForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="academic-session-start" className="block text-xs font-bold text-[#12365A] mb-1">Start date <span className="text-[#D62839]">*</span></label>
                      <input id="academic-session-start" required type="date" value={academicSessionForm.startDate} onChange={(e) => setAcademicSessionForm({ ...academicSessionForm, startDate: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="academic-session-end" className="block text-xs font-bold text-[#12365A] mb-1">End date <span className="text-[#D62839]">*</span></label>
                      <input id="academic-session-end" required type="date" min={academicSessionForm.startDate || undefined} value={academicSessionForm.endDate} onChange={(e) => setAcademicSessionForm({ ...academicSessionForm, endDate: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#12365A]">
                    <input type="checkbox" checked={academicSessionForm.isCurrent} onChange={(e) => setAcademicSessionForm({ ...academicSessionForm, isCurrent: e.target.checked })} />
                    Set this as the current academic session
                  </label>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer">
                    Create Academic Session
                  </button>
                </form>

                <form
                  onSubmit={handleCreateDept}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Add Department</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="department-code" className="block text-xs font-bold text-[#12365A] mb-1">Department code <span className="text-[#D62839]">*</span></label>
                      <input id="department-code" required placeholder="e.g. ECE" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="department-name" className="block text-xs font-bold text-[#12365A] mb-1">Department name <span className="text-[#D62839]">*</span></label>
                      <input id="department-name" required placeholder="e.g. Electronics and Communication" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer"
                  >
                    Add Department
                  </button>
                </form>

                <form
                  onSubmit={handleCreateSemester}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Create Semester</h2>
                  <div>
                    <label htmlFor="semester-session" className="block text-xs font-bold text-[#12365A] mb-1">Academic session <span className="text-[#D62839]">*</span></label>
                    <select id="semester-session" required value={semesterForm.academicSessionId} onChange={(e) => setSemesterForm({ ...semesterForm, academicSessionId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select an academic session</option>
                      {academics.academicSessions.map((session: any) => <option key={session.id} value={session.id}>{session.name}{session.is_current ? ' · Current' : ''}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="semester-number" className="block text-xs font-bold text-[#12365A] mb-1">Semester number <span className="text-[#D62839]">*</span></label>
                      <input id="semester-number" required type="number" min="1" max="12" placeholder="1 to 12" value={semesterForm.number} onChange={(e) => setSemesterForm({ ...semesterForm, number: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="semester-name" className="block text-xs font-bold text-[#12365A] mb-1">Display name <span className="text-[#D62839]">*</span></label>
                      <input id="semester-name" required placeholder="e.g. Semester 1" value={semesterForm.name} onChange={(e) => setSemesterForm({ ...semesterForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                  </div>
                  {!academics.academicSessions.length && <p className="text-xs text-[#B45309]">Create an academic session first.</p>}
                  <button type="submit" disabled={!academics.academicSessions.length} className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    Create Semester
                  </button>
                </form>

                <form
                  onSubmit={handleCreateSection}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Create Section</h2>
                  <div>
                    <label htmlFor="section-name" className="block text-xs font-bold text-[#12365A] mb-1">Section name <span className="text-[#D62839]">*</span></label>
                    <input id="section-name" required placeholder="e.g. A" value={sectionForm.name} onChange={(e) => setSectionForm({ ...sectionForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                  </div>
                  <div>
                    <label htmlFor="section-year" className="block text-xs font-bold text-[#12365A] mb-1">Year <span className="text-[#D62839]">*</span></label>
                    <select id="section-year" required value={sectionForm.yearLabel} onChange={(e) => setSectionForm({ ...sectionForm, yearLabel: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select year</option>
                      {['1st Year', '2nd Year', '3rd Year', '4th Year'].map((year) => <option key={year} value={year}>{year}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="section-department" className="block text-xs font-bold text-[#12365A] mb-1">Department <span className="text-[#D62839]">*</span></label>
                    <select id="section-department" required value={sectionForm.departmentId} onChange={(e) => setSectionForm({ ...sectionForm, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select a department</option>
                      {academics.departments.map((department: any) => <option key={department.id} value={department.id}>{department.code} — {department.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="section-semester" className="block text-xs font-bold text-[#12365A] mb-1">Semester <span className="text-[#D62839]">*</span></label>
                    <select id="section-semester" required value={sectionForm.semesterId} onChange={(e) => setSectionForm({ ...sectionForm, semesterId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                      <option value="">Select a semester</option>
                      {availableSemesters.map((semester: any) => <option key={semester.id} value={semester.id}>{semester.name} · {semester.academicSessionName}</option>)}
                    </select>
                  </div>
                  {(!academics.departments.length || !availableSemesters.length) && <p className="text-xs text-[#B45309]">Create a department and a semester in the current academic session first.</p>}
                  <button type="submit" disabled={!academics.departments.length || !availableSemesters.length} className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    Create Section
                  </button>
                </form>

                <form
                  onSubmit={handleCreateSubject}
                  className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
                >
                  <h2 className="text-sm font-extrabold text-[#12365A]">Add Subject</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="subject-code" className="block text-xs font-bold text-[#12365A] mb-1">Subject code <span className="text-[#D62839]">*</span></label>
                      <input id="subject-code" required placeholder="e.g. CS201" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="subject-name" className="block text-xs font-bold text-[#12365A] mb-1">Subject name <span className="text-[#D62839]">*</span></label>
                      <input id="subject-name" required placeholder="e.g. Data Structures" value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]" />
                    </div>
                    <div>
                      <label htmlFor="subject-type" className="block text-xs font-bold text-[#12365A] mb-1">Subject type</label>
                      <select id="subject-type" value={subjectForm.subjectType} onChange={(e) => setSubjectForm({ ...subjectForm, subjectType: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                        <option value="THEORY">Theory</option>
                        <option value="LAB">Lab</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="subject-department" className="block text-xs font-bold text-[#12365A] mb-1">Department <span className="text-[#D62839]">*</span></label>
                      <select id="subject-department" required value={subjectForm.departmentId} onChange={(e) => setSubjectForm({ ...subjectForm, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                        <option value="">Select a department</option>
                        {academics.departments.map((d: any) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="subject-semester" className="block text-xs font-bold text-[#12365A] mb-1">Semester <span className="text-[#D62839]">*</span></label>
                      <select id="subject-semester" required value={subjectForm.semesterId} onChange={(e) => setSubjectForm({ ...subjectForm, semesterId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]">
                        <option value="">Select a semester</option>
                        {availableSemesters.map((semester: any) => <option key={semester.id} value={semester.id}>{semester.name} · {semester.academicSessionName}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="subject-section" className="block text-xs font-bold text-[#12365A] mb-1">Section <span className="text-[#D62839]">*</span></label>
                      <select
                        id="subject-section"
                        required
                        value={subjectForm.sectionId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, sectionId: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs text-[#12365A]"
                      >
                        <option value="">Select a section</option>
                        {(academics.sections ?? [])
                          .filter((section: any) =>
                            String(section.department_id) === String(subjectForm.departmentId) &&
                            String(section.semester_id) === String(subjectForm.semesterId)
                          )
                          .map((section: any) => (
                            <option key={section.id} value={section.id}>{section.name} — {section.year_label}</option>
                          ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!academics.departments.length || !availableSemesters.length}
                    className="px-4 py-2 rounded-xl bg-[#0066D9] text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Create Subject
                  </button>
                </form>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF]">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">Academic Records</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    {
                      title: 'Academic sessions',
                      entity: 'academic-sessions' as const,
                      rows: academics.academicSessions,
                      label: (item: any) => item.name,
                      detail: (item: any) => `${item.start_date} to ${item.end_date}${item.is_current ? ' · Current' : ''}`,
                    },
                    {
                      title: 'Departments',
                      entity: 'departments' as const,
                      rows: academics.departments,
                      label: (item: any) => `${item.code} — ${item.name}`,
                      detail: () => '',
                    },
                    {
                      title: 'Semesters',
                      entity: 'semesters' as const,
                      rows: academics.semesters,
                      label: (item: any) => item.name,
                      detail: (item: any) => `Semester ${item.number} · ${item.academicSessionName}`,
                    },
                    {
                      title: 'Sections',
                      entity: 'sections' as const,
                      rows: academics.sections,
                      label: (item: any) => `${item.departmentCode} · ${item.name}`,
                      detail: (item: any) => `${item.year_label} · ${item.semesterName}`,
                    },
                  ].map((group) => (
                    <div key={group.entity} className="rounded-2xl border border-[#DCEEFF] p-3">
                      <h4 className="text-xs font-extrabold text-[#12365A] mb-2">
                        {group.title} ({group.rows.length})
                      </h4>
                      <div className="space-y-1.5">
                        {group.rows.map((item: any) => (
                          <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#F8FCFF] px-2.5 py-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#12365A] truncate">{group.label(item)}</p>
                              {group.detail(item) && <p className="text-[10px] text-[#71859B]">{group.detail(item)}</p>}
                            </div>
                            <div className="flex shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditing(group.entity, item)}
                                aria-label={`Edit ${group.title.slice(0, -1)} ${group.label(item)}`}
                                className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRecord(group.entity, item.id, `${group.title.slice(0, -1)} ${group.label(item)}`)}
                                aria-label={`Delete ${group.title.slice(0, -1)} ${group.label(item)}`}
                                className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {group.rows.length === 0 && <p className="text-[11px] text-[#71859B]">No records yet.</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] overflow-x-auto">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Curriculum Subjects ({academics.subjects.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {academics.subjects.map((s: any) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl bg-[#F8FCFF] border border-[#DCEEFF] text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#0066D9]">{s.code}</span>
                        <span className="text-[10px] font-bold text-[#71859B]">{s.subject_type}</span>
                      </div>
                      <p className="font-bold text-[#12365A] mt-1">{s.name}</p>
                      <p className="text-[11px] text-[#71859B]">
                        {s.departmentCode} · {s.semesterName} · Section {s.sectionName || 'Not assigned'}
                      </p>
                      <div className="mt-2 flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => startEditing('subjects', s)}
                          aria-label={`Edit subject ${s.name}`}
                          className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecord('subjects', s.id, `subject ${s.code}`)}
                          aria-label={`Delete subject ${s.name}`}
                          className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== CLASSROOMS & GPS ==================== */}
          {section === 'classrooms' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateClassroom}
                className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-3"
              >
                <h2 className="text-sm font-extrabold text-[#12365A]">
                  Register Classroom with GPS Geofence
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <input
                    required
                    placeholder="Code (LH-201)"
                    value={roomForm.code}
                    onChange={(e) => setRoomForm({ ...roomForm, code: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono"
                  />
                  <input
                    required
                    placeholder="Classroom Name"
                    value={roomForm.name}
                    onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                  />
                  <input
                    placeholder="Building"
                    value={roomForm.building}
                    onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                  />
                  <input
                    required
                    type="number"
                    step="any"
                    placeholder="Latitude"
                    value={roomForm.latitude}
                    onChange={(e) => setRoomForm({ ...roomForm, latitude: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono"
                  />
                  <input
                    required
                    type="number"
                    step="any"
                    placeholder="Longitude"
                    value={roomForm.longitude}
                    onChange={(e) => setRoomForm({ ...roomForm, longitude: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono"
                  />
                  <input
                    required
                    type="number"
                    placeholder="Radius (meters)"
                    value={roomForm.radiusMeters}
                    onChange={(e) => setRoomForm({ ...roomForm, radiusMeters: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold cursor-pointer"
                >
                  Save Classroom Geofence
                </button>
              </form>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] overflow-x-auto">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Registered Classrooms ({classrooms.length})
                </h3>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                      <th className="py-2 pr-3">Classroom</th>
                      <th className="py-2 px-2">Building</th>
                      <th className="py-2 px-2">GPS Coordinates</th>
                      <th className="py-2 px-2 text-right">Geofence Radius</th>
                      <th className="py-2 pl-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF7FF]">
                    {classrooms.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-bold text-[#12365A]">
                          {c.code} — {c.name}
                        </td>
                        <td className="py-2.5 px-2 text-[#71859B]">{c.building}</td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-[#0066D9]">
                          {c.latitude}, {c.longitude}
                        </td>
                        <td className="py-2.5 px-2 text-right font-extrabold tabular-nums text-[#0E9F6E]">
                          {c.radius_meters}m
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => startEditing('classrooms', c)}
                            aria-label={`Edit classroom ${c.code}`}
                            className="p-1.5 rounded-lg text-[#0066D9] hover:bg-[#EAF7FF] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord('classrooms', c.id, `classroom ${c.code}`)}
                            aria-label={`Delete classroom ${c.code}`}
                            className="p-1.5 rounded-lg text-[#D62839] hover:bg-[#FFF0F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== ATTENDANCE MANAGEMENT & AUDIT CORRECTIONS ==================== */}
          {section === 'attendance' && academics && (
            <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#12365A]">
                  Attendance Records & Audited Corrections
                </h2>
                <button
                  type="button"
                  onClick={loadAttendance}
                  className="px-3 py-1.5 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer"
                >
                  Apply Filters
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  placeholder="Search student name or roll..."
                  value={attFilterStudent}
                  onChange={(e) => setAttFilterStudent(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                />
                <select
                  value={attFilterSubject}
                  onChange={(e) => setAttFilterSubject(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                >
                  <option value="">All Subjects</option>
                  {academics.subjects.map((s: any) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
                <select
                  value={attFilterStatus}
                  onChange={(e) => setAttFilterStatus(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
                >
                  <option value="">All Statuses</option>
                  <option value="present">Present</option>
                  <option value="manual_review">Manual Review</option>
                  <option value="absent">Absent</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 px-2">Subject</th>
                      <th className="py-2 px-2">Time</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 pl-2 text-right">Audit Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF7FF]">
                    {attendanceRecords.slice(0, 40).map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-[#12365A]">{r.studentName}</p>
                          <p className="text-[11px] font-mono text-[#71859B]">{r.rollNumber}</p>
                        </td>
                        <td className="py-2.5 px-2">
                          <p className="font-bold text-[#0066D9]">{r.subjectCode}</p>
                          <p className="text-[11px] text-[#71859B]">{r.facultyName}</p>
                        </td>
                        <td className="py-2.5 px-2 tabular-nums">
                          {new Date(r.markedAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                              r.status === 'present'
                                ? 'bg-[#E6FAF3] text-[#0E9F6E]'
                                : r.status === 'manual_review'
                                  ? 'bg-[#FFFBEB] text-[#B45309]'
                                  : 'bg-[#FFF0F2] text-[#D62839]'
                            }`}
                          >
                            {r.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectingRecord(r);
                              setCorrectStatus(r.status);
                              setCorrectReason('');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#EAF7FF] hover:bg-[#087CF0] hover:text-white text-[#0066D9] font-bold text-[11px] cursor-pointer"
                          >
                            Correct
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== REPORTS & EXPORT ==================== */}
          {section === 'reports' && (
            <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#12365A]">
                    Attendance Analytics & Export Reports
                  </h2>
                  <p className="text-xs text-[#71859B]">
                    Generated dynamically from live PostgreSQL/SQLite records
                  </p>
                </div>
                <div className="flex items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthenticatedCsv(
                        `/api/admin/reports?type=${reportType}&format=csv`,
                        `College-${reportType}-report.csv`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12C98B] hover:bg-[#0EB57C] text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print / Save PDF
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 no-print">
                {(['student', 'subject', 'faculty', 'daily', 'weekly', 'monthly'] as const).map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setReportType(t)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize cursor-pointer ${
                        reportType === t
                          ? 'bg-[#087CF0] text-white'
                          : 'bg-[#EAF7FF] text-[#12365A]'
                      }`}
                    >
                      {t}-wise
                    </button>
                  )
                )}
              </div>

              <div className="overflow-x-auto">
                {reportRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#71859B]">No report rows found.</p>
                ) : (
                  <table className="w-full text-left border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#DCEEFF] text-[11px] font-extrabold text-[#71859B] uppercase">
                        {Object.keys(reportRows[0]).map((col) => (
                          <th key={col} className="py-2.5 px-2">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAF7FF]">
                      {reportRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#F8FCFF]">
                          {Object.entries(row).map(([k, v]) => (
                            <td key={k} className="py-2.5 px-2 text-[#12365A] font-medium">
                              {k === 'percentage' ? `${v}%` : String(v ?? '—')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* ==================== SYSTEM SETTINGS & AUDIT LOGS ==================== */}
          {section === 'settings' && settings && (
            <div className="space-y-5">
              <form
                onSubmit={handleSaveSettings}
                className="bg-white rounded-3xl p-5 border border-[#DCEEFF] space-y-4"
              >
                <h2 className="text-base font-extrabold text-[#12365A]">
                  System Configuration & Security Thresholds
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-[#12365A] mb-1">
                      Min Attendance Percentage (%)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settings.min_attendance_percentage}
                      onChange={(e) =>
                        setSettings({ ...settings, min_attendance_percentage: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#12365A] mb-1">
                      Default GPS Radius (meters)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={500}
                      value={settings.default_gps_radius_meters}
                      onChange={(e) =>
                        setSettings({ ...settings, default_gps_radius_meters: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#12365A] mb-1">
                      QR & OTP Expiry (seconds)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={180}
                      value={settings.qr_expiry_seconds}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          qr_expiry_seconds: Number(e.target.value),
                          otp_expiry_seconds: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#12365A] mb-1">
                      Academic Year
                    </label>
                    <input
                      type="text"
                      value={settings.academic_year}
                      onChange={(e) => setSettings({ ...settings, academic_year: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#12365A] mb-1">
                      University Standard Label
                    </label>
                    <input
                      type="text"
                      value={settings.university_standard}
                      onChange={(e) =>
                        setSettings({ ...settings, university_standard: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#087CF0] hover:bg-[#0066D9] text-white text-xs font-extrabold cursor-pointer"
                >
                  Save System Settings
                </button>
              </form>

              <section className="bg-white rounded-3xl p-5 border border-[#FECACA] space-y-3">
                <h3 className="text-sm font-extrabold text-[#B91C1C]">Delete All Application Data</h3>
                <p className="text-xs text-[#7F1D1D]">
                  This permanently removes student and faculty accounts; attendance and biometric records; academic
                  data; classrooms; system settings; and audit history. Admin accounts and their IDs are kept, so you
                  can continue signing in. This action cannot be undone.
                </p>
                <label htmlFor="delete-all-data-confirmation" className="block text-xs font-bold text-[#12365A]">
                  Type <span className="font-mono">DELETE ALL DATA</span> to enable the wipe
                </label>
                <input
                  id="delete-all-data-confirmation"
                  value={wipePhrase}
                  onChange={(e) => setWipePhrase(e.target.value)}
                  autoComplete="off"
                  className="w-full sm:max-w-md px-3 py-2 rounded-xl border border-[#FECACA] bg-[#FFF7F7] text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={handleDeleteAllData}
                  disabled={wipePhrase !== 'DELETE ALL DATA' || isWipingData}
                  className="px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isWipingData ? 'Deleting all data…' : 'Delete All Data'}
                </button>
              </section>

              <div className="bg-white rounded-3xl p-5 border border-[#DCEEFF]">
                <h3 className="text-sm font-extrabold text-[#12365A] mb-3">
                  Immutable Audit Logs ({auditLogs.length})
                </h3>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {auditLogs.map((l) => (
                    <div
                      key={l.id}
                      className="p-3 rounded-xl bg-[#F8FCFF] border border-[#DCEEFF] text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#0066D9]">{l.action}</span>
                        <span className="text-[11px] text-[#71859B] tabular-nums">
                          {new Date(l.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[#12365A] mt-0.5">
                        Actor: <strong>{l.actorName}</strong> ({l.actorRole}) · Entity: {l.entityType}
                        {l.reason ? ` · Reason: ${l.reason}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {editingRecord && (
        <div
          className="fixed inset-0 z-50 bg-[#12365A]/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit record"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-3xl p-6 border border-[#DCEEFF] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-[#12365A]">Edit {editingRecord.entity.replaceAll('-', ' ')}</h3>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                aria-label="Close edit form"
                className="p-2 rounded-xl text-[#71859B] hover:bg-[#F1F7FC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {editFieldsFor(editingRecord.entity).map((field) => (
                <div key={field.key} className={field.type === 'checkbox' ? 'sm:col-span-2' : ''}>
                  {field.type === 'checkbox' ? (
                    <label className="flex items-center gap-2 text-xs font-bold text-[#12365A]">
                      <input
                        type="checkbox"
                        checked={editingRecord.values[field.key] === 'true'}
                        onChange={(e) => setEditingRecord({
                          ...editingRecord,
                          values: { ...editingRecord.values, [field.key]: e.target.checked ? 'true' : 'false' },
                        })}
                      />
                      {field.label}
                    </label>
                  ) : (
                    <>
                      <label htmlFor={`edit-${field.key}`} className="block text-xs font-bold text-[#12365A] mb-1">
                        {field.label}{field.required && <span className="text-[#D62839]"> *</span>}
                      </label>
                      {field.type === 'select' ? (
                        <select
                          id={`edit-${field.key}`}
                          required={field.required}
                          value={editingRecord.values[field.key] ?? ''}
                          onChange={(e) => setEditingRecord({
                            ...editingRecord,
                            values: { ...editingRecord.values, [field.key]: e.target.value },
                          })}
                          className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm"
                        >
                          <option value="">Select {field.label.toLowerCase()}</option>
                          {(field.options ?? []).map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={`edit-${field.key}`}
                          type={field.type ?? 'text'}
                          required={field.required}
                          step={field.type === 'number' && ['latitude', 'longitude'].includes(field.key) ? 'any' : undefined}
                          value={editingRecord.values[field.key] ?? ''}
                          onChange={(e) => setEditingRecord({
                            ...editingRecord,
                            values: { ...editingRecord.values, [field.key]: e.target.value },
                          })}
                          className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm"
                        />
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
            {editingRecord.entity === 'students' && (
              <p className="text-[11px] text-[#71859B]">
                Changing the date of birth also resets the student password to DD-MM-YYYY.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="px-4 py-2 rounded-xl bg-[#EAF7FF] text-[#12365A] text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audited Attendance Correction Modal */}
      {correctingRecord && (
        <div
          className="fixed inset-0 z-50 bg-[#12365A]/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Correct Attendance Record"
        >
          <form
            onSubmit={handleCorrectAttendance}
            className="w-full max-w-md bg-white rounded-3xl p-6 border border-[#DCEEFF] shadow-2xl space-y-4"
          >
            <h3 className="text-base font-extrabold text-[#12365A]">
              Correct Attendance Record (Audited)
            </h3>
            <p className="text-xs text-[#71859B]">
              {correctingRecord.studentName} ({correctingRecord.rollNumber}) ·{' '}
              {correctingRecord.subjectCode}
            </p>
            <select
              value={correctStatus}
              onChange={(e) => setCorrectStatus(e.target.value as any)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-sm font-semibold"
            >
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="manual_review">Manual Review</option>
            </select>
            <textarea
              required
              minLength={4}
              rows={3}
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Mandatory reason for audit log (e.g. Approved medical leave exemption #442)"
              className="w-full px-3 py-2 rounded-xl border border-[#DCEEFF] bg-[#F8FCFF] text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectingRecord(null)}
                className="px-4 py-2 rounded-xl bg-[#EAF7FF] text-[#12365A] text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#087CF0] text-white text-xs font-bold cursor-pointer"
              >
                Apply Correction
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
