import React, { useMemo, useState } from 'react';
import {
  AttendanceRecord,
  ExamSubject,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  Student,
  Teacher,
} from '../../types';
import {
  MONTH_NAMES_ID,
  computeStudentMonthMatrix,
  parseYmd,
} from '../../services/exportService';
import {
  isSubjectAttendanceCategoryId,
  normalizeSubjectKey,
  toSubjectCategoryId,
} from '../../utils/subjectAttendance';
import {
  getPassingGradeForSubject,
  groupStudentRemedialBySubject,
  hasRemedialViolation,
} from '../../utils/remedial';
import { doesClassMatchExamSubject } from '../Exam/examUtils';
import {
  BookMarked,
  ChevronRight,
  ArrowLeft,
  Calendar,
  Lock,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  ClipboardList,
  AlertTriangle,
} from 'lucide-react';

interface StudentSubjectRecapViewProps {
  student: Student | null;
  subjectRecords: AttendanceRecord[];
  teachers?: Teacher[];
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
  remedialRecords?: RemedialRecord[];
  remedialConfig?: RemedialConfig;
}

export function StudentSubjectRecapView({
  student,
  subjectRecords,
  teachers = [],
  examSubjects = [],
  schoolClasses = [],
  remedialRecords = [],
  remedialConfig = { defaultPassingGrade: 75, subjectPassingGrades: {} },
}: StudentSubjectRecapViewProps) {
  const now = new Date();
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [viewMode, setViewMode] = useState<'monthly' | 'all'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());

  // STRICT INDIVIDUAL PRIVACY: only records belonging exclusively to this student ID
  const mySubjectRecords = useMemo(() => {
    if (!student) return [];
    return subjectRecords.filter(
      (r) => r.studentId === student.id && isSubjectAttendanceCategoryId(r.categoryId)
    );
  }, [subjectRecords, student]);

  const remedialBySubjectKey = useMemo(() => {
    const groups = groupStudentRemedialBySubject(remedialRecords, student, remedialConfig);
    return new Map(groups.map((g) => [g.subjectKey, g]));
  }, [remedialRecords, student, remedialConfig]);

  // Distinct subject names available for this student
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    const addSubject = (rawName?: string) => {
      const clean = (rawName || '').trim();
      if (!clean) return;
      const key = normalizeSubjectKey(clean);
      if (!map.has(key)) {
        map.set(key, clean);
      }
    };

    mySubjectRecords.forEach((r) => {
      const fallback = r.categoryId.replace(/^mapel-/, '').replace(/-/g, ' ');
      addSubject(r.categoryName || fallback);
    });

    remedialBySubjectKey.forEach((g) => addSubject(g.subjectName));

    if (student) {
      const configuredMap = new Map<string, ExamSubject>();
      examSubjects.forEach((es) => {
        const key = normalizeSubjectKey(es.name);
        if (key && !configuredMap.has(key)) configuredMap.set(key, es);
        if (doesClassMatchExamSubject(student.classId, es, schoolClasses)) {
          addSubject(es.name);
        }
      });

      teachers
        .filter((t) => t.status === 'aktif')
        .forEach((t) =>
          (t.subjects || []).forEach((s) => {
            const configured = configuredMap.get(normalizeSubjectKey(s));
            if (doesClassMatchExamSubject(student.classId, configured, schoolClasses)) {
              addSubject(s);
            }
          })
        );
    }

    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [mySubjectRecords, remedialBySubjectKey, examSubjects, schoolClasses, teachers, student]);

  const filteredSubjectList = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return availableSubjects;
    return availableSubjects.filter((s) => s.toLowerCase().includes(q));
  }, [availableSubjects, subjectSearch]);

  const selectedCategoryId = useMemo(
    () => (selectedSubject ? toSubjectCategoryId(selectedSubject) : ''),
    [selectedSubject]
  );

  // Records strictly for the single student AND the clicked subject
  const myRecordsForSubject = useMemo(() => {
    if (!selectedSubject) return [];
    const targetKey = normalizeSubjectKey(selectedSubject);
    return mySubjectRecords
      .filter(
        (r) =>
          r.categoryId === selectedCategoryId ||
          normalizeSubjectKey(r.categoryName || '') === targetKey
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  }, [mySubjectRecords, selectedSubject, selectedCategoryId]);

  const visibleRecords = useMemo(() => {
    if (viewMode === 'all') return myRecordsForSubject;
    return myRecordsForSubject.filter((r) => {
      const ymd = parseYmd(r.date);
      return Boolean(ymd && ymd.year === selectedYear && ymd.month === selectedMonth);
    });
  }, [myRecordsForSubject, viewMode, selectedYear, selectedMonth]);

  const monthlyComputation = useMemo(() => {
    if (!student || !selectedSubject) return null;
    const [comp] = computeStudentMonthMatrix(
      [student],
      myRecordsForSubject,
      selectedYear,
      selectedMonth,
      selectedCategoryId
    );
    return comp || null;
  }, [student, selectedSubject, myRecordsForSubject, selectedYear, selectedMonth, selectedCategoryId]);

  const summaryStats = useMemo(() => {
    if (viewMode === 'monthly' && monthlyComputation) {
      return {
        h: monthlyComputation.hadir,
        t: monthlyComputation.terlambat,
        i: monthlyComputation.izin,
        s: monthlyComputation.sakit,
        a: monthlyComputation.alpa,
        pct: monthlyComputation.percent,
      };
    }
    let h = 0;
    let t = 0;
    let i = 0;
    let s = 0;
    let a = 0;
    visibleRecords.forEach((r) => {
      if (r.status === 'hadir') h += 1;
      else if (r.status === 'terlambat') t += 1;
      else if (r.status === 'izin') i += 1;
      else if (r.status === 'sakit') s += 1;
      else if (r.status === 'alpa') a += 1;
    });
    const total = h + t + i + s + a;
    const pct = total > 0 ? Math.round(((h + t) / total) * 100) : 0;
    return { h, t, i, s, a, pct };
  }, [viewMode, monthlyComputation, visibleRecords]);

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

  const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();

  return (
    <div className="space-y-6">
      {/* Header Banner (Strictly Individual Student) */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950 text-white p-5 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
              Rekap Presensi Mapel · Pribadi
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/15 text-emerald-100 text-[11px] font-bold">
              Kelas {student.classId}
            </span>
          </div>
          <h2 className="text-xl font-black mt-1.5">{student.name}</h2>
          <p className="text-xs text-emerald-200 font-mono">
            NIS: {student.nis} · Hanya menampilkan data kehadiran pribadi Anda
          </p>
        </div>

        <div className="bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 shrink-0">
          <Lock className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-emerald-100">
            Privasi Individu Terkunci
          </span>
        </div>
      </div>

      {/* Stage 1: Subject List FIRST — Details only appear AFTER clicking a subject name */}
      {!selectedSubject ? (
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <BookMarked className="w-4 h-4 text-emerald-700" />
                <span>Pilih Nama Mata Pelajaran</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tekan salah satu nama mata pelajaran di bawah ini terlebih dahulu untuk memunculkan rekapan presensi pribadi Anda.
              </p>
            </div>

            {availableSubjects.length > 5 && (
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={subjectSearch}
                  onChange={(e) => setSubjectSearch(e.target.value)}
                  placeholder="Cari mata pelajaran..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            )}
          </div>

          {filteredSubjectList.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
              <BookMarked className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">
                Belum Ada Mata Pelajaran Tersedia
              </p>
              <p className="text-[11px] text-slate-500">
                Nama mata pelajaran akan muncul setelah guru atau admin mengaturnya.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredSubjectList.map((subjectName) => {
                const remGroup = remedialBySubjectKey.get(normalizeSubjectKey(subjectName));
                return (
                  <button
                    key={subjectName}
                    type="button"
                    onClick={() => setSelectedSubject(subjectName)}
                    className="group p-4 rounded-2xl bg-slate-50/70 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-400 text-left transition flex items-center justify-between gap-3 cursor-pointer shadow-2xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 group-hover:bg-emerald-700 group-hover:text-white flex items-center justify-center shrink-0 transition">
                        <BookMarked className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 truncate">
                          {subjectName}
                        </p>
                        <p className="text-[11px] text-slate-500 group-hover:text-emerald-700 truncate">
                          Tekan untuk lihat rekap presensi
                        </p>
                        {remGroup && (
                          <span
                            className={`inline-flex mt-1 px-2 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                              remGroup.remedialCount > 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {remGroup.remedialCount > 0
                              ? `Remedial (${remGroup.latestScore})`
                              : `Lulus (${remGroup.latestScore})`}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Stage 2: Subject Clicked -> Individual Recap Appears */
        <div className="space-y-5">
          {/* Top Bar: Back + Subject Switcher + Period Filter */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedSubject(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Daftar Mapel</span>
              </button>

              <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[10px] font-bold uppercase text-emerald-700">
                  Mata Pelajaran Terpilih
                </p>
                <p className="text-sm font-black text-emerald-950">{selectedSubject}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                title="Ganti Mata Pelajaran"
              >
                {availableSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>

              <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setViewMode('monthly')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    viewMode === 'monthly'
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  Per Bulan (1–31)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('all')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    viewMode === 'all' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                  }`}
                >
                  Semua Catatan
                </button>
              </div>

              {viewMode === 'monthly' && (
                <>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800"
                  >
                    {MONTH_NAMES_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800"
                  >
                    {[2024, 2025, 2026, 2027].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          {/* KPI Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
              <span className="text-[10px] font-bold uppercase text-emerald-700">Hadir (H)</span>
              <p className="text-xl font-black text-emerald-900">{summaryStats.h}</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-center">
              <span className="text-[10px] font-bold uppercase text-amber-700">Terlambat (T)</span>
              <p className="text-xl font-black text-amber-900">{summaryStats.t}</p>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-center">
              <span className="text-[10px] font-bold uppercase text-blue-700">Izin (I)</span>
              <p className="text-xl font-black text-blue-900">{summaryStats.i}</p>
            </div>
            <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-center">
              <span className="text-[10px] font-bold uppercase text-purple-700">Sakit (S)</span>
              <p className="text-xl font-black text-purple-900">{summaryStats.s}</p>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-center">
              <span className="text-[10px] font-bold uppercase text-rose-700">Alpa (A)</span>
              <p className="text-xl font-black text-rose-900">{summaryStats.a}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-900 text-white text-center">
              <span className="text-[10px] font-bold uppercase text-amber-400">% Hadir</span>
              <p className="text-xl font-black">{summaryStats.pct}%</p>
            </div>
          </div>

          {/* Remedial & Violation Block for Selected Subject (if any) */}
          {(() => {
            const remGroup = remedialBySubjectKey.get(normalizeSubjectKey(selectedSubject));
            if (!remGroup || remGroup.records.length === 0) return null;
            return (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <ClipboardList className="w-4 h-4 text-rose-600" />
                    <span>
                      Data Remedial &amp; Pelanggaran — {selectedSubject}
                    </span>
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    Batas Nilai Lulus: <b>{remGroup.passingGrade}</b>
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="p-3 w-12">No</th>
                        <th className="p-3 text-right">Nilai</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Pelanggaran</th>
                        <th className="p-3">Catatan</th>
                        <th className="p-3">Guru</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {remGroup.records.map((rec, idx) => {
                        const threshold = getPassingGradeForSubject(rec.subject, remedialConfig);
                        const isLulus = rec.score >= threshold;
                        const hasViol = hasRemedialViolation(rec.violation);
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="p-3 font-mono text-slate-500">{rec.no ?? idx + 1}</td>
                            <td className="p-3 text-right font-mono font-extrabold">
                              <span className={isLulus ? 'text-emerald-700' : 'text-rose-600'}>
                                {rec.score}
                              </span>
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  isLulus
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {isLulus ? 'LULUS' : 'REMEDIAL'}
                              </span>
                            </td>
                            <td className="p-3">
                              {hasViol ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  {rec.violation}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="p-3 text-slate-600">{rec.notes || '-'}</td>
                            <td className="p-3 text-slate-700 font-medium">
                              {rec.createdBy || '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* Individual 1-Row Monthly Matrix (1-31) */}
          {viewMode === 'monthly' && monthlyComputation && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-emerald-700" />
                  <span>
                    Matriks Presensi Individu · {selectedSubject} ({MONTH_NAMES_ID[selectedMonth - 1]}{' '}
                    {selectedYear})
                  </span>
                </h3>
                <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  {student.name}
                </span>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2 text-left min-w-[160px] border-r border-slate-200 bg-slate-100">
                        Nama Siswa
                      </th>
                      {Array.from({ length: 31 }).map((_, idx) => (
                        <th key={idx + 1} className="p-1.5 min-w-[26px] border-r border-slate-200">
                          {idx + 1}
                        </th>
                      ))}
                      <th className="p-1.5 border-r border-slate-200 bg-emerald-50 text-emerald-800">
                        H
                      </th>
                      <th className="p-1.5 border-r border-slate-200 bg-amber-50 text-amber-800">
                        T
                      </th>
                      <th className="p-1.5 border-r border-slate-200 bg-blue-50 text-blue-800">
                        I
                      </th>
                      <th className="p-1.5 border-r border-slate-200 bg-purple-50 text-purple-800">
                        S
                      </th>
                      <th className="p-1.5 border-r border-slate-200 bg-rose-50 text-rose-800">
                        A
                      </th>
                      <th className="p-1.5 bg-slate-900 text-amber-300">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-2 text-left font-bold text-slate-900 border-r border-slate-200 whitespace-nowrap bg-white">
                        {student.name}
                      </td>
                      {Array.from({ length: 31 }).map((_, idx) => {
                        const day = idx + 1;
                        const code =
                          day <= daysInMonth ? monthlyComputation.dayMap[day]?.code || '' : '';
                        const cls =
                          code === 'H'
                            ? 'bg-emerald-600 text-white font-bold'
                            : code === 'T'
                            ? 'bg-amber-500 text-white font-bold'
                            : code === 'I'
                            ? 'bg-blue-600 text-white font-bold'
                            : code === 'S'
                            ? 'bg-purple-600 text-white font-bold'
                            : code === 'A'
                            ? 'bg-rose-600 text-white font-bold'
                            : 'bg-white';
                        return (
                          <td
                            key={day}
                            className={`p-1.5 font-mono border-r border-slate-100 ${cls}`}
                          >
                            {code}
                          </td>
                        );
                      })}
                      <td className="p-1.5 font-bold text-emerald-800 bg-emerald-50/50 border-r border-slate-100">
                        {monthlyComputation.hadir}
                      </td>
                      <td className="p-1.5 font-bold text-amber-800 bg-amber-50/50 border-r border-slate-100">
                        {monthlyComputation.terlambat}
                      </td>
                      <td className="p-1.5 font-bold text-blue-800 bg-blue-50/50 border-r border-slate-100">
                        {monthlyComputation.izin}
                      </td>
                      <td className="p-1.5 font-bold text-purple-800 bg-purple-50/50 border-r border-slate-100">
                        {monthlyComputation.sakit}
                      </td>
                      <td className="p-1.5 font-bold text-rose-800 bg-rose-50/50 border-r border-slate-100">
                        {monthlyComputation.alpa}
                      </td>
                      <td className="p-1.5 font-black text-slate-900 bg-slate-100">
                        {monthlyComputation.percent}%
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Individual Meeting Log Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-emerald-700" />
                <span>
                  Riwayat Presensi {selectedSubject} — {student.name}
                </span>
              </span>
              <span className="font-mono text-slate-500">{visibleRecords.length} Pertemuan</span>
            </div>

            {visibleRecords.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-1">
                <CheckCircle2 className="w-7 h-7 text-slate-300 mx-auto" />
                <p>
                  Belum ada catatan presensi untuk mata pelajaran <b>{selectedSubject}</b> pada
                  periode ini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3 w-10 text-center">No</th>
                      <th className="p-3">Tanggal</th>
                      <th className="p-3">Waktu</th>
                      <th className="p-3">Nama Siswa</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Guru Pengampu</th>
                      <th className="p-3">Catatan / Materi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {visibleRecords.map((rec, idx) => (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="p-3 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-slate-800">{rec.date}</td>
                        <td className="p-3 font-mono text-slate-600">{rec.time} WIB</td>
                        <td className="p-3 font-bold text-slate-900">{student.name}</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              rec.status === 'hadir'
                                ? 'bg-emerald-100 text-emerald-800'
                                : rec.status === 'terlambat'
                                ? 'bg-amber-100 text-amber-800'
                                : rec.status === 'izin'
                                ? 'bg-blue-100 text-blue-800'
                                : rec.status === 'sakit'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {rec.status}
                          </span>
                        </td>
                        <td className="p-3 text-slate-700 font-medium">
                          {rec.verifiedBy || '-'}
                        </td>
                        <td className="p-3 text-slate-600">{rec.notes || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
