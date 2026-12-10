import { useState, useMemo } from 'react';
import {
  Student,
  AttendanceRecord,
  AttendanceCategory,
  LetterheadConfig,
  ExportCustomOptions,
  ExamSubject,
  SchoolClass,
} from '../../types';
import {
  ExportService,
  MONTH_NAMES_ID,
  computeStudentMonthMatrix,
} from '../../services/exportService';
import { normalizeSubjectKey } from '../../utils/subjectAttendance';
import { doesClassMatchExamSubject } from '../Exam/examUtils';
import { LetterheadEditorModal } from './LetterheadEditorModal';
import { StudentAnnualRecapModal } from './StudentAnnualRecapModal';
import {
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
  Users,
  Award,
  AlertCircle,
  TrendingUp,
  Settings2,
  ExternalLink,
  CheckSquare,
  Square,
  User,
  CalendarRange,
  Download,
  Search,
} from 'lucide-react';

interface MonthlyRecapMatrixProps {
  students: Student[];
  records: AttendanceRecord[];
  categories: AttendanceCategory[];
  letterhead: LetterheadConfig;
  onUpdateLetterhead: (letterhead: LetterheadConfig) => void;
  userRole?: string;
  lockedClassId?: string;
  subjectMode?: boolean;
  subjectOwnerName?: string;
  assignedSubjectNames?: string[];
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
}

type RecapViewMode = 'bulanan' | 'persiswa' | 'periode';
type PeriodScope = 'ganjil' | 'genap' | 'tahunan';

export function MonthlyRecapMatrix({
  students,
  records,
  categories,
  letterhead,
  onUpdateLetterhead,
  userRole = 'super_admin',
  lockedClassId,
  subjectMode = false,
  subjectOwnerName,
  assignedSubjectNames = [],
  examSubjects = [],
  schoolClasses = [],
}: MonthlyRecapMatrixProps) {
  const isSuperAdmin = userRole === 'super_admin';
  const now = new Date();
  const [viewMode, setViewMode] = useState<RecapViewMode>('bulanan');

  // Shared filters
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedClass, setSelectedClass] = useState<string>(lockedClassId || 'all');
  const [selectedCategory, setSelectedCategory] = useState<string>(
    subjectMode && categories.length === 1 ? categories[0].id : 'all'
  );

  // Row selection checkboxes for bulk export
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());

  // Per-student month range state
  const [rangeStudentId, setRangeStudentId] = useState<string>('');
  const [rangeStartMonth, setRangeStartMonth] = useState<number>(1);
  const [rangeEndMonth, setRangeEndMonth] = useState<number>(Math.max(1, now.getMonth() + 1));
  const [rangeYear, setRangeYear] = useState<number>(now.getFullYear());
  const [perSiswaScope, setPerSiswaScope] = useState<'single' | 'selected' | 'class' | 'all'>('single');
  const [perSiswaClassId, setPerSiswaClassId] = useState<string>(lockedClassId || '');
  const [perSiswaSearch, setPerSiswaSearch] = useState<string>('');

  // Semester / Annual view state
  const [periodScope, setPeriodScope] = useState<PeriodScope>('ganjil');
  const [academicStartYear, setAcademicStartYear] = useState<number>(
    now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1
  );
  const [activePeriodTabIdx, setActivePeriodTabIdx] = useState<number>(0);

  const [isLetterheadModalOpen, setIsLetterheadModalOpen] = useState(false);
  const [selectedStudentForYear, setSelectedStudentForYear] = useState<Student | null>(null);

  const [exportOptions, setExportOptions] = useState<ExportCustomOptions>({
    includeNis: true,
    includeNisn: true,
    includeClass: true,
    includeHadir: true,
    includeTerlambat: true,
    includeIzin: true,
    includeSakit: true,
    includeAlpa: true,
    includePercentage: true,
    includeNotes: true,
    reportTitle: subjectMode
      ? 'LAPORAN REKAPITULASI KEHADIRAN MATA PELAJARAN (TGL 1–31)'
      : 'LAPORAN REKAPITULASI KEHADIRAN SISWA BULANAN (TGL 1–31)',
    periodLabel: '',
  });

  const effectiveSelectedCategory = useMemo(() => {
    if (!subjectMode) return selectedCategory;
    if (selectedCategory === 'all') return 'all';
    return categories.some((c) => c.id === selectedCategory)
      ? selectedCategory
      : categories.length === 1
      ? categories[0].id
      : 'all';
  }, [subjectMode, selectedCategory, categories]);

  const scopedStudents = useMemo(() => {
    if (!subjectMode || examSubjects.length === 0) return students;
    const examMap = new Map<string, ExamSubject>();
    examSubjects.forEach((es) => {
      const k = normalizeSubjectKey(es.name);
      if (k && !examMap.has(k)) examMap.set(k, es);
    });

    const targetCategories =
      effectiveSelectedCategory === 'all'
        ? categories
        : categories.filter((c) => c.id === effectiveSelectedCategory);

    if (targetCategories.length === 0) return students;

    return students.filter((s) =>
      targetCategories.some((cat) => {
        const es = examMap.get(normalizeSubjectKey(cat.name));
        return doesClassMatchExamSubject(s.classId, es, schoolClasses);
      })
    );
  }, [subjectMode, examSubjects, schoolClasses, students, categories, effectiveSelectedCategory]);

  const classes = useMemo(() => {
    const set = new Set(scopedStudents.map((s) => s.classId));
    return Array.from(set).sort();
  }, [scopedStudents]);

  const effectiveClass =
    lockedClassId ||
    (selectedClass === 'all' || classes.includes(selectedClass) ? selectedClass : 'all');

  const filteredStudents = useMemo(() => {
    return effectiveClass === 'all'
      ? scopedStudents
      : scopedStudents.filter((s) => s.classId === effectiveClass);
  }, [scopedStudents, effectiveClass]);

  const allowedCategoryIdSet = useMemo(
    () => new Set(categories.map((c) => c.id)),
    [categories]
  );

  const scopedRecords = useMemo(() => {
    if (!subjectMode) return records;
    return records.filter((r) => allowedCategoryIdSet.has(r.categoryId));
  }, [subjectMode, records, allowedCategoryIdSet]);

  const activeCategoryName =
    effectiveSelectedCategory === 'all'
      ? subjectMode
        ? `Semua Mapel (${categories.length})`
        : 'Semua Sesi'
      : categories.find((c) => c.id === effectiveSelectedCategory)?.name ||
        (subjectMode ? 'Mata Pelajaran' : 'Sesi');

  // Sync range student fallback cleanly
  const activeRangeStudent = useMemo(() => {
    return (
      filteredStudents.find((s) => s.id === rangeStudentId) ||
      filteredStudents[0] ||
      null
    );
  }, [filteredStudents, rangeStudentId]);

  const eligibleAllStudents = useMemo(() => {
    const base = lockedClassId ? filteredStudents : scopedStudents;
    return [...base].sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [lockedClassId, filteredStudents, scopedStudents]);

  const effectivePerSiswaClass = useMemo(() => {
    if (lockedClassId) return lockedClassId;
    if (effectiveClass !== 'all') return effectiveClass;
    return perSiswaClassId && classes.includes(perSiswaClassId) ? perSiswaClassId : classes[0] || '';
  }, [lockedClassId, effectiveClass, perSiswaClassId, classes]);

  const checkedEligibleStudents = useMemo(
    () => eligibleAllStudents.filter((s) => selectedStudentIds.has(s.id)),
    [eligibleAllStudents, selectedStudentIds]
  );

  const perSiswaPickerStudents = useMemo(() => {
    const q = perSiswaSearch.trim().toLowerCase();
    return filteredStudents
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.classId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [filteredStudents, perSiswaSearch]);

  const resolvedPerSiswaTarget = useMemo(() => {
    if (perSiswaScope === 'single') {
      return {
        students: activeRangeStudent ? [activeRangeStudent] : [],
        label: activeRangeStudent ? activeRangeStudent.name : 'Siswa',
      };
    }
    if (perSiswaScope === 'selected') {
      return {
        students: checkedEligibleStudents,
        label: `${checkedEligibleStudents.length}_Siswa_Terpilih`,
      };
    }
    if (perSiswaScope === 'class') {
      const clsStudents = eligibleAllStudents.filter((s) => s.classId === effectivePerSiswaClass);
      return {
        students: clsStudents,
        label: effectivePerSiswaClass ? `Kelas_${effectivePerSiswaClass}` : 'Per_Kelas',
      };
    }
    return {
      students: eligibleAllStudents,
      label: lockedClassId ? `Kelas_${lockedClassId}` : 'Semua_Kelas',
    };
  }, [
    perSiswaScope,
    activeRangeStudent,
    checkedEligibleStudents,
    eligibleAllStudents,
    effectivePerSiswaClass,
    lockedClassId,
  ]);

  const rangePeriods = useMemo(() => {
    const start = Math.min(rangeStartMonth, rangeEndMonth);
    const end = Math.max(rangeStartMonth, rangeEndMonth);
    const list: { year: number; month: number }[] = [];
    for (let m = start; m <= end; m++) {
      list.push({ year: rangeYear, month: m });
    }
    return list;
  }, [rangeStartMonth, rangeEndMonth, rangeYear]);

  const periodMonthsList = useMemo(() => {
    if (periodScope === 'ganjil') {
      return [7, 8, 9, 10, 11, 12].map((m) => ({ year: academicStartYear, month: m }));
    }
    if (periodScope === 'genap') {
      return [1, 2, 3, 4, 5, 6].map((m) => ({ year: academicStartYear + 1, month: m }));
    }
    return [
      ...[7, 8, 9, 10, 11, 12].map((m) => ({ year: academicStartYear, month: m })),
      ...[1, 2, 3, 4, 5, 6].map((m) => ({ year: academicStartYear + 1, month: m })),
    ];
  }, [periodScope, academicStartYear]);

  const periodTitleLabel = useMemo(() => {
    if (periodScope === 'ganjil') return `Semester Ganjil TA ${academicStartYear}/${academicStartYear + 1}`;
    if (periodScope === 'genap') return `Semester Genap TA ${academicStartYear}/${academicStartYear + 1}`;
    return `Tahun Ajaran ${academicStartYear}/${academicStartYear + 1}`;
  }, [periodScope, academicStartYear]);

  // Mode 1: Monthly Matrix (Tgl 1-31) strictly from real DB
  const { studentStats, overallAverage, perfectAttendanceCount, needAttentionCount } = useMemo(() => {
    const stats = computeStudentMonthMatrix(
      filteredStudents,
      scopedRecords,
      selectedYear,
      selectedMonth,
      effectiveSelectedCategory
    );

    let sumPercent = 0;
    let recordedStudents = 0;
    let perfectCount = 0;
    let attentionCount = 0;

    stats.forEach((item) => {
      if (item.totalRecorded > 0) {
        sumPercent += item.percent;
        recordedStudents++;
        if (item.percent === 100) perfectCount++;
        if (item.alpa >= 2 || item.percent < 75) attentionCount++;
      }
    });

    const avg = recordedStudents > 0 ? Math.round(sumPercent / recordedStudents) : 0;

    return {
      studentStats: stats,
      overallAverage: avg,
      perfectAttendanceCount: perfectCount,
      needAttentionCount: attentionCount,
    };
  }, [filteredStudents, scopedRecords, selectedYear, selectedMonth, effectiveSelectedCategory]);

  // Mode 2: Per-Student Range Data
  const rangeStudentRows = useMemo(() => {
    if (!activeRangeStudent) return [];
    return rangePeriods.map((p) => {
      const [comp] = computeStudentMonthMatrix(
        [activeRangeStudent],
        scopedRecords,
        p.year,
        p.month,
        effectiveSelectedCategory
      );
      return { year: p.year, month: p.month, label: `${MONTH_NAMES_ID[p.month - 1]} ${p.year}`, comp };
    });
  }, [activeRangeStudent, rangePeriods, scopedRecords, effectiveSelectedCategory]);

  const rangeTotals = useMemo(() => {
    return rangeStudentRows.reduce(
      (acc, r) => {
        acc.hadir += r.comp.hadir;
        acc.terlambat += r.comp.terlambat;
        acc.izin += r.comp.izin;
        acc.sakit += r.comp.sakit;
        acc.alpa += r.comp.alpa;
        return acc;
      },
      { hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0 }
    );
  }, [rangeStudentRows]);

  // Mode 3: Active month matrix inside Semester / Year view
  const safePeriodTabIdx = Math.min(activePeriodTabIdx, Math.max(0, periodMonthsList.length - 1));
  const activePeriodMonth = periodMonthsList[safePeriodTabIdx] || periodMonthsList[0];

  const periodMonthMatrix = useMemo(() => {
    if (!activePeriodMonth) return [];
    return computeStudentMonthMatrix(
      filteredStudents,
      scopedRecords,
      activePeriodMonth.year,
      activePeriodMonth.month,
      effectiveSelectedCategory
    );
  }, [filteredStudents, scopedRecords, activePeriodMonth, effectiveSelectedCategory]);

  const periodSummaryTotals = useMemo(() => {
    const map = new Map<
      string,
      { student: Student; h: number; t: number; i: number; s: number; a: number }
    >();
    filteredStudents.forEach((st) => map.set(st.id, { student: st, h: 0, t: 0, i: 0, s: 0, a: 0 }));

    periodMonthsList.forEach((p) => {
      const monthList = computeStudentMonthMatrix(
        filteredStudents,
        scopedRecords,
        p.year,
        p.month,
        effectiveSelectedCategory
      );
      monthList.forEach((m) => {
        const entry = map.get(m.student.id);
        if (entry) {
          entry.h += m.hadir;
          entry.t += m.terlambat;
          entry.i += m.izin;
          entry.s += m.sakit;
          entry.a += m.alpa;
        }
      });
    });

    return Array.from(map.values()).map((entry) => {
      const total = entry.h + entry.t + entry.i + entry.s + entry.a;
      const present = entry.h + entry.t;
      const pct = total > 0 ? Math.round((present / total) * 100) : 0;
      return { ...entry, total, present, pct };
    });
  }, [filteredStudents, periodMonthsList, scopedRecords, effectiveSelectedCategory]);

  // Selection helpers
  const allVisibleSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedStudentIds.has(s.id));

  const selectedVisibleIds = useMemo(
    () => filteredStudents.filter((s) => selectedStudentIds.has(s.id)).map((s) => s.id),
    [filteredStudents, selectedStudentIds]
  );

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(filteredStudents.map((s) => s.id)));
    }
  };

  const toggleSelectStudent = (studentId: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  // Export handlers (aligned 100% with active filters & selected checkboxes)
  const handleExportClassExcel = () => {
    ExportService.exportMonthlyMatrixToExcel(
      filteredStudents,
      scopedRecords,
      selectedYear,
      selectedMonth,
      effectiveClass,
      activeCategoryName,
      letterhead,
      effectiveSelectedCategory
    );
  };

  const handleExportClassPdf = () => {
    ExportService.exportMonthlyRecapPdf(
      filteredStudents,
      scopedRecords,
      selectedYear,
      selectedMonth,
      effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
      activeCategoryName,
      letterhead,
      exportOptions,
      effectiveSelectedCategory
    );
  };

  const handleExportCheckedExcel = () => {
    if (selectedVisibleIds.length === 0) return;
    ExportService.exportMonthlyMatrixToExcel(
      filteredStudents,
      scopedRecords,
      selectedYear,
      selectedMonth,
      effectiveClass,
      activeCategoryName,
      letterhead,
      effectiveSelectedCategory,
      selectedVisibleIds
    );
  };

  const handleExportCheckedPdf = () => {
    if (selectedVisibleIds.length === 0) return;
    ExportService.exportMonthlyRecapPdf(
      filteredStudents,
      scopedRecords,
      selectedYear,
      selectedMonth,
      effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
      activeCategoryName,
      letterhead,
      exportOptions,
      effectiveSelectedCategory,
      selectedVisibleIds
    );
  };

  const handleExportSingleStudentMonthExcel = (student: Student) => {
    ExportService.exportMonthlyMatrixToExcel(
      [student],
      scopedRecords,
      selectedYear,
      selectedMonth,
      'all',
      activeCategoryName,
      letterhead,
      effectiveSelectedCategory,
      [student.id],
      student.name.replace(/\s+/g, '_')
    );
  };

  const handleExportSingleStudentMonthPdf = (student: Student) => {
    ExportService.exportMonthlyRecapPdf(
      [student],
      scopedRecords,
      selectedYear,
      selectedMonth,
      student.classId,
      activeCategoryName,
      letterhead,
      exportOptions,
      effectiveSelectedCategory,
      [student.id],
      student.name.replace(/\s+/g, '_')
    );
  };

  const daysInSelectedMonth = useMemo(
    () => new Date(selectedYear, selectedMonth, 0).getDate(),
    [selectedYear, selectedMonth]
  );

  const renderStatusBadge = (code: string) => {
    if (code === 'H') return 'bg-emerald-600 text-white font-bold';
    if (code === 'T') return 'bg-amber-500 text-white font-bold';
    if (code === 'I') return 'bg-blue-600 text-white font-bold';
    if (code === 'S') return 'bg-purple-600 text-white font-bold';
    if (code === 'A') return 'bg-rose-600 text-white font-bold';
    return '';
  };

  if (subjectMode && categories.length === 0) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-amber-200 shadow-sm text-center space-y-2.5 max-w-2xl mx-auto">
        <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="text-lg font-extrabold text-slate-900">
          Mata Pelajaran Belum Dipilihkan Admin
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          Menu Rekap Presensi Mata Pelajaran hanya menampilkan mata pelajaran yang telah ditetapkan untuk Anda oleh Super Admin di menu <b>Kelola Guru</b>. Silakan hubungi Admin untuk menambahkan mata pelajaran yang Anda ampu.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
              {subjectMode
                ? `Rekap Presensi Mata Pelajaran${subjectOwnerName ? ` · ${subjectOwnerName}` : ''}`
                : `Laporan Otomatis ${letterhead.schoolName}`}
            </span>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              {subjectMode
                ? 'Rekapitulasi Kehadiran Mata Pelajaran (Tanggal 1–31)'
                : 'Matriks & Rekapitulasi Kehadiran (Tanggal 1–31)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {subjectMode
                ? `Khusus mata pelajaran yang dipilihkan oleh Admin (${assignedSubjectNames.join(', ') || activeCategoryName}). Ekspor Excel & PDF mengikuti pilihan mapel, kelas, dan siswa.`
                : 'Tanggal tanpa input presensi ditampilkan kosong. Ekspor menyesuaikan kelas, sesi, dan siswa yang diceklis.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <button
                onClick={() => setIsLetterheadModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition cursor-pointer"
                title="Edit Kop Surat, Logo & Kolom Export"
              >
                <Settings2 className="w-4 h-4 text-emerald-700" />
                <span>Edit Kop &amp; Kolom</span>
              </button>
            )}

            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition cursor-pointer"
            >
              <Printer className="w-4 h-4 text-slate-600" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Sub-view mode tabs */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setViewMode('bulanan')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'bulanan'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Matriks Bulanan (1–31)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('persiswa')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'persiswa'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Per-Siswa (Rentang Bulan)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('periode')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'periode'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>Rekap Semester &amp; Tahunan</span>
            </button>
          </div>

          {/* Shared Class + Category Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {lockedClassId ? (
              <span className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-900">
                Kelas {lockedClassId}
              </span>
            ) : (
              <select
                value={effectiveClass}
                onChange={(e) => {
                  setSelectedClass(e.target.value);
                  setSelectedStudentIds(new Set());
                }}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
              >
                <option value="all">Semua Rombel Kelas</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    Kelas {c}
                  </option>
                ))}
              </select>
            )}

            <select
              value={effectiveSelectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950"
            >
              {categories.length !== 1 && (
                <option value="all">
                  {subjectMode ? `Semua Mapel Diampu (${categories.length})` : 'Semua Sesi & Sholat'}
                </option>
              )}
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {subjectMode ? `Mapel: ${c.name}` : c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ======================================================= */}
      {/* VIEW 1: MATRIKS BULANAN (1-31) + MASSAL CEKLIS EXPORT   */}
      {/* ======================================================= */}
      {viewMode === 'bulanan' && (
        <>
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Bulan Periode
                </label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  {MONTH_NAMES_ID.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Tahun
                </label>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  {[2024, 2025, 2026, 2027].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedVisibleIds.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportCheckedExcel}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Export Terceklis XLS ({selectedVisibleIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCheckedPdf}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-800 hover:bg-amber-900 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Export Terceklis PDF ({selectedVisibleIds.length})</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleExportClassExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
                <span>
                  Download {effectiveClass === 'all' ? 'Semua Kelas' : `Kelas ${effectiveClass}`} (.XLSX)
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportClassPdf}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-amber-300" />
                <span>Download PDF Resmi</span>
              </button>
            </div>
          </div>

          {/* Analytics KPI Mini Dashboard */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-white border border-emerald-100 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-400">Rata-rata Kehadiran</span>
                <p className="text-2xl font-black text-emerald-800 mt-0.5 tabular-nums">{overallAverage}%</p>
                <p className="text-[11px] text-emerald-600 font-medium">
                  Bulan {MONTH_NAMES_ID[selectedMonth - 1]} {selectedYear}
                </p>
              </div>
              <div className="p-3 bg-emerald-50 rounded-xl text-emerald-600">
                <TrendingUp className="w-6 h-6" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-blue-100 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-400">Siswa Terdata</span>
                <p className="text-2xl font-black text-slate-800 mt-0.5 tabular-nums">{filteredStudents.length}</p>
                <p className="text-[11px] text-slate-500 font-medium">
                  {effectiveClass === 'all' ? 'Seluruh Rombel' : `Kelas ${effectiveClass}`}
                </p>
              </div>
              <div className="p-3 bg-blue-50 rounded-xl text-blue-600">
                <Users className="w-6 h-6" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-amber-100 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-400">Kehadiran 100%</span>
                <p className="text-2xl font-black text-amber-700 mt-0.5 tabular-nums">
                  {perfectAttendanceCount} Siswa
                </p>
                <p className="text-[11px] text-amber-600 font-medium">Berdasarkan data terinput</p>
              </div>
              <div className="p-3 bg-amber-50 rounded-xl text-amber-600">
                <Award className="w-6 h-6" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-rose-100 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-400">Perlu Pembinaan</span>
                <p className="text-2xl font-black text-rose-700 mt-0.5 tabular-nums">
                  {needAttentionCount} Siswa
                </p>
                <p className="text-[11px] text-rose-600 font-medium">Alpa &ge; 2 atau &lt; 75%</p>
              </div>
              <div className="p-3 bg-rose-50 rounded-xl text-rose-600">
                <AlertCircle className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs px-2">
            <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-600">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Keterangan:</span>
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded flex items-center justify-center font-bold bg-emerald-600 text-white text-[10px]">H</span>
                <span>Hadir</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded flex items-center justify-center font-bold bg-amber-500 text-white text-[10px]">T</span>
                <span>Telat</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded flex items-center justify-center font-bold bg-blue-600 text-white text-[10px]">I</span>
                <span>Izin</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded flex items-center justify-center font-bold bg-purple-600 text-white text-[10px]">S</span>
                <span>Sakit</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 h-4 rounded flex items-center justify-center font-bold bg-rose-600 text-white text-[10px]">A</span>
                <span>Alpa</span>
              </span>
              <span className="text-[11px] text-slate-400">(Sel kosong = belum ada inputan)</span>
            </div>

            <p className="text-emerald-800 font-semibold text-[11px]">
              Ceklis baris siswa untuk export massal, atau klik ikon unduh untuk export individu.
            </p>
          </div>

          {/* Full 1-31 Matrix Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 select-none">
                  <tr>
                    <th className="p-2 text-center sticky left-0 bg-slate-100 z-10 w-8 border-r border-slate-200">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        title={allVisibleSelected ? 'Batal Pilih Semua' : 'Pilih Semua Siswa'}
                        className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-700 mx-auto" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 mx-auto" />
                        )}
                      </button>
                    </th>
                    <th className="p-2 text-center sticky left-8 bg-slate-100 z-10 w-9 border-r border-slate-200">
                      No
                    </th>
                    <th className="p-2 sticky left-[68px] bg-slate-100 z-10 min-w-[155px] border-r border-slate-200">
                      Nama Siswa
                    </th>
                    <th className="p-2 text-center bg-slate-100 min-w-[65px] border-r border-slate-200">
                      Kelas
                    </th>

                    {Array.from({ length: 31 }).map((_, i) => {
                      const dayNum = i + 1;
                      const outOfMonth = dayNum > daysInSelectedMonth;
                      const dateObj = !outOfMonth
                        ? new Date(selectedYear, selectedMonth - 1, dayNum)
                        : null;
                      const isWeekend =
                        dateObj !== null && (dateObj.getDay() === 0 || dateObj.getDay() === 6);

                      return (
                        <th
                          key={dayNum}
                          className={`p-1 text-center min-w-[24px] border-r border-slate-200 ${
                            outOfMonth
                              ? 'bg-slate-200/40 text-slate-400'
                              : isWeekend
                              ? 'bg-slate-200/70 text-rose-700 font-extrabold'
                              : ''
                          }`}
                        >
                          {dayNum}
                        </th>
                      );
                    })}

                    <th className="p-2 text-center bg-emerald-100 text-emerald-900 border-r border-slate-200">H</th>
                    <th className="p-2 text-center bg-amber-100 text-amber-900 border-r border-slate-200">T</th>
                    <th className="p-2 text-center bg-blue-100 text-blue-900 border-r border-slate-200">I</th>
                    <th className="p-2 text-center bg-purple-100 text-purple-900 border-r border-slate-200">S</th>
                    <th className="p-2 text-center bg-rose-100 text-rose-900 border-r border-slate-200">A</th>
                    <th className="p-2 text-center bg-slate-200 text-slate-900 min-w-[58px]">%</th>
                    <th className="p-2 text-center bg-slate-100 text-slate-700 min-w-[74px]">Individu</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {studentStats.map((item, idx) => {
                    const checked = selectedStudentIds.has(item.student.id);
                    return (
                      <tr
                        key={item.student.id}
                        className={`transition ${checked ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}`}
                      >
                        <td className="p-2 text-center sticky left-0 bg-white z-10 border-r border-slate-100">
                          <button
                            type="button"
                            onClick={() => toggleSelectStudent(item.student.id)}
                            className="cursor-pointer"
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-emerald-700 mx-auto" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300 mx-auto" />
                            )}
                          </button>
                        </td>
                        <td className="p-2 text-center font-mono text-slate-400 sticky left-8 bg-white z-10 border-r border-slate-100">
                          {idx + 1}
                        </td>
                        <td
                          onClick={() => setSelectedStudentForYear(item.student)}
                          className="p-2 font-semibold text-slate-900 sticky left-[68px] bg-white z-10 border-r border-slate-100 cursor-pointer hover:text-emerald-700 group"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="line-clamp-1 group-hover:underline">{item.student.name}</span>
                            <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-emerald-600 flex-shrink-0" />
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 font-normal">
                            NIS: {item.student.nis}
                          </div>
                        </td>
                        <td className="p-2 text-center font-bold border-r border-slate-100">
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-700">
                            {item.student.classId}
                          </span>
                        </td>

                        {Array.from({ length: 31 }).map((_, i) => {
                          const dayNum = i + 1;
                          const info = item.dayMap[dayNum];
                          const code = info?.code || '';
                          const cellBg = renderStatusBadge(code);

                          return (
                            <td
                              key={dayNum}
                              className={`p-1 text-center font-mono text-[10px] border-r border-slate-100 ${
                                cellBg || (dayNum > daysInSelectedMonth ? 'bg-slate-50/70' : '')
                              }`}
                              title={info?.notes || `${item.student.name} - Tgl ${dayNum}${code ? `: ${code}` : ''}`}
                            >
                              {code}
                            </td>
                          );
                        })}

                        <td className="p-2 text-center font-bold text-emerald-800 bg-emerald-50/50 border-r border-slate-100">
                          {item.hadir}
                        </td>
                        <td className="p-2 text-center font-bold text-amber-800 bg-amber-50/50 border-r border-slate-100">
                          {item.terlambat}
                        </td>
                        <td className="p-2 text-center font-bold text-blue-800 bg-blue-50/50 border-r border-slate-100">
                          {item.izin}
                        </td>
                        <td className="p-2 text-center font-bold text-purple-800 bg-purple-50/50 border-r border-slate-100">
                          {item.sakit}
                        </td>
                        <td className="p-2 text-center font-bold text-rose-800 bg-rose-50/50 border-r border-slate-100">
                          {item.alpa}
                        </td>
                        <td className="p-2 text-center font-bold font-mono text-slate-900 bg-slate-50 border-r border-slate-100">
                          {item.percent}%
                        </td>
                        <td className="p-1.5 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleExportSingleStudentMonthExcel(item.student)}
                              title={`Download Excel ${item.student.name}`}
                              className="p-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportSingleStudentMonthPdf(item.student)}
                              title={`Download PDF ${item.student.name}`}
                              className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ======================================================= */}
      {/* VIEW 2: REKAP PER-SISWA (RENTANG BULAN DAPAT DIPILIH)    */}
      {/* ======================================================= */}
      {viewMode === 'persiswa' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px]">
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Pratinjau Tabel Siswa
                  </label>
                  <select
                    value={activeRangeStudent?.id || ''}
                    onChange={(e) => setRangeStudentId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {filteredStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.classId} · {s.nis})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Dari Bulan
                  </label>
                  <select
                    value={rangeStartMonth}
                    onChange={(e) => setRangeStartMonth(Number(e.target.value))}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                  >
                    {MONTH_NAMES_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Sampai Bulan
                  </label>
                  <select
                    value={rangeEndMonth}
                    onChange={(e) => setRangeEndMonth(Number(e.target.value))}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                  >
                    {MONTH_NAMES_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Tahun
                  </label>
                  <select
                    value={rangeYear}
                    onChange={(e) => setRangeYear(Number(e.target.value))}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                  >
                    {[2024, 2025, 2026, 2027].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={resolvedPerSiswaTarget.students.length === 0}
                  onClick={() =>
                    ExportService.exportBatchStudentsMonthRangeToExcel(
                      resolvedPerSiswaTarget.students,
                      scopedRecords,
                      rangePeriods,
                      resolvedPerSiswaTarget.label,
                      effectiveSelectedCategory,
                      activeCategoryName,
                      letterhead
                    )
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer transition"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>
                    Export Excel Per-Siswa ({resolvedPerSiswaTarget.students.length})
                  </span>
                </button>
                <button
                  type="button"
                  disabled={resolvedPerSiswaTarget.students.length === 0}
                  onClick={() =>
                    ExportService.exportBatchStudentsMonthRangePdf(
                      resolvedPerSiswaTarget.students,
                      scopedRecords,
                      rangePeriods,
                      resolvedPerSiswaTarget.label,
                      effectiveSelectedCategory,
                      activeCategoryName,
                      letterhead
                    )
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer transition"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    Export PDF Per-Siswa ({resolvedPerSiswaTarget.students.length})
                  </span>
                </button>
              </div>
            </div>

            {/* Target Cakupan Export Per-Siswa (1 Siswa / Banyak Siswa Terceklis / Per Kelas / Semua Siswa) */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">
                    Target Export Format Per-Siswa:
                  </span>
                  <button
                    type="button"
                    onClick={() => setPerSiswaScope('single')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      perSiswaScope === 'single'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    1 Siswa (Pratinjau)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerSiswaScope('selected')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      perSiswaScope === 'selected'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Pilih Banyak Siswa ({checkedEligibleStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerSiswaScope('class')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      perSiswaScope === 'class'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Per Kelas{effectivePerSiswaClass ? ` (${effectivePerSiswaClass})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerSiswaScope('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      perSiswaScope === 'all'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Semua Siswa ({eligibleAllStudents.length})
                  </button>
                </div>

                {perSiswaScope === 'class' && !lockedClassId && effectiveClass === 'all' && classes.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-500">Pilih Kelas:</span>
                    <select
                      value={effectivePerSiswaClass}
                      onChange={(e) => setPerSiswaClassId(e.target.value)}
                      className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-bold text-emerald-900"
                    >
                      {classes.map((cls) => (
                        <option key={cls} value={cls}>
                          Kelas {cls}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {perSiswaScope === 'selected' && (
                <div className="p-3 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={perSiswaSearch}
                        onChange={(e) => setPerSiswaSearch(e.target.value)}
                        placeholder="Cari nama, NIS, atau kelas..."
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = new Set(selectedStudentIds);
                          perSiswaPickerStudents.forEach((s) => next.add(s.id));
                          setSelectedStudentIds(next);
                        }}
                        className="px-2.5 py-1.5 bg-white hover:bg-emerald-50 border border-slate-200 text-emerald-800 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Ceklis Semua Tampil ({perSiswaPickerStudents.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds(new Set())}
                        className="px-2.5 py-1.5 bg-white hover:bg-rose-50 border border-slate-200 text-rose-700 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Hapus Semua Ceklis
                      </button>
                    </div>
                  </div>

                  {perSiswaPickerStudents.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-1">
                      {perSiswaPickerStudents.map((st) => {
                        const isChecked = selectedStudentIds.has(st.id);
                        return (
                          <div
                            key={st.id}
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                              isChecked
                                ? 'bg-amber-100/70 border-amber-300 text-slate-900'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSelectStudent(st.id)}
                              className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                            >
                              {isChecked ? (
                                <CheckSquare className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              ) : (
                                <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                              )}
                              <span className="truncate font-semibold">{st.name}</span>
                              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                {st.classId}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRangeStudentId(st.id)}
                              title="Lihat pratinjau tabel siswa ini"
                              className="text-[10px] font-bold text-emerald-700 hover:underline shrink-0 cursor-pointer"
                            >
                              Lihat
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 text-center py-2">
                      Tidak ada siswa cocok dengan pencarian.
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                File Excel berisi sheet <b>Format Per-Siswa</b> (daftar lengkap per siswa tgl 1–31), <b>Ringkasan Siswa</b>, serta sheet khusus per siswa (maks. 40 siswa). File PDF menampilkan 1 halaman resmi ber-kop per siswa.
              </p>
            </div>
          </div>

          {activeRangeStudent ? (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {activeRangeStudent.name} · NIS {activeRangeStudent.nis} · Kelas{' '}
                    {activeRangeStudent.classId}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Rincian kehadiran harian tanggal 1–31 per bulan (sel kosong = tidak ada data pada tanggal tersebut)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums font-bold">
                  <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800">H: {rangeTotals.hadir}</span>
                  <span className="px-2 py-1 rounded bg-amber-100 text-amber-800">T: {rangeTotals.terlambat}</span>
                  <span className="px-2 py-1 rounded bg-blue-100 text-blue-800">I: {rangeTotals.izin}</span>
                  <span className="px-2 py-1 rounded bg-purple-100 text-purple-800">S: {rangeTotals.sakit}</span>
                  <span className="px-2 py-1 rounded bg-rose-100 text-rose-800">A: {rangeTotals.alpa}</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2 sticky left-0 bg-slate-100 z-10 min-w-[130px] border-r border-slate-200">
                        Bulan
                      </th>
                      {Array.from({ length: 31 }).map((_, idx) => (
                        <th key={idx + 1} className="p-1 text-center min-w-[24px] border-r border-slate-200">
                          {idx + 1}
                        </th>
                      ))}
                      <th className="p-2 text-center bg-emerald-100 text-emerald-900 border-r border-slate-200">H</th>
                      <th className="p-2 text-center bg-amber-100 text-amber-900 border-r border-slate-200">T</th>
                      <th className="p-2 text-center bg-blue-100 text-blue-900 border-r border-slate-200">I</th>
                      <th className="p-2 text-center bg-purple-100 text-purple-900 border-r border-slate-200">S</th>
                      <th className="p-2 text-center bg-rose-100 text-rose-900 border-r border-slate-200">A</th>
                      <th className="p-2 text-center bg-slate-200 text-slate-900">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rangeStudentRows.map((row) => (
                      <tr key={row.label} className="hover:bg-slate-50">
                        <td className="p-2 font-bold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-100">
                          {row.label}
                        </td>
                        {Array.from({ length: 31 }).map((_, dIdx) => {
                          const day = dIdx + 1;
                          const info = row.comp.dayMap[day];
                          const code = info?.code || '';
                          return (
                            <td
                              key={day}
                              className={`p-1 text-center font-mono text-[10px] border-r border-slate-100 ${renderStatusBadge(
                                code
                              )}`}
                              title={info?.notes || `${row.label} Tgl ${day}`}
                            >
                              {code}
                            </td>
                          );
                        })}
                        <td className="p-2 text-center font-bold text-emerald-800 bg-emerald-50/50 border-r border-slate-100">
                          {row.comp.hadir}
                        </td>
                        <td className="p-2 text-center font-bold text-amber-800 bg-amber-50/50 border-r border-slate-100">
                          {row.comp.terlambat}
                        </td>
                        <td className="p-2 text-center font-bold text-blue-800 bg-blue-50/50 border-r border-slate-100">
                          {row.comp.izin}
                        </td>
                        <td className="p-2 text-center font-bold text-purple-800 bg-purple-50/50 border-r border-slate-100">
                          {row.comp.sakit}
                        </td>
                        <td className="p-2 text-center font-bold text-rose-800 bg-rose-50/50 border-r border-slate-100">
                          {row.comp.alpa}
                        </td>
                        <td className="p-2 text-center font-bold font-mono text-slate-900 bg-slate-50">
                          {row.comp.percent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300">
                    <tr>
                      <td colSpan={32} className="p-2.5 text-right text-slate-800 uppercase">
                        Total Akumulasi Rentang Dipilih
                      </td>
                      <td className="p-2 text-center text-emerald-800">{rangeTotals.hadir}</td>
                      <td className="p-2 text-center text-amber-800">{rangeTotals.terlambat}</td>
                      <td className="p-2 text-center text-blue-800">{rangeTotals.izin}</td>
                      <td className="p-2 text-center text-purple-800">{rangeTotals.sakit}</td>
                      <td className="p-2 text-center text-rose-800">{rangeTotals.alpa}</td>
                      <td className="p-2 text-center font-mono text-slate-900">
                        {(() => {
                          const total =
                            rangeTotals.hadir +
                            rangeTotals.terlambat +
                            rangeTotals.izin +
                            rangeTotals.sakit +
                            rangeTotals.alpa;
                          return total > 0
                            ? `${Math.round(((rangeTotals.hadir + rangeTotals.terlambat) / total) * 100)}%`
                            : '0%';
                        })()}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
              Tidak ada siswa pada kelas terpilih.
            </div>
          )}
        </div>
      )}

      {/* ======================================================= */}
      {/* VIEW 3: REKAP SEMESTER & TAHUNAN (1–31 + AKUMULASI)     */}
      {/* ======================================================= */}
      {viewMode === 'periode' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Periode Rekap
                </label>
                <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodScope('ganjil');
                      setActivePeriodTabIdx(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      periodScope === 'ganjil' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    Semester Ganjil (Jul–Des)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodScope('genap');
                      setActivePeriodTabIdx(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      periodScope === 'genap' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    Semester Genap (Jan–Jun)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPeriodScope('tahunan');
                      setActivePeriodTabIdx(0);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      periodScope === 'tahunan' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    1 Tahun Ajaran (12 Bulan)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Tahun Ajaran
                </label>
                <select
                  value={academicStartYear}
                  onChange={(e) => setAcademicStartYear(Number(e.target.value))}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  {[2024, 2025, 2026].map((y) => (
                    <option key={y} value={y}>
                      TA {y}/{y + 1}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  ExportService.exportPeriodMatrixToExcel(
                    filteredStudents,
                    scopedRecords,
                    periodMonthsList,
                    periodTitleLabel,
                    effectiveClass,
                    effectiveSelectedCategory,
                    selectedVisibleIds.length > 0 ? selectedVisibleIds : undefined
                  )
                }
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>
                  Export {periodScope === 'tahunan' ? 'Tahunan' : 'Semester'} (.XLSX)
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  ExportService.exportPeriodMatrixPdf(
                    filteredStudents,
                    scopedRecords,
                    periodMonthsList,
                    periodTitleLabel,
                    effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
                    activeCategoryName,
                    letterhead,
                    effectiveSelectedCategory,
                    selectedVisibleIds.length > 0 ? selectedVisibleIds : undefined
                  )
                }
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  Export {periodScope === 'tahunan' ? 'Tahunan' : 'Semester'} (PDF)
                </span>
              </button>
            </div>
          </div>

          {/* Month selector strip within Semester/Annual */}
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 mr-1 uppercase">
              Tabel 1–31 Bulan:
            </span>
            {periodMonthsList.map((pm, idx) => (
              <button
                key={`${pm.year}-${pm.month}`}
                type="button"
                onClick={() => setActivePeriodTabIdx(idx)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  safePeriodTabIdx === idx
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {MONTH_NAMES_ID[pm.month - 1]} {pm.year}
              </button>
            ))}
          </div>

          {/* Active Month 1-31 Table */}
          {activePeriodMonth && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase text-slate-800">
                  Tabel Kehadiran {MONTH_NAMES_ID[activePeriodMonth.month - 1]} {activePeriodMonth.year} (Tgl 1–31)
                </h3>
                <span className="text-[11px] text-slate-500">
                  {periodTitleLabel} · Sel kosong = tidak ada data inputan
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2 sticky left-0 bg-slate-100 z-10 w-9 text-center border-r border-slate-200">
                        No
                      </th>
                      <th className="p-2 sticky left-9 bg-slate-100 z-10 min-w-[155px] border-r border-slate-200">
                        Nama Siswa
                      </th>
                      <th className="p-2 text-center border-r border-slate-200">Kelas</th>
                      {Array.from({ length: 31 }).map((_, idx) => (
                        <th key={idx + 1} className="p-1 text-center min-w-[24px] border-r border-slate-200">
                          {idx + 1}
                        </th>
                      ))}
                      <th className="p-2 text-center bg-emerald-100 text-emerald-900 border-r border-slate-200">H</th>
                      <th className="p-2 text-center bg-amber-100 text-amber-900 border-r border-slate-200">T</th>
                      <th className="p-2 text-center bg-blue-100 text-blue-900 border-r border-slate-200">I</th>
                      <th className="p-2 text-center bg-purple-100 text-purple-900 border-r border-slate-200">S</th>
                      <th className="p-2 text-center bg-rose-100 text-rose-900 border-r border-slate-200">A</th>
                      <th className="p-2 text-center bg-slate-200 text-slate-900">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periodMonthMatrix.map((item, idx) => (
                      <tr key={item.student.id} className="hover:bg-slate-50">
                        <td className="p-2 text-center font-mono text-slate-400 sticky left-0 bg-white z-10 border-r border-slate-100">
                          {idx + 1}
                        </td>
                        <td className="p-2 font-semibold text-slate-900 sticky left-9 bg-white z-10 border-r border-slate-100">
                          {item.student.name}
                          <div className="text-[10px] font-mono text-slate-400">NIS: {item.student.nis}</div>
                        </td>
                        <td className="p-2 text-center border-r border-slate-100 font-bold text-slate-700">
                          {item.student.classId}
                        </td>
                        {Array.from({ length: 31 }).map((_, dIdx) => {
                          const day = dIdx + 1;
                          const code = item.dayMap[day]?.code || '';
                          return (
                            <td
                              key={day}
                              className={`p-1 text-center font-mono text-[10px] border-r border-slate-100 ${renderStatusBadge(
                                code
                              )}`}
                            >
                              {code}
                            </td>
                          );
                        })}
                        <td className="p-2 text-center font-bold text-emerald-800 bg-emerald-50/50 border-r border-slate-100">
                          {item.hadir}
                        </td>
                        <td className="p-2 text-center font-bold text-amber-800 bg-amber-50/50 border-r border-slate-100">
                          {item.terlambat}
                        </td>
                        <td className="p-2 text-center font-bold text-blue-800 bg-blue-50/50 border-r border-slate-100">
                          {item.izin}
                        </td>
                        <td className="p-2 text-center font-bold text-purple-800 bg-purple-50/50 border-r border-slate-100">
                          {item.sakit}
                        </td>
                        <td className="p-2 text-center font-bold text-rose-800 bg-rose-50/50 border-r border-slate-100">
                          {item.alpa}
                        </td>
                        <td className="p-2 text-center font-bold font-mono text-slate-900 bg-slate-50">
                          {item.percent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Cumulative Semester / Year Summary Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
              <h3 className="text-xs font-extrabold uppercase text-slate-800">
                Akumulasi Kehadiran — {periodTitleLabel}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 text-center w-10">No</th>
                    <th className="p-2.5">NIS</th>
                    <th className="p-2.5">Nama Siswa</th>
                    <th className="p-2.5 text-center">Kelas</th>
                    <th className="p-2.5 text-center text-emerald-800">Hadir (H)</th>
                    <th className="p-2.5 text-center text-amber-800">Telat (T)</th>
                    <th className="p-2.5 text-center text-blue-800">Izin (I)</th>
                    <th className="p-2.5 text-center text-purple-800">Sakit (S)</th>
                    <th className="p-2.5 text-center text-rose-800">Alpa (A)</th>
                    <th className="p-2.5 text-center">Total Hadir</th>
                    <th className="p-2.5 text-center">% Kehadiran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodSummaryTotals.map((row, idx) => (
                    <tr key={row.student.id} className="hover:bg-slate-50">
                      <td className="p-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="p-2.5 font-mono text-slate-600">{row.student.nis}</td>
                      <td className="p-2.5 font-bold text-slate-900">{row.student.name}</td>
                      <td className="p-2.5 text-center font-bold">{row.student.classId}</td>
                      <td className="p-2.5 text-center font-bold text-emerald-700">{row.h}</td>
                      <td className="p-2.5 text-center font-bold text-amber-700">{row.t}</td>
                      <td className="p-2.5 text-center font-bold text-blue-700">{row.i}</td>
                      <td className="p-2.5 text-center font-bold text-purple-700">{row.s}</td>
                      <td className="p-2.5 text-center font-bold text-rose-700">{row.a}</td>
                      <td className="p-2.5 text-center font-bold text-slate-900">{row.present}</td>
                      <td className="p-2.5 text-center font-mono font-bold text-emerald-800">
                        {row.pct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Letterhead & Export Options Editor */}
      {isLetterheadModalOpen && (
        <LetterheadEditorModal
          letterhead={letterhead}
          exportOptions={exportOptions}
          onSave={(updatedKop, updatedOptions) => {
            onUpdateLetterhead(updatedKop);
            setExportOptions(updatedOptions);
          }}
          onClose={() => setIsLetterheadModalOpen(false)}
        />
      )}

      {/* Modal Single Student 1-Year Academic Transcript */}
      {selectedStudentForYear && (
        <StudentAnnualRecapModal
          student={selectedStudentForYear}
          records={scopedRecords}
          letterhead={letterhead}
          selectedCategoryId={effectiveSelectedCategory}
          onClose={() => setSelectedStudentForYear(null)}
        />
      )}
    </div>
  );
}
