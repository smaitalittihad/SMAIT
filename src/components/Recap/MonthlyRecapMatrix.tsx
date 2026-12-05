import { useState, useMemo } from 'react';
import {
  Student,
  AttendanceRecord,
  AttendanceCategory,
  LetterheadConfig,
  ExportCustomOptions,
} from '../../types';
import {
  ExportService,
  MONTH_NAMES_ID,
  computeStudentMonthMatrix,
} from '../../services/exportService';
import { LetterheadEditorModal } from './LetterheadEditorModal';
import { StudentAnnualRecapModal } from './StudentAnnualRecapModal';
import { GoogleDriveService } from '../../services/googleDriveService';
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
  HardDrive,
  CheckCircle2,
  CheckSquare,
  Square,
  User,
  CalendarRange,
  Download,
} from 'lucide-react';

interface MonthlyRecapMatrixProps {
  students: Student[];
  records: AttendanceRecord[];
  categories: AttendanceCategory[];
  letterhead: LetterheadConfig;
  onUpdateLetterhead: (letterhead: LetterheadConfig) => void;
  driveAccessToken?: string | null;
  onOpenDriveTab?: () => void;
  userRole?: string;
  lockedClassId?: string;
}

type RecapViewMode = 'bulanan' | 'persiswa' | 'periode';
type PeriodScope = 'ganjil' | 'genap' | 'tahunan';

export function MonthlyRecapMatrix({
  students,
  records,
  categories,
  letterhead,
  onUpdateLetterhead,
  driveAccessToken,
  onOpenDriveTab,
  userRole = 'super_admin',
  lockedClassId,
}: MonthlyRecapMatrixProps) {
  const isSuperAdmin = userRole === 'super_admin';
  const now = new Date();
  const [viewMode, setViewMode] = useState<RecapViewMode>('bulanan');

  // Shared filters
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedClass, setSelectedClass] = useState<string>(lockedClassId || 'all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Row selection checkboxes for bulk export
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());

  // Per-student month range state
  const [rangeStudentId, setRangeStudentId] = useState<string>('');
  const [rangeStartMonth, setRangeStartMonth] = useState<number>(1);
  const [rangeEndMonth, setRangeEndMonth] = useState<number>(Math.max(1, now.getMonth() + 1));
  const [rangeYear, setRangeYear] = useState<number>(now.getFullYear());

  // Semester / Annual view state
  const [periodScope, setPeriodScope] = useState<PeriodScope>('ganjil');
  const [academicStartYear, setAcademicStartYear] = useState<number>(
    now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1
  );
  const [activePeriodTabIdx, setActivePeriodTabIdx] = useState<number>(0);

  const effectiveClass = lockedClassId || selectedClass;

  const [isLetterheadModalOpen, setIsLetterheadModalOpen] = useState(false);
  const [selectedStudentForYear, setSelectedStudentForYear] = useState<Student | null>(null);
  const [isSavingDrive, setIsSavingDrive] = useState(false);
  const [driveSaveStatus, setDriveSaveStatus] = useState<string | null>(null);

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
    reportTitle: 'LAPORAN REKAPITULASI KEHADIRAN SISWA BULANAN (TGL 1–31)',
    periodLabel: '',
  });

  const classes = useMemo(() => {
    const set = new Set(students.map((s) => s.classId));
    return Array.from(set).sort();
  }, [students]);

  const filteredStudents = useMemo(() => {
    return effectiveClass === 'all'
      ? students
      : students.filter((s) => s.classId === effectiveClass);
  }, [students, effectiveClass]);

  const activeCategoryName =
    selectedCategory === 'all'
      ? 'Semua Sesi'
      : categories.find((c) => c.id === selectedCategory)?.name || 'Sesi';

  // Sync range student fallback cleanly
  const activeRangeStudent = useMemo(() => {
    return (
      filteredStudents.find((s) => s.id === rangeStudentId) ||
      filteredStudents[0] ||
      null
    );
  }, [filteredStudents, rangeStudentId]);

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
      records,
      selectedYear,
      selectedMonth,
      selectedCategory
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
  }, [filteredStudents, records, selectedYear, selectedMonth, selectedCategory]);

  // Mode 2: Per-Student Range Data
  const rangeStudentRows = useMemo(() => {
    if (!activeRangeStudent) return [];
    return rangePeriods.map((p) => {
      const [comp] = computeStudentMonthMatrix(
        [activeRangeStudent],
        records,
        p.year,
        p.month,
        selectedCategory
      );
      return { year: p.year, month: p.month, label: `${MONTH_NAMES_ID[p.month - 1]} ${p.year}`, comp };
    });
  }, [activeRangeStudent, rangePeriods, records, selectedCategory]);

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
      records,
      activePeriodMonth.year,
      activePeriodMonth.month,
      selectedCategory
    );
  }, [filteredStudents, records, activePeriodMonth, selectedCategory]);

  const periodSummaryTotals = useMemo(() => {
    const map = new Map<
      string,
      { student: Student; h: number; t: number; i: number; s: number; a: number }
    >();
    filteredStudents.forEach((st) => map.set(st.id, { student: st, h: 0, t: 0, i: 0, s: 0, a: 0 }));

    periodMonthsList.forEach((p) => {
      const monthList = computeStudentMonthMatrix(
        filteredStudents,
        records,
        p.year,
        p.month,
        selectedCategory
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
  }, [filteredStudents, periodMonthsList, records, selectedCategory]);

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
      records,
      selectedYear,
      selectedMonth,
      effectiveClass,
      activeCategoryName,
      letterhead,
      selectedCategory
    );
  };

  const handleExportClassPdf = () => {
    ExportService.exportMonthlyRecapPdf(
      filteredStudents,
      records,
      selectedYear,
      selectedMonth,
      effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
      activeCategoryName,
      letterhead,
      exportOptions,
      selectedCategory
    );
  };

  const handleExportCheckedExcel = () => {
    if (selectedVisibleIds.length === 0) return;
    ExportService.exportMonthlyMatrixToExcel(
      filteredStudents,
      records,
      selectedYear,
      selectedMonth,
      effectiveClass,
      activeCategoryName,
      letterhead,
      selectedCategory,
      selectedVisibleIds
    );
  };

  const handleExportCheckedPdf = () => {
    if (selectedVisibleIds.length === 0) return;
    ExportService.exportMonthlyRecapPdf(
      filteredStudents,
      records,
      selectedYear,
      selectedMonth,
      effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
      activeCategoryName,
      letterhead,
      exportOptions,
      selectedCategory,
      selectedVisibleIds
    );
  };

  const handleExportSingleStudentMonthExcel = (student: Student) => {
    ExportService.exportMonthlyMatrixToExcel(
      [student],
      records,
      selectedYear,
      selectedMonth,
      'all',
      activeCategoryName,
      letterhead,
      selectedCategory,
      [student.id],
      student.name.replace(/\s+/g, '_')
    );
  };

  const handleExportSingleStudentMonthPdf = (student: Student) => {
    ExportService.exportMonthlyRecapPdf(
      [student],
      records,
      selectedYear,
      selectedMonth,
      student.classId,
      activeCategoryName,
      letterhead,
      exportOptions,
      selectedCategory,
      [student.id],
      student.name.replace(/\s+/g, '_')
    );
  };

  const handleSavePdfToDrive = async () => {
    if (!driveAccessToken) {
      if (onOpenDriveTab) onOpenDriveTab();
      return;
    }
    setIsSavingDrive(true);
    setDriveSaveStatus(null);
    try {
      const folder = await GoogleDriveService.ensureSchoolFolder(driveAccessToken);
      const { blob, fileName } = ExportService.createMonthlyRecapPdfBlob(
        filteredStudents,
        records,
        selectedYear,
        selectedMonth,
        effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
        activeCategoryName,
        letterhead,
        exportOptions,
        selectedCategory,
        selectedVisibleIds.length > 0 ? selectedVisibleIds : undefined
      );
      await GoogleDriveService.uploadFile(driveAccessToken, {
        fileName,
        mimeType: 'application/pdf',
        blob,
        parentFolderId: folder.id,
      });
      setDriveSaveStatus(`Laporan "${fileName}" berhasil diarsipkan ke Google Drive.`);
    } catch (err) {
      setDriveSaveStatus(
        err instanceof Error ? err.message : 'Gagal menyimpan laporan ke Google Drive.'
      );
    } finally {
      setIsSavingDrive(false);
    }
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

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
              Laporan Otomatis {letterhead.schoolName}
            </span>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              Matriks &amp; Rekapitulasi Kehadiran (Tanggal 1–31)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tanggal tanpa input presensi ditampilkan kosong. Ekspor menyesuaikan kelas, sesi, dan siswa yang diceklis.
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

            {isSuperAdmin && (
              <button
                onClick={handleSavePdfToDrive}
                disabled={isSavingDrive}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold text-xs rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                <HardDrive className="w-4 h-4 text-blue-600" />
                <span>{isSavingDrive ? 'Menyimpan...' : 'Simpan ke Drive'}</span>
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
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            >
              <option value="all">Semua Sesi &amp; Sholat</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {driveSaveStatus && (
        <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-blue-600 flex-shrink-0" />
          <span>{driveSaveStatus}</span>
        </div>
      )}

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
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px]">
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Pilih Siswa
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

            {activeRangeStudent && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    ExportService.exportStudentMonthRangeToExcel(
                      activeRangeStudent,
                      records,
                      rangePeriods,
                      selectedCategory,
                      activeCategoryName
                    )
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Siswa Ini (.XLSX)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    ExportService.exportStudentMonthRangePdf(
                      activeRangeStudent,
                      records,
                      rangePeriods,
                      selectedCategory,
                      activeCategoryName,
                      letterhead
                    )
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-300" />
                  <span>Export Siswa Ini (PDF)</span>
                </button>
              </div>
            )}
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
                    records,
                    periodMonthsList,
                    periodTitleLabel,
                    effectiveClass,
                    selectedCategory,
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
                    records,
                    periodMonthsList,
                    periodTitleLabel,
                    effectiveClass === 'all' ? 'Semua Kelas' : effectiveClass,
                    activeCategoryName,
                    letterhead,
                    selectedCategory,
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
          records={records}
          letterhead={letterhead}
          selectedCategoryId={selectedCategory}
          onClose={() => setSelectedStudentForYear(null)}
        />
      )}
    </div>
  );
}
