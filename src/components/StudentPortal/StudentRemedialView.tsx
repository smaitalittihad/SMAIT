import React, { useMemo, useState } from 'react';
import {
  ExamSubject,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  Student,
  Teacher,
} from '../../types';
import {
  getPassingGradeForSubject,
  groupStudentRemedialBySubject,
  hasRemedialViolation,
} from '../../utils/remedial';
import { normalizeSubjectKey } from '../../utils/subjectAttendance';
import { doesClassMatchExamSubject } from '../Exam/examUtils';
import {
  AlertCircle,
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  ClipboardList,
  Filter,
  Lock,
  Search,
} from 'lucide-react';

interface StudentRemedialViewProps {
  student: Student | null;
  records: RemedialRecord[];
  config: RemedialConfig;
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
  teachers?: Teacher[];
}

type StatusFilter = 'all' | 'remedial' | 'lulus' | 'pelanggaran';

export function StudentRemedialView({
  student,
  records,
  config,
  examSubjects = [],
  schoolClasses = [],
  teachers = [],
}: StudentRemedialViewProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const subjectGroups = useMemo(
    () => groupStudentRemedialBySubject(records, student, config),
    [records, student, config]
  );

  // Known subjects for student that don't have remedial entries yet
  const cleanSubjectsWithoutRecords = useMemo(() => {
    if (!student) return [];
    const recordedKeys = new Set(subjectGroups.map((g) => g.subjectKey));
    const map = new Map<string, string>();
    const add = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = normalizeSubjectKey(clean);
      if (!recordedKeys.has(key) && !map.has(key)) {
        map.set(key, clean);
      }
    };

    const configuredMap = new Map<string, ExamSubject>();
    examSubjects.forEach((es) => {
      const key = normalizeSubjectKey(es.name);
      if (key && !configuredMap.has(key)) configuredMap.set(key, es);
      if (doesClassMatchExamSubject(student.classId, es, schoolClasses)) {
        add(es.name);
      }
    });
    teachers
      .filter((t) => t.status === 'aktif')
      .forEach((t) =>
        (t.subjects || []).forEach((s) => {
          const configured = configuredMap.get(normalizeSubjectKey(s));
          if (doesClassMatchExamSubject(student.classId, configured, schoolClasses)) {
            add(s);
          }
        })
      );

    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [student, subjectGroups, examSubjects, schoolClasses, teachers]);

  const kpis = useMemo(() => {
    let remedialCount = 0;
    let passedCount = 0;
    let violationCount = 0;
    subjectGroups.forEach((g) => {
      remedialCount += g.remedialCount;
      passedCount += g.passedCount;
      violationCount += g.violationCount;
    });
    return {
      subjectCount: subjectGroups.length,
      remedialCount,
      passedCount,
      violationCount,
    };
  }, [subjectGroups]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjectGroups
      .filter((g) => {
        if (selectedSubject !== 'all' && g.subjectKey !== normalizeSubjectKey(selectedSubject)) {
          return false;
        }
        return true;
      })
      .map((g) => {
        const filteredRows = g.records.filter((rec) => {
          const isLulus = rec.score >= g.passingGrade;
          if (statusFilter === 'remedial' && isLulus) return false;
          if (statusFilter === 'lulus' && !isLulus) return false;
          if (statusFilter === 'pelanggaran' && !hasRemedialViolation(rec.violation)) return false;
          if (!q) return true;
          return (
            g.subjectName.toLowerCase().includes(q) ||
            (rec.violation || '').toLowerCase().includes(q) ||
            (rec.notes || '').toLowerCase().includes(q) ||
            (rec.createdBy || '').toLowerCase().includes(q)
          );
        });
        return { ...g, records: filteredRows };
      })
      .filter((g) => g.records.length > 0);
  }, [subjectGroups, selectedSubject, statusFilter, searchQuery]);

  if (!student) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
        <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Data Siswa Tidak Ditemukan</h2>
        <p className="text-xs text-slate-500">
          Akun Anda belum terhubung ke data siswa aktif.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950 text-white p-5 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
              Remedial &amp; Nilai Per Mapel
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/15 text-emerald-100 text-[11px] font-bold">
              Kelas {student.classId}
            </span>
          </div>
          <h2 className="text-xl font-black mt-1.5">{student.name}</h2>
          <p className="text-xs text-emerald-200 font-mono">
            NIS: {student.nis} · Ringkasan nilai remedial &amp; catatan pelanggaran per mata pelajaran
          </p>
        </div>

        <div className="bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 shrink-0">
          <Lock className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-emerald-100">Data Pribadi Terkunci</span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Mapel Tercatat
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {kpis.subjectCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">
            Perlu Remedial
          </p>
          <p className="text-2xl font-bold text-rose-600 tabular-nums mt-1">
            {kpis.remedialCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">
            Lulus / Tuntas
          </p>
          <p className="text-2xl font-bold text-emerald-600 tabular-nums mt-1">
            {kpis.passedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">
            Catatan Pelanggaran
          </p>
          <p className="text-2xl font-bold text-amber-600 tabular-nums mt-1">
            {kpis.violationCount}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari mapel atau pelanggaran..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-56"
            />
          </div>

          <div className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Semua Mata Pelajaran</option>
              {subjectGroups.map((g) => (
                <option key={g.subjectKey} value={g.subjectName}>
                  {g.subjectName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200 self-start lg:self-auto">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'remedial', label: 'Remedial' },
              { id: 'lulus', label: 'Lulus' },
              { id: 'pelanggaran', label: 'Pelanggaran' },
            ] as { id: StatusFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Per-Subject Grouped Sections */}
      {subjectGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">
            Belum Ada Data Remedial atau Pelanggaran
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Saat guru mata pelajaran atau admin menginputkan nilai remedial maupun catatan pelanggaran atas nama Anda, datanya akan tampil terstruktur per mata pelajaran di halaman ini.
          </p>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Tidak ada catatan remedial yang sesuai filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map((group) => (
            <div
              key={group.subjectKey}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              {/* Subject Card Header */}
              <div className="px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      group.remedialCount > 0
                        ? 'bg-rose-100 text-rose-700 border border-rose-200'
                        : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    <BookMarked className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {group.subjectName}
                    </h3>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Batas Nilai Lulus: <span className="font-mono font-bold text-slate-700">{group.passingGrade}</span>
                      {' · '}
                      {group.records.length} Catatan
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {group.remedialCount > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold tabular-nums">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {group.remedialCount} Perlu Remedial
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Tuntas / Lulus
                    </span>
                  )}
                  {group.violationCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold tabular-nums">
                      {group.violationCount} Pelanggaran
                    </span>
                  )}
                </div>
              </div>

              {/* Records Table for this Subject */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5 w-14">No</th>
                      <th className="px-4 py-2.5 text-right w-24">Nilai</th>
                      <th className="px-4 py-2.5 text-right w-24">Batas Lulus</th>
                      <th className="px-4 py-2.5 w-28">Status</th>
                      <th className="px-4 py-2.5">Pelanggaran</th>
                      <th className="px-4 py-2.5">Catatan</th>
                      <th className="px-4 py-2.5">Guru Pengampu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {group.records.map((rec, idx) => {
                      const threshold = getPassingGradeForSubject(rec.subject, config);
                      const isLulus = rec.score >= threshold;
                      const violationFlag = hasRemedialViolation(rec.violation);
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono text-slate-500">
                            {rec.no ?? idx + 1}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-extrabold text-sm">
                            <span className={isLulus ? 'text-emerald-700' : 'text-rose-600'}>
                              {rec.score}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                            {threshold}
                          </td>
                          <td className="px-4 py-2.5">
                            {isLulus ? (
                              <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                                LULUS
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                                REMEDIAL
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {violationFlag ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                {rec.violation}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {rec.notes || '-'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 font-medium">
                            {rec.createdBy || '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Other Subjects Without Remedial Records */}
      {cleanSubjectsWithoutRecords.length > 0 && selectedSubject === 'all' && statusFilter === 'all' && !searchQuery.trim() && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <ClipboardList className="w-4 h-4 text-emerald-600" />
            <span>Mata Pelajaran Lain Tanpa Catatan Remedial ({cleanSubjectsWithoutRecords.length})</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cleanSubjectsWithoutRecords.map((subName) => (
              <span
                key={subName}
                className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[11px] font-medium"
              >
                {subName}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
