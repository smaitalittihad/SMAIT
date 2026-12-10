import { AttendanceCategory, ExamSubject, Teacher } from '../types';

export const SUBJECT_ATTENDANCE_PREFIX = 'mapel-';

export function isSubjectAttendanceCategoryId(categoryId: string | undefined | null): boolean {
  return Boolean(categoryId && categoryId.startsWith(SUBJECT_ATTENDANCE_PREFIX));
}

export function normalizeSubjectKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function toSubjectCategoryId(subjectName: string): string {
  const slug = subjectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${SUBJECT_ATTENDANCE_PREFIX}${slug || 'umum'}`;
}

export function buildSubjectAttendanceCategories(subjectNames: string[]): AttendanceCategory[] {
  const seen = new Set<string>();
  const result: AttendanceCategory[] = [];

  subjectNames.forEach((raw) => {
    const clean = raw.trim();
    if (!clean) return;
    const catId = toSubjectCategoryId(clean);
    if (seen.has(catId)) return;
    seen.add(catId);
    result.push({
      id: catId,
      code: clean
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 4) || 'MPL',
      name: clean,
      type: 'akademik',
      startTime: '07:00',
      endTime: '16:00',
      lateToleranceMinutes: 15,
      activeDays: [1, 2, 3, 4, 5, 6],
      isRequired: true,
      description: `Presensi Mata Pelajaran ${clean}`,
      isActive: true,
    });
  });

  return result;
}

export function resolveTeacherAssignedSubjects(
  teacher: Teacher | null | undefined,
  allTeachers: Teacher[] = [],
  examSubjects: ExamSubject[] = [],
  isSuperAdmin = false
): string[] {
  const uniqueMap = new Map<string, string>();
  const addSubject = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const key = normalizeSubjectKey(clean);
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, clean);
    }
  };

  if (teacher && !isSuperAdmin) {
    (teacher.subjects || []).forEach(addSubject);
    const teacherAccId = `tchacc-${teacher.id}`;
    examSubjects.forEach((es) => {
      if (
        Array.isArray(es.teacherUserIds) &&
        (es.teacherUserIds.includes(teacherAccId) || es.teacherUserIds.includes(teacher.id))
      ) {
        addSubject(es.name);
      }
    });
    return Array.from(uniqueMap.values()).sort((a, b) => a.localeCompare(b));
  }

  if (isSuperAdmin) {
    allTeachers.forEach((t) => (t.subjects || []).forEach(addSubject));
    examSubjects.forEach((s) => addSubject(s.name));
  }

  return Array.from(uniqueMap.values()).sort((a, b) => a.localeCompare(b));
}
