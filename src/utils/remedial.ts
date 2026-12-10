import { RemedialConfig, RemedialRecord, Student } from '../types';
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
