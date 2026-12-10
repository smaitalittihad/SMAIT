import {
  ExamSubject,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  Student,
  Teacher,
} from '../types';
import { doesClassMatchExamSubject } from '../components/Exam/examUtils';
import { normalizeSubjectKey } from './subjectAttendance';

export function hasRemedialViolation(val: string | undefined): boolean {
  const clean = (val || '').trim().toLowerCase();
  if (!clean) return false;
  return clean !== '-' && clean !== 'tidak ada' && clean !== 'nihil' && clean !== 'none';
}

export function getPassingGradeForSubject(
  subjectName: string,
  config: RemedialConfig
): number {
  const key = normalizeSubjectKey(subjectName || '');
  const specific = config.subjectPassingGrades?.[key];
  if (typeof specific === 'number' && Number.isFinite(specific)) {
    return specific;
  }
  return typeof config.defaultPassingGrade === 'number' &&
    Number.isFinite(config.defaultPassingGrade)
    ? config.defaultPassingGrade
    : 75;
}

export function doesRemedialBelongToStudent(
  rec: RemedialRecord,
  student: Student | null | undefined
): boolean {
  if (!student) return false;
  if (rec.studentId && rec.studentId === student.id) return true;
  if (
    rec.studentNis &&
    student.nis &&
    rec.studentNis.trim().toLowerCase() === student.nis.trim().toLowerCase()
  ) {
    return true;
  }
  const recName = (rec.studentName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const stuName = (student.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!recName || !stuName || recName !== stuName) return false;

  if (rec.classId && student.classId) {
    return (
      rec.classId.trim().toLowerCase().replace(/\s+/g, ' ') ===
      student.classId.trim().toLowerCase().replace(/\s+/g, ' ')
    );
  }
  return true;
}

export interface StudentSubjectRemedialGroup {
  subjectKey: string;
  subjectName: string;
  passingGrade: number;
  records: RemedialRecord[];
  remedialCount: number;
  passedCount: number;
  violationCount: number;
  latestScore: number;
}

export function groupStudentRemedialBySubject(
  allRecords: RemedialRecord[],
  student: Student | null | undefined,
  config: RemedialConfig
): StudentSubjectRemedialGroup[] {
  if (!student) return [];
  const mine = allRecords.filter((rec) => doesRemedialBelongToStudent(rec, student));
  const map = new Map<string, StudentSubjectRemedialGroup>();

  mine.forEach((rec) => {
    const cleanSub = (rec.subject || 'Umum').trim() || 'Umum';
    const key = normalizeSubjectKey(cleanSub);
    const threshold = getPassingGradeForSubject(cleanSub, config);
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        subjectKey: key,
        subjectName: cleanSub,
        passingGrade: threshold,
        records: [rec],
        remedialCount: rec.score < threshold ? 1 : 0,
        passedCount: rec.score >= threshold ? 1 : 0,
        violationCount: hasRemedialViolation(rec.violation) ? 1 : 0,
        latestScore: rec.score,
      });
    } else {
      existing.records.push(rec);
      if (rec.score < threshold) existing.remedialCount += 1;
      else existing.passedCount += 1;
      if (hasRemedialViolation(rec.violation)) existing.violationCount += 1;
    }
  });

  const groups = Array.from(map.values());
  groups.forEach((g) => {
    g.records.sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    if (g.records[0]) {
      g.latestScore = g.records[0].score;
    }
  });

  // Sort subjects: subjects needing remedial first, then alphabetically
  return groups.sort((a, b) => {
    if ((a.remedialCount > 0) !== (b.remedialCount > 0)) {
      return a.remedialCount > 0 ? -1 : 1;
    }
    return a.subjectName.localeCompare(b.subjectName);
  });
}

export type RemedialSubjectCompletenessStatus =
  | 'belum_input'
  | 'belum_lengkap'
  | 'lengkap';

export interface RemedialClassBreakdown {
  classId: string;
  totalStudents: number;
  recordedStudents: number;
  missingStudents: Student[];
  recordsInClassCount: number;
}

export interface RemedialIncompleteRecordItem {
  record: RemedialRecord;
  reasons: string[];
}

export interface RemedialSubjectCompletenessItem {
  subjectKey: string;
  subjectName: string;
  status: RemedialSubjectCompletenessStatus;
  passingGrade: number;
  assignedTeachers: Array<{ id: string; name: string; badgeNumber?: string }>;
  targetClasses: string[];
  targetStudents: Student[];
  records: RemedialRecord[];
  recordedTargetStudentCount: number;
  missingStudents: Student[];
  classesWithoutAnyInput: string[];
  classBreakdown: RemedialClassBreakdown[];
  incompleteRecords: RemedialIncompleteRecordItem[];
  remedialCount: number;
  passedCount: number;
  violationCount: number;
  completionPercent: number;
  lastUpdatedAt?: string;
  lastInputBy?: string;
}

export interface ComputeRemedialCompletenessParams {
  examSubjects: ExamSubject[];
  teachers: Teacher[];
  students: Student[];
  schoolClasses: SchoolClass[];
  records: RemedialRecord[];
  config: RemedialConfig;
  extraSubjectNames?: string[];
}

export function computeRemedialSubjectCompleteness({
  examSubjects,
  teachers,
  students,
  schoolClasses,
  records,
  config,
  extraSubjectNames = [],
}: ComputeRemedialCompletenessParams): RemedialSubjectCompletenessItem[] {
  const activeStudents = students.filter((s) => s.status === 'aktif');
  const activeTeachers = teachers.filter((t) => t.status === 'aktif');

  const subjectDisplayMap = new Map<string, string>();
  const examSubjectByKey = new Map<string, ExamSubject>();

  const registerSubject = (rawName?: string) => {
    const clean = (rawName || '').trim();
    if (!clean) return;
    const key = normalizeSubjectKey(clean);
    if (!subjectDisplayMap.has(key)) {
      subjectDisplayMap.set(key, clean);
    }
  };

  examSubjects.forEach((es) => {
    const clean = (es.name || '').trim();
    if (!clean) return;
    const key = normalizeSubjectKey(clean);
    subjectDisplayMap.set(key, clean);
    if (!examSubjectByKey.has(key)) {
      examSubjectByKey.set(key, es);
    }
  });

  activeTeachers.forEach((t) => {
    (t.subjects || []).forEach(registerSubject);
  });
  extraSubjectNames.forEach(registerSubject);
  records.forEach((r) => registerSubject(r.subject));

  const recordsBySubjectKey = new Map<string, RemedialRecord[]>();
  records.forEach((rec) => {
    const key = normalizeSubjectKey(rec.subject || '');
    if (!key) return;
    const arr = recordsBySubjectKey.get(key) || [];
    arr.push(rec);
    recordsBySubjectKey.set(key, arr);
  });

  const items: RemedialSubjectCompletenessItem[] = [];

  subjectDisplayMap.forEach((subjectName, subjectKey) => {
    const matchedExamSubject = examSubjectByKey.get(subjectKey);
    const subjectRecords = (recordsBySubjectKey.get(subjectKey) || []).slice().sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );

    // Resolve assigned teachers from both ExamSubject teacherUserIds and active Teacher.subjects
    const teacherMap = new Map<string, { id: string; name: string; badgeNumber?: string }>();
    const teacherIdSet = new Set(matchedExamSubject?.teacherUserIds || []);

    activeTeachers.forEach((t) => {
      const teachesByName = (t.subjects || []).some(
        (s) => normalizeSubjectKey(s) === subjectKey
      );
      const teachesByExamLink =
        teacherIdSet.has(t.id) || teacherIdSet.has(`tchacc-${t.id}`);
      if (teachesByName || teachesByExamLink) {
        teacherMap.set(t.id, {
          id: t.id,
          name: t.name,
          badgeNumber: t.badgeNumber,
        });
      }
    });

    const assignedTeachers = Array.from(teacherMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    // Target students matching this subject scope
    const targetStudents = activeStudents
      .filter((s) => doesClassMatchExamSubject(s.classId, matchedExamSubject, schoolClasses))
      .slice()
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));

    const classSet = new Set<string>();
    targetStudents.forEach((s) => {
      if (s.classId?.trim()) classSet.add(s.classId.trim());
    });
    (matchedExamSubject?.classIds || []).forEach((c) => {
      if (c?.trim()) classSet.add(c.trim());
    });
    const targetClasses = Array.from(classSet).sort((a, b) => a.localeCompare(b));

    const coveredStudentIds = new Set<string>();
    const incompleteRecords: RemedialIncompleteRecordItem[] = [];
    const passingGrade = getPassingGradeForSubject(subjectName, config);
    let remedialCount = 0;
    let passedCount = 0;
    let violationCount = 0;

    subjectRecords.forEach((rec) => {
      if (Number.isFinite(rec.score)) {
        if (rec.score >= passingGrade) passedCount += 1;
        else remedialCount += 1;
      }
      if (hasRemedialViolation(rec.violation)) {
        violationCount += 1;
      }

      const matchedStu =
        targetStudents.find((stu) => doesRemedialBelongToStudent(rec, stu)) ||
        activeStudents.find((stu) => doesRemedialBelongToStudent(rec, stu));

      if (matchedStu) {
        coveredStudentIds.add(matchedStu.id);
      }

      const reasons: string[] = [];
      if (!matchedStu) {
        reasons.push('Belum cocok dengan master data siswa aktif');
      }
      if (!(rec.classId || matchedStu?.classId || '').trim()) {
        reasons.push('Kelas belum diisi');
      }
      if (!Number.isFinite(rec.score)) {
        reasons.push('Nilai belum valid');
      }
      if (reasons.length > 0) {
        incompleteRecords.push({ record: rec, reasons });
      }
    });

    const missingStudents = targetStudents.filter((s) => !coveredStudentIds.has(s.id));
    const recordedTargetStudentCount = targetStudents.length - missingStudents.length;

    const classBreakdown: RemedialClassBreakdown[] = targetClasses.map((classId) => {
      const studentsInClass = targetStudents.filter(
        (s) => s.classId.trim() === classId
      );
      const missingInClass = studentsInClass.filter((s) => !coveredStudentIds.has(s.id));
      const recordedInClass = studentsInClass.length - missingInClass.length;
      const recordsInClassCount = subjectRecords.filter((r) => {
        const stuMatch =
          targetStudents.find((stu) => doesRemedialBelongToStudent(r, stu)) ||
          activeStudents.find((stu) => doesRemedialBelongToStudent(r, stu));
        const effectiveClass = (r.classId || stuMatch?.classId || '').trim();
        return effectiveClass === classId;
      }).length;

      return {
        classId,
        totalStudents: studentsInClass.length,
        recordedStudents: recordedInClass,
        missingStudents: missingInClass,
        recordsInClassCount,
      };
    });

    const classesWithoutAnyInput = classBreakdown
      .filter((c) => c.recordedStudents === 0 && c.recordsInClassCount === 0)
      .map((c) => c.classId);

    let status: RemedialSubjectCompletenessStatus;
    if (subjectRecords.length === 0) {
      status = 'belum_input';
    } else if (
      missingStudents.length > 0 ||
      classesWithoutAnyInput.length > 0 ||
      incompleteRecords.length > 0
    ) {
      status = 'belum_lengkap';
    } else {
      status = 'lengkap';
    }

    const completionPercent =
      targetStudents.length > 0
        ? Math.round((recordedTargetStudentCount / targetStudents.length) * 100)
        : subjectRecords.length > 0
        ? 100
        : 0;

    items.push({
      subjectKey,
      subjectName,
      status,
      passingGrade,
      assignedTeachers,
      targetClasses,
      targetStudents,
      records: subjectRecords,
      recordedTargetStudentCount,
      missingStudents,
      classesWithoutAnyInput,
      classBreakdown,
      incompleteRecords,
      remedialCount,
      passedCount,
      violationCount,
      completionPercent,
      lastUpdatedAt: subjectRecords[0]?.updatedAt || subjectRecords[0]?.createdAt,
      lastInputBy: subjectRecords[0]?.createdBy,
    });
  });

  const priorityOrder: Record<RemedialSubjectCompletenessStatus, number> = {
    belum_input: 0,
    belum_lengkap: 1,
    lengkap: 2,
  };

  return items.sort((a, b) => {
    const diff = priorityOrder[a.status] - priorityOrder[b.status];
    if (diff !== 0) return diff;
    return a.subjectName.localeCompare(b.subjectName);
  });
}
