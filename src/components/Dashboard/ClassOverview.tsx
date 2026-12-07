import { useState, useMemo, useEffect, useRef } from 'react';
import { AttendanceCategory, AttendanceRecord, Student } from '../../types';
import { soundFx } from '../../services/audioService';
import { getLocalDateStr } from '../../utils/dateUtils';
import {
  Layers,
  ChevronDown,
  ChevronUp,
  HeartPulse,
  Clock,
  Send,
  UserX,
  CheckCircle,
  HelpCircle,
  UserMinus,
  ArrowLeftRight,
  UserCheck,
  Maximize2,
  Minimize2,
  X,
  Search,
  Monitor,
  LayoutGrid,
  Users,
  QrCode,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface ClassOverviewProps {
  students: Student[];
  categories?: AttendanceCategory[];
  attendanceRecords: AttendanceRecord[];
  todayDateStr: string;
  externalCategoryId?: string;
  onSelectClass?: (classId: string) => void;
  onOpenAbsentInput?: (classId: string) => void;
  onQuickMarkAbsent?: (
    student: Student,
    status: 'izin' | 'sakit' | 'alpa',
    categoryId?: string
  ) => void;
  onSendWhatsApp?: (record: AttendanceRecord) => void;
}

export function ClassOverview({
  students,
  categories = [],
  attendanceRecords,
  todayDateStr,
  externalCategoryId,
  onSelectClass,
  onOpenAbsentInput,
  onQuickMarkAbsent,
  onSendWhatsApp,
}: ClassOverviewProps) {
  const classes = useMemo(
    () => Array.from(new Set(students.filter((s) => s.status === 'aktif').map((s) => s.classId))).sort(),
    [students]
  );

  const defaultCat = useMemo(
    () => categories.find((c) => c.code === 'PAGI') || categories.find((c) => c.isActive) || categories[0],
    [categories]
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    externalCategoryId || defaultCat?.id || 'all'
  );
  const [expandedClass, setExpandedClass] = useState<string>(
    classes.includes('XII 1') ? 'XII 1' : classes[0] || ''
  );
  // Toggle between 'hadir' (rekap nama siswa yang hadir) and 'tidak_hadir' (belum absen, izin, sakit, alpa)
  const [listViewMode, setListViewMode] = useState<'hadir' | 'tidak_hadir'>('hadir');
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [previewFocusClass, setPreviewFocusClass] = useState<string>('all');
  const [previewAllLayout, setPreviewAllLayout] = useState<'cards' | 'one_screen'>('cards');
  const [previewSearch, setPreviewSearch] = useState<string>('');
  const [previewIsFullscreen, setPreviewIsFullscreen] = useState<boolean>(false);
  const [monitoringSoundEnabled, setMonitoringSoundEnabled] = useState<boolean>(true);
  const [qrToast, setQrToast] = useState<{
    record: AttendanceRecord;
    extraCount: number;
    id: string;
  } | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const seenRecordIdsRef = useRef<Set<string>>(new Set(attendanceRecords.map((r) => r.id)));
  const hasHydratedRecordsRef = useRef<boolean>(attendanceRecords.length > 0);
  const mountedAtRef = useRef<number>(Date.now());
  const qrToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (externalCategoryId) {
      setSelectedCategoryId(externalCategoryId);
    }
  }, [externalCategoryId]);

  useEffect(() => {
    if (!monitoringSoundEnabled) return;
    const unlockAudio = () => soundFx.warmup();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [monitoringSoundEnabled]);

  useEffect(() => {
    const currentLocalToday = getLocalDateStr();
    const unseen = attendanceRecords.filter((r) => !seenRecordIdsRef.current.has(r.id));
    if (unseen.length === 0) return;

    unseen.forEach((r) => seenRecordIdsRef.current.add(r.id));

    // Ignore initial bulk snapshot right after mount when starting empty
    if (!hasHydratedRecordsRef.current) {
      hasHydratedRecordsRef.current = true;
      const elapsed = Date.now() - mountedAtRef.current;
      if (elapsed < 1800 && unseen.length > 1) {
        return;
      }
    }

    const newQrToday = unseen
      .filter((r) => r.method === 'qr_scan' && r.date === currentLocalToday)
      .sort((a, b) => (b.time || '').localeCompare(a.time || ''));
    if (newQrToday.length === 0) return;

    const latest = newQrToday[0];
    setQrToast({
      record: latest,
      extraCount: Math.max(0, newQrToday.length - 1),
      id: `${latest.id}-${Date.now()}`,
    });

    if (qrToastTimerRef.current) clearTimeout(qrToastTimerRef.current);
    qrToastTimerRef.current = setTimeout(() => {
      setQrToast(null);
    }, 6000);

    if (monitoringSoundEnabled) {
      if (latest.status === 'terlambat') {
        soundFx.playWarning();
      } else {
        soundFx.playSuccess();
      }
    }
  }, [attendanceRecords, monitoringSoundEnabled]);

  useEffect(() => {
    return () => {
      if (qrToastTimerRef.current) clearTimeout(qrToastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isPreviewOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPreviewOpen]);

  useEffect(() => {
    const syncFs = () => {
      setPreviewIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const activeCategoryId =
    selectedCategoryId && (selectedCategoryId === 'all' || categories.some((c) => c.id === selectedCategoryId))
      ? selectedCategoryId
      : defaultCat?.id || 'all';

  // Compute per-class breakdown cleanly
  const classBreakdown = useMemo(() => {
    return classes.map((cls) => {
      const classStudents = students
        .filter((s) => s.classId === cls && s.status === 'aktif')
        .sort((a, b) => a.name.localeCompare(b.name));
      const totalInClass = classStudents.length;

      const studentIds = new Set(classStudents.map((s) => s.id));
      const classRecordsToday = attendanceRecords.filter(
        (r) =>
          studentIds.has(r.studentId) &&
          r.date === todayDateStr &&
          (activeCategoryId === 'all' || r.categoryId === activeCategoryId)
      );

      const sakitStudents: { student: Student; record: AttendanceRecord }[] = [];
      const izinStudents: { student: Student; record: AttendanceRecord }[] = [];
      const alpaStudents: { student: Student; record: AttendanceRecord }[] = [];
      const terlambatStudents: { student: Student; record: AttendanceRecord }[] = [];
      const hadirStudents: { student: Student; record: AttendanceRecord }[] = [];
      const presentCombinedStudents: { student: Student; record: AttendanceRecord; allRecords: AttendanceRecord[] }[] = [];
      const belumAbsenStudents: { student: Student }[] = [];

      classStudents.forEach((student) => {
        const studentRecs = classRecordsToday.filter((r) => r.studentId === student.id);
        if (studentRecs.length === 0) {
          belumAbsenStudents.push({ student });
          return;
        }
        const sakitRec = studentRecs.find((r) => r.status === 'sakit');
        const izinRec = studentRecs.find((r) => r.status === 'izin');
        const alpaRec = studentRecs.find((r) => r.status === 'alpa');
        const terlambatRec = studentRecs.find((r) => r.status === 'terlambat');
        const hadirRec = studentRecs.find((r) => r.status === 'hadir');

        if (sakitRec) sakitStudents.push({ student, record: sakitRec });
        if (izinRec) izinStudents.push({ student, record: izinRec });
        if (alpaRec) alpaStudents.push({ student, record: alpaRec });
        if (terlambatRec) terlambatStudents.push({ student, record: terlambatRec });
        if (hadirRec) hadirStudents.push({ student, record: hadirRec });

        const presentRecs = studentRecs.filter(
          (r) => r.status === 'hadir' || r.status === 'terlambat'
        );
        if (presentRecs.length > 0) {
          presentCombinedStudents.push({
            student,
            record: hadirRec || terlambatRec || presentRecs[0],
            allRecords: presentRecs,
          });
        }
      });

      const totalPresent = presentCombinedStudents.length;
      const percentage = totalInClass > 0 ? Math.round((totalPresent / totalInClass) * 100) : 0;

      return {
        cls,
        totalInClass,
        totalPresent,
        presentCombinedStudents,
        belumAbsenStudents,
        sakitStudents,
        izinStudents,
        alpaStudents,
        terlambatStudents,
        percentage,
      };
    });
  }, [classes, students, attendanceRecords, todayDateStr, activeCategoryId]);

  const toggleViewMode = () => {
    setListViewMode((prev) => (prev === 'hadir' ? 'tidak_hadir' : 'hadir'));
  };

  const overallSummary = useMemo(() => {
    const totalStudents = classBreakdown.reduce((acc, c) => acc + c.totalInClass, 0);
    const totalPresent = classBreakdown.reduce((acc, c) => acc + c.totalPresent, 0);
    const totalBelum = classBreakdown.reduce((acc, c) => acc + c.belumAbsenStudents.length, 0);
    const totalIzin = classBreakdown.reduce((acc, c) => acc + c.izinStudents.length, 0);
    const totalSakit = classBreakdown.reduce((acc, c) => acc + c.sakitStudents.length, 0);
    const totalAlpa = classBreakdown.reduce((acc, c) => acc + c.alpaStudents.length, 0);
    const totalTelat = classBreakdown.reduce((acc, c) => acc + c.terlambatStudents.length, 0);
    const percent = totalStudents > 0 ? Math.round((totalPresent / totalStudents) * 100) : 0;
    return {
      totalStudents,
      totalPresent,
      totalBelum,
      totalIzin,
      totalSakit,
      totalAlpa,
      totalTelat,
      percent,
    };
  }, [classBreakdown]);

  const openEnlargedPreview = (
    focusCls: string = 'all',
    layout: 'cards' | 'one_screen' = 'cards'
  ) => {
    if (monitoringSoundEnabled) soundFx.warmup();
    setPreviewFocusClass(focusCls);
    setPreviewAllLayout(layout);
    setPreviewSearch('');
    setIsPreviewOpen(true);
  };

  const closeEnlargedPreview = async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore fullscreen exit error
      }
    }
    setIsPreviewOpen(false);
  };

  const togglePreviewFullscreen = async () => {
    try {
      if (!document.fullscreenElement && previewContainerRef.current?.requestFullscreen) {
        await previewContainerRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if browser/iframe blocks fullscreen
    }
  };

  const focusedPreviewData = useMemo(() => {
    if (previewFocusClass === 'all') return null;
    return classBreakdown.find((c) => c.cls === previewFocusClass) || null;
  }, [classBreakdown, previewFocusClass]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
            Monitoring Rombel
          </span>
          <h3 className="text-base font-bold text-slate-800 mt-1">
            Monitoring Total Hadir &amp; Belum Absen per Kelas
          </h3>
          <p className="text-xs text-slate-500">
            Rekap nama siswa yang hadir dan yang belum absen / kendala hari ini per kelas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleViewMode}
            title={
              listViewMode === 'hadir'
                ? 'Klik untuk tukar tampilan ke Tidak Hadir'
                : 'Klik untuk tukar tampilan ke Hadir'
            }
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer whitespace-nowrap ${
              listViewMode === 'hadir'
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700 shadow-xs'
                : 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600 shadow-xs'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span className="text-[11px] leading-tight">
              {listViewMode === 'hadir' ? 'Tampilkan: Hadir' : 'Tampilkan: Tidak Hadir'}
            </span>
          </button>

          {categories.length > 0 && (
            <select
              value={activeCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Semua Sesi Hari Ini</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {onOpenAbsentInput && (
            <button
              type="button"
              onClick={() => onOpenAbsentInput('all')}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <UserMinus className="w-3.5 h-3.5" />
              <span>Input Izin / Sakit / Alpa</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !monitoringSoundEnabled;
              setMonitoringSoundEnabled(next);
              if (next) soundFx.playSuccess();
            }}
            title={
              monitoringSoundEnabled
                ? 'Suara notifikasi scan QR aktif (klik untuk bisukan)'
                : 'Suara notifikasi scan QR dibisukan (klik untuk aktifkan)'
            }
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
              monitoringSoundEnabled
                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-200'
            }`}
          >
            {monitoringSoundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>{monitoringSoundEnabled ? 'Suara Scan' : 'Bisu'}</span>
          </button>

          <button
            type="button"
            onClick={() => openEnlargedPreview('all', 'one_screen')}
            title="Pantau seluruh kelas sekaligus dalam 1 layar tanpa scroll"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white border border-emerald-800 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-amber-300" />
            <span>Semua Kelas 1 Layar</span>
          </button>

          <button
            type="button"
            onClick={() => openEnlargedPreview('all', 'cards')}
            title="Buka pratinjau pemantauan layar penuh yang lebih besar & jelas"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-800 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Perbesar Pratinjau</span>
          </button>
        </div>
      </div>

      {/* Compact Per-Class Monitoring Table */}
      {classBreakdown.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Kelas</th>
                <th className="py-2 px-2.5 text-right">Siswa</th>
                <th className="py-2 px-2.5 text-right text-emerald-700">Hadir</th>
                <th className="py-2 px-2.5 text-right text-amber-700">Belum Absen</th>
                <th className="py-2 px-2.5 text-right text-blue-700">Izin</th>
                <th className="py-2 px-2.5 text-right text-purple-700">Sakit</th>
                <th className="py-2 px-2.5 text-right text-rose-700">Alpa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {classBreakdown.map((item) => (
                <tr
                  key={`tbl-${item.cls}`}
                  onClick={() => setExpandedClass(expandedClass === item.cls ? '' : item.cls)}
                  className={`hover:bg-slate-50 cursor-pointer transition ${
                    expandedClass === item.cls ? 'bg-emerald-50/40' : ''
                  }`}
                >
                  <td className="py-2 px-3 font-bold text-slate-900">Kelas {item.cls}</td>
                  <td className="py-2 px-2.5 text-right font-mono text-slate-700">
                    {item.totalInClass}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono font-bold text-emerald-700">
                    {item.totalPresent}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono font-bold text-amber-700">
                    {item.belumAbsenStudents.length}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono text-blue-700">
                    {item.izinStudents.length}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono text-purple-700">
                    {item.sakitStudents.length}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono text-rose-700">
                    {item.alpaStudents.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Expandable Class Detail Cards */}
      <div className="space-y-3">
        {classBreakdown.map((item) => {
          const {
            cls,
            totalInClass,
            totalPresent,
            presentCombinedStudents,
            belumAbsenStudents,
            sakitStudents,
            izinStudents,
            alpaStudents,
            terlambatStudents,
            percentage,
          } = item;

          const isExpanded = expandedClass === cls;
          const totalIssues = sakitStudents.length + izinStudents.length + alpaStudents.length;

          return (
            <div
              key={cls}
              className={`rounded-2xl border transition overflow-hidden ${
                isExpanded
                  ? 'border-emerald-300 bg-emerald-50/15 shadow-xs'
                  : 'border-slate-200/80 bg-slate-50/50'
              }`}
            >
              {/* Header row */}
              <div
                onClick={() => setExpandedClass(isExpanded ? '' : cls)}
                className="p-3.5 flex items-center justify-between cursor-pointer hover:bg-slate-100/60 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs transition shrink-0 ${
                      isExpanded ? 'bg-emerald-700 text-white shadow-sm' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-900 text-sm">Kelas {cls}</span>
                      <span className="text-[11px] font-mono tabular-nums text-emerald-800 font-bold">
                        {totalPresent}/{totalInClass} Hadir
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-[11px] font-mono tabular-nums text-amber-700 font-bold">
                        {belumAbsenStudents.length} Belum Absen
                      </span>
                    </div>

                    <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-slate-600 tabular-nums">
                      {sakitStudents.length > 0 && (
                        <span className="font-semibold text-purple-700">
                          {sakitStudents.length} Sakit
                        </span>
                      )}
                      {izinStudents.length > 0 && (
                        <span className="font-semibold text-blue-700">
                          {izinStudents.length} Izin
                        </span>
                      )}
                      {alpaStudents.length > 0 && (
                        <span className="font-semibold text-rose-700">
                          {alpaStudents.length} Alpa
                        </span>
                      )}
                      {terlambatStudents.length > 0 && (
                        <span className="font-semibold text-amber-700">
                          {terlambatStudents.length} Terlambat
                        </span>
                      )}
                      {totalIssues === 0 && belumAbsenStudents.length === 0 && totalInClass > 0 && (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle className="w-3 h-3" />
                          <span>Semua siswa sudah hadir</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-xs font-bold font-mono tabular-nums px-2.5 py-1 rounded-md ${
                      percentage >= 90
                        ? 'bg-emerald-100 text-emerald-800'
                        : percentage >= 75
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {percentage}%
                  </span>

                  {isExpanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </div>

              {/* Expanded Detailed Breakdown */}
              {isExpanded && (
                <div className="p-4 pt-2 border-t border-slate-200/60 bg-white space-y-3">
                  {/* Progress bar */}
                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        percentage >= 90
                          ? 'bg-emerald-500'
                          : percentage >= 75
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  {/* Per-card Swap Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      {listViewMode === 'hadir' ? (
                        <>
                          <UserCheck className="w-4 h-4 text-emerald-600" />
                          <span>
                            Daftar Siswa Hadir Kelas {cls} ({presentCombinedStudents.length} Siswa)
                          </span>
                        </>
                      ) : (
                        <>
                          <UserX className="w-4 h-4 text-amber-600" />
                          <span>
                            Daftar Belum Absen &amp; Izin/Sakit/Alpa Kelas {cls} ({belumAbsenStudents.length + totalIssues} Siswa)
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEnlargedPreview(cls)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-bold transition cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" />
                        <span>Perbesar Kelas Ini</span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleViewMode}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>
                          {listViewMode === 'hadir'
                            ? `Tukar ke Tidak Hadir (${belumAbsenStudents.length + totalIssues})`
                            : `Tukar ke Daftar Hadir (${presentCombinedStudents.length})`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* MODE 1: Daftar Nama Siswa yang HADIR */}
                  {listViewMode === 'hadir' && (
                    <div className="space-y-1.5">
                      {presentCombinedStudents.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                          Belum ada siswa yang hadir pada sesi ini.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-emerald-200/80 rounded-xl">
                          {presentCombinedStudents.map(({ student, record, allRecords }, index) => {
                            const isLate = record.status === 'terlambat';
                            const sessionsSummary =
                              activeCategoryId === 'all'
                                ? allRecords.map((r) => r.categoryName).join(', ')
                                : record.categoryName;

                            return (
                              <div
                                key={student.id}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-emerald-50/40"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-800 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                    {index + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-800 truncate">{student.name}</p>
                                    <p className="text-[10px] text-slate-500 truncate">
                                      NIS: <span className="font-mono">{student.nis}</span> · {sessionsSummary}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[11px] font-mono text-slate-600">
                                    {record.time} WIB
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                      isLate
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {isLate ? 'Terlambat' : 'Hadir'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* MODE 2: Daftar TIDAK HADIR (Belum Absen + Sakit / Izin / Alpa) */}
                  {listViewMode === 'tidak_hadir' && (
                    <div className="space-y-3">
                      {belumAbsenStudents.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                              Belum Absen ({belumAbsenStudents.length} Siswa)
                            </p>
                            {onOpenAbsentInput && (
                              <button
                                type="button"
                                onClick={() => onOpenAbsentInput(cls)}
                                className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                              >
                                Buka Menu Input Kelas {cls} →
                              </button>
                            )}
                          </div>

                          <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                            {belumAbsenStudents.map(({ student }) => (
                              <div
                                key={student.id}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-800 truncate">{student.name}</p>
                                  <p className="text-[10px] font-mono text-slate-400">NIS: {student.nis}</p>
                                </div>

                                {onQuickMarkAbsent && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onQuickMarkAbsent(
                                          student,
                                          'izin',
                                          activeCategoryId !== 'all' ? activeCategoryId : undefined
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white text-[11px] font-bold transition cursor-pointer"
                                    >
                                      Izin
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onQuickMarkAbsent(
                                          student,
                                          'sakit',
                                          activeCategoryId !== 'all' ? activeCategoryId : undefined
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white text-[11px] font-bold transition cursor-pointer"
                                    >
                                      Sakit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onQuickMarkAbsent(
                                          student,
                                          'alpa',
                                          activeCategoryId !== 'all' ? activeCategoryId : undefined
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white text-[11px] font-bold transition cursor-pointer"
                                    >
                                      Alpa
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(totalIssues > 0 || terlambatStudents.length > 0) && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                            Tercatat Sakit, Izin, Alpa &amp; Terlambat:
                          </p>

                          {sakitStudents.map(({ student, record }) => (
                            <div
                              key={student.id}
                              className="p-2.5 rounded-xl bg-purple-50/70 border border-purple-200/70 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-lg bg-purple-600 text-white">
                                  <HeartPulse className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-purple-900 font-medium">
                                    NIS: {student.nis} · <b>SAKIT:</b> {record.notes || 'Surat dokter terlampir'}
                                  </p>
                                </div>
                              </div>

                              {onSendWhatsApp && (
                                <button
                                  type="button"
                                  onClick={() => onSendWhatsApp(record)}
                                  title="Kirim Pesan WhatsApp ke Wali"
                                  className="p-1.5 rounded-lg bg-white hover:bg-purple-100 text-purple-700 border border-purple-200 shadow-xs cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}

                          {izinStudents.map(({ student, record }) => (
                            <div
                              key={student.id}
                              className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200/70 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-lg bg-blue-600 text-white">
                                  <HelpCircle className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-blue-900 font-medium">
                                    NIS: {student.nis} · <b>IZIN:</b> {record.notes || 'Keperluan keluarga'}
                                  </p>
                                </div>
                              </div>

                              {onSendWhatsApp && (
                                <button
                                  type="button"
                                  onClick={() => onSendWhatsApp(record)}
                                  title="Kirim Pesan WhatsApp ke Wali"
                                  className="p-1.5 rounded-lg bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 shadow-xs cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}

                          {alpaStudents.map(({ student, record }) => (
                            <div
                              key={student.id}
                              className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200/70 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-lg bg-rose-600 text-white">
                                  <UserX className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-rose-900 font-medium">
                                    NIS: {student.nis} · <b>ALPA:</b> {record.notes || 'Tanpa keterangan'}
                                  </p>
                                </div>
                              </div>

                              {onSendWhatsApp && (
                                <button
                                  type="button"
                                  onClick={() => onSendWhatsApp(record)}
                                  title="Kirim Pesan WhatsApp ke Wali"
                                  className="p-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-700 border border-rose-200 shadow-xs cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}

                          {terlambatStudents.map(({ student, record }) => (
                            <div
                              key={student.id}
                              className="p-2 rounded-xl bg-amber-50/60 border border-amber-200/60 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <Clock className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                                <div>
                                  <span className="font-bold text-slate-800">{student.name}</span>
                                  <span className="text-[11px] text-amber-800 ml-1.5">
                                    (Tiba {record.time} WIB - {record.notes || 'Terlambat'})
                                  </span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {belumAbsenStudents.length === 0 && totalIssues === 0 && terlambatStudents.length === 0 && (
                        <div className="p-4 text-center text-xs text-emerald-700 font-semibold bg-emerald-50/50 border border-emerald-200 rounded-xl">
                          Semua siswa di kelas {cls} sudah hadir tepat waktu.
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                    {onOpenAbsentInput && (
                      <button
                        type="button"
                        onClick={() => onOpenAbsentInput(cls)}
                        className="text-xs font-bold text-amber-700 hover:text-amber-800 hover:underline cursor-pointer"
                      >
                        Input Izin / Sakit / Alpa Kelas {cls}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectClass && onSelectClass(cls)}
                      className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer ml-auto"
                    >
                      Buka Tabel Presensi Lengkap Kelas {cls} →
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Dedicated Enlarged Monitoring Preview Modal */}
      {isPreviewOpen && (
        <div
          ref={previewContainerRef}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col p-2 sm:p-4 overflow-hidden"
        >
          <div className="bg-slate-50 rounded-2xl border border-slate-200 shadow-2xl flex flex-col flex-1 overflow-hidden">
            {/* Top Preview Toolbar */}
            <div className="bg-gradient-to-r from-emerald-900 via-emerald-950 to-slate-950 text-white px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-amber-400 text-emerald-950 shrink-0">
                  <Monitor className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[10px] font-extrabold uppercase tracking-wider">
                      Pratinjau Pemantauan Live
                    </span>
                    <span className="text-xs font-mono text-amber-300 font-bold">
                      {todayDateStr}
                    </span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-black mt-0.5">
                    {focusedPreviewData
                      ? `Monitoring Kehadiran Kelas ${focusedPreviewData.cls}`
                      : 'Monitoring Total Hadir & Belum Absen Per Kelas'}
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {categories.length > 0 && (
                  <select
                    value={activeCategoryId}
                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                    className="px-3 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold border border-white/20"
                  >
                    <option value="all">Semua Sesi Hari Ini</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                {previewFocusClass === 'all' && (
                  <div className="inline-flex bg-white/10 p-1 rounded-xl border border-white/15 gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewAllLayout('one_screen')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        previewAllLayout === 'one_screen'
                          ? 'bg-amber-400 text-emerald-950 shadow-xs'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>1 Layar Semua Kelas</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewAllLayout('cards')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        previewAllLayout === 'cards'
                          ? 'bg-amber-400 text-emerald-950 shadow-xs'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Kartu Detail</span>
                    </button>
                  </div>
                )}

                <select
                  value={previewFocusClass}
                  onChange={(e) => setPreviewFocusClass(e.target.value)}
                  className="px-3 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold border border-white/20"
                >
                  <option value="all">Semua Kelas ({classes.length})</option>
                  {classes.map((c) => (
                    <option key={c} value={c}>
                      Fokus Kelas {c}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    const next = !monitoringSoundEnabled;
                    setMonitoringSoundEnabled(next);
                    if (next) soundFx.playSuccess();
                  }}
                  title={
                    monitoringSoundEnabled
                      ? 'Suara notifikasi scan QR aktif'
                      : 'Suara notifikasi scan QR dibisukan'
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    monitoringSoundEnabled
                      ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-100'
                      : 'bg-white/10 hover:bg-white/20 border-white/20 text-slate-300'
                  }`}
                >
                  {monitoringSoundEnabled ? (
                    <Volume2 className="w-4 h-4 text-amber-300" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-300" />
                  )}
                  <span>{monitoringSoundEnabled ? 'Suara Aktif' : 'Bisu'}</span>
                </button>

                <button
                  type="button"
                  onClick={togglePreviewFullscreen}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold cursor-pointer"
                >
                  {previewIsFullscreen ? (
                    <Minimize2 className="w-4 h-4 text-amber-300" />
                  ) : (
                    <Maximize2 className="w-4 h-4 text-amber-300" />
                  )}
                  <span>{previewIsFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}</span>
                </button>

                <button
                  type="button"
                  onClick={closeEnlargedPreview}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>Tutup Pratinjau</span>
                </button>
              </div>
            </div>

            {/* Global KPI Strip Inside Preview */}
            <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 tabular-nums">
                <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-600" />
                  <span>Total: {overallSummary.totalStudents}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-extrabold text-emerald-800">
                  Hadir: {overallSummary.totalPresent} ({overallSummary.percent}%)
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-extrabold text-amber-800">
                  Belum Absen: {overallSummary.totalBelum}
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-bold text-blue-800">
                  Izin: {overallSummary.totalIzin}
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-purple-50 border border-purple-200 text-xs font-bold text-purple-800">
                  Sakit: {overallSummary.totalSakit}
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                  Alpa: {overallSummary.totalAlpa}
                </div>
                {overallSummary.totalTelat > 0 && (
                  <div className="px-3 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-xs font-bold text-amber-900">
                    Telat: {overallSummary.totalTelat}
                  </div>
                )}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  placeholder="Cari nama, NIS, atau kelas..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Enlarged Preview Body */}
            <div
              className={`flex-1 p-3 sm:p-5 ${
                !focusedPreviewData && previewAllLayout === 'one_screen'
                  ? 'overflow-y-auto lg:overflow-hidden flex flex-col'
                  : 'overflow-y-auto space-y-5'
              }`}
            >
              {focusedPreviewData ? (
                (() => {
                  const q = previewSearch.trim().toLowerCase();
                  const filteredPresent = focusedPreviewData.presentCombinedStudents.filter(
                    ({ student }) =>
                      !q ||
                      student.name.toLowerCase().includes(q) ||
                      student.nis.toLowerCase().includes(q)
                  );
                  const filteredBelum = focusedPreviewData.belumAbsenStudents.filter(
                    ({ student }) =>
                      !q ||
                      student.name.toLowerCase().includes(q) ||
                      student.nis.toLowerCase().includes(q)
                  );
                  const filteredSakit = focusedPreviewData.sakitStudents.filter(
                    ({ student }) =>
                      !q ||
                      student.name.toLowerCase().includes(q) ||
                      student.nis.toLowerCase().includes(q)
                  );
                  const filteredIzin = focusedPreviewData.izinStudents.filter(
                    ({ student }) =>
                      !q ||
                      student.name.toLowerCase().includes(q) ||
                      student.nis.toLowerCase().includes(q)
                  );
                  const filteredAlpa = focusedPreviewData.alpaStudents.filter(
                    ({ student }) =>
                      !q ||
                      student.name.toLowerCase().includes(q) ||
                      student.nis.toLowerCase().includes(q)
                  );

                  return (
                    <div className="space-y-5">
                      {/* Back to all classes bar + Class KPI cards */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setPreviewFocusClass('all')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          <LayoutGrid className="w-4 h-4 text-emerald-700" />
                          <span>Lihat Semua Kelas</span>
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          {onOpenAbsentInput && (
                            <button
                              type="button"
                              onClick={() => {
                                void closeEnlargedPreview();
                                onOpenAbsentInput(focusedPreviewData.cls);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold cursor-pointer"
                            >
                              Input Izin/Sakit/Alpa Kelas {focusedPreviewData.cls}
                            </button>
                          )}
                          {onSelectClass && (
                            <button
                              type="button"
                              onClick={() => {
                                void closeEnlargedPreview();
                                onSelectClass(focusedPreviewData.cls);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                            >
                              Buka Tabel Presensi Kelas {focusedPreviewData.cls} →
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
                          <p className="text-[11px] font-bold uppercase text-emerald-700">
                            Total Hadir
                          </p>
                          <p className="text-3xl font-black text-emerald-800 mt-1">
                            {focusedPreviewData.totalPresent}
                            <span className="text-base font-bold text-slate-400">
                              /{focusedPreviewData.totalInClass}
                            </span>
                          </p>
                          <p className="text-xs font-bold text-emerald-600 mt-0.5">
                            {focusedPreviewData.percentage}% Kehadiran
                          </p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
                          <p className="text-[11px] font-bold uppercase text-amber-700">
                            Belum Absen
                          </p>
                          <p className="text-3xl font-black text-amber-700 mt-1">
                            {focusedPreviewData.belumAbsenStudents.length}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">Menunggu scan / input</p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-purple-200 shadow-2xs">
                          <p className="text-[11px] font-bold uppercase text-purple-700">
                            Izin &amp; Sakit
                          </p>
                          <p className="text-3xl font-black text-purple-800 mt-1">
                            {focusedPreviewData.izinStudents.length +
                              focusedPreviewData.sakitStudents.length}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {focusedPreviewData.izinStudents.length} Izin ·{' '}
                            {focusedPreviewData.sakitStudents.length} Sakit
                          </p>
                        </div>
                        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-2xs">
                          <p className="text-[11px] font-bold uppercase text-rose-700">
                            Alpa &amp; Terlambat
                          </p>
                          <p className="text-3xl font-black text-rose-700 mt-1">
                            {focusedPreviewData.alpaStudents.length}
                          </p>
                          <p className="text-xs text-amber-700 font-semibold mt-0.5">
                            {focusedPreviewData.terlambatStudents.length} Terlambat
                          </p>
                        </div>
                      </div>

                      {/* Side-by-side Split Columns: Sudah Hadir vs Belum Absen & Kendala */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {/* Column 1: Hadir */}
                        <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden flex flex-col">
                          <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                            <div className="flex items-center gap-2 font-extrabold text-sm text-emerald-900">
                              <UserCheck className="w-4 h-4 text-emerald-700" />
                              <span>Siswa Sudah Hadir ({filteredPresent.length})</span>
                            </div>
                          </div>
                          <div className="divide-y divide-slate-100 max-h-[52vh] overflow-y-auto">
                            {filteredPresent.length === 0 ? (
                              <div className="p-8 text-center text-xs text-slate-400">
                                Belum ada siswa yang tercatat hadir.
                              </div>
                            ) : (
                              filteredPresent.map(({ student, record, allRecords }, idx) => {
                                const isLate = record.status === 'terlambat';
                                const sessionsSummary =
                                  activeCategoryId === 'all'
                                    ? allRecords.map((r) => r.categoryName).join(', ')
                                    : record.categoryName;
                                return (
                                  <div
                                    key={student.id}
                                    className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-emerald-50/40"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                                        {idx + 1}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="font-bold text-sm text-slate-900 truncate">
                                          {student.name}
                                        </p>
                                        <p className="text-[11px] text-slate-500 truncate">
                                          NIS: <span className="font-mono">{student.nis}</span> ·{' '}
                                          {sessionsSummary}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="text-xs font-mono text-slate-600">
                                        {record.time} WIB
                                      </span>
                                      <span
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                                          isLate
                                            ? 'bg-amber-100 text-amber-800'
                                            : 'bg-emerald-100 text-emerald-800'
                                        }`}
                                      >
                                        {isLate ? 'Telat' : 'Hadir'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>

                        {/* Column 2: Belum Absen & Izin/Sakit/Alpa */}
                        <div className="bg-white rounded-2xl border border-amber-200 shadow-xs overflow-hidden flex flex-col">
                          <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
                            <div className="flex items-center gap-2 font-extrabold text-sm text-amber-950">
                              <UserX className="w-4 h-4 text-amber-700" />
                              <span>
                                Belum Absen &amp; Izin/Sakit/Alpa (
                                {filteredBelum.length +
                                  filteredSakit.length +
                                  filteredIzin.length +
                                  filteredAlpa.length}
                                )
                              </span>
                            </div>
                          </div>
                          <div className="p-3 space-y-3 max-h-[52vh] overflow-y-auto">
                            {filteredBelum.length > 0 && (
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-extrabold uppercase text-amber-800 tracking-wider px-1">
                                  Belum Absen ({filteredBelum.length})
                                </p>
                                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                                  {filteredBelum.map(({ student }) => (
                                    <div
                                      key={student.id}
                                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <p className="font-bold text-slate-900 truncate">
                                          {student.name}
                                        </p>
                                        <p className="text-[11px] font-mono text-slate-400">
                                          NIS: {student.nis}
                                        </p>
                                      </div>
                                      {onQuickMarkAbsent && (
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onQuickMarkAbsent(
                                                student,
                                                'izin',
                                                activeCategoryId !== 'all'
                                                  ? activeCategoryId
                                                  : undefined
                                              )
                                            }
                                            className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-bold cursor-pointer"
                                          >
                                            Izin
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onQuickMarkAbsent(
                                                student,
                                                'sakit',
                                                activeCategoryId !== 'all'
                                                  ? activeCategoryId
                                                  : undefined
                                              )
                                            }
                                            className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white font-bold cursor-pointer"
                                          >
                                            Sakit
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onQuickMarkAbsent(
                                                student,
                                                'alpa',
                                                activeCategoryId !== 'all'
                                                  ? activeCategoryId
                                                  : undefined
                                              )
                                            }
                                            className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white font-bold cursor-pointer"
                                          >
                                            Alpa
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {filteredSakit.map(({ student, record }) => (
                              <div
                                key={student.id}
                                className="p-2.5 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-purple-900">
                                    SAKIT: {record.notes || 'Surat dokter terlampir'}
                                  </p>
                                </div>
                                {onSendWhatsApp && (
                                  <button
                                    type="button"
                                    onClick={() => onSendWhatsApp(record)}
                                    className="p-1.5 rounded-lg bg-white text-purple-700 border border-purple-200 cursor-pointer"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}

                            {filteredIzin.map(({ student, record }) => (
                              <div
                                key={student.id}
                                className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-blue-900">
                                    IZIN: {record.notes || 'Keperluan keluarga'}
                                  </p>
                                </div>
                                {onSendWhatsApp && (
                                  <button
                                    type="button"
                                    onClick={() => onSendWhatsApp(record)}
                                    className="p-1.5 rounded-lg bg-white text-blue-700 border border-blue-200 cursor-pointer"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}

                            {filteredAlpa.map(({ student, record }) => (
                              <div
                                key={student.id}
                                className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <p className="font-bold text-slate-900">{student.name}</p>
                                  <p className="text-[11px] text-rose-900">
                                    ALPA: {record.notes || 'Tanpa keterangan'}
                                  </p>
                                </div>
                                {onSendWhatsApp && (
                                  <button
                                    type="button"
                                    onClick={() => onSendWhatsApp(record)}
                                    className="p-1.5 rounded-lg bg-white text-rose-700 border border-rose-200 cursor-pointer"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}

                            {filteredBelum.length === 0 &&
                              filteredSakit.length === 0 &&
                              filteredIzin.length === 0 &&
                              filteredAlpa.length === 0 && (
                                <div className="p-8 text-center text-xs font-semibold text-emerald-700">
                                  Semua siswa di kelas {focusedPreviewData.cls} sudah hadir.
                                </div>
                              )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : previewAllLayout === 'one_screen' ? (
                (() => {
                  const filteredClasses = classBreakdown.filter((item) => {
                    const q = previewSearch.trim().toLowerCase();
                    if (!q) return true;
                    if (item.cls.toLowerCase().includes(q)) return true;
                    return (
                      item.presentCombinedStudents.some(
                        (x) =>
                          x.student.name.toLowerCase().includes(q) ||
                          x.student.nis.toLowerCase().includes(q)
                      ) ||
                      item.belumAbsenStudents.some(
                        (x) =>
                          x.student.name.toLowerCase().includes(q) ||
                          x.student.nis.toLowerCase().includes(q)
                      )
                    );
                  });

                  const count = filteredClasses.length;
                  const gridColsClass =
                    count <= 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : count <= 4
                      ? 'grid-cols-2 lg:grid-cols-4'
                      : count <= 6
                      ? 'grid-cols-2 md:grid-cols-3'
                      : count <= 8
                      ? 'grid-cols-2 md:grid-cols-4'
                      : count <= 12
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                      : count <= 15
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                      : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6';

                  if (filteredClasses.length === 0) {
                    return (
                      <div className="m-auto text-center text-sm text-slate-400 font-semibold">
                        Tidak ada kelas atau siswa yang sesuai dengan pencarian.
                      </div>
                    );
                  }

                  return (
                    <div
                      className={`grid ${gridColsClass} gap-2.5 sm:gap-3 lg:h-full lg:auto-rows-fr`}
                    >
                      {filteredClasses.map((item) => {
                        const allPresentDone =
                          item.belumAbsenStudents.length === 0 &&
                          item.sakitStudents.length === 0 &&
                          item.izinStudents.length === 0 &&
                          item.alpaStudents.length === 0 &&
                          item.totalInClass > 0;
                        return (
                          <button
                            key={`onescreen-${item.cls}`}
                            type="button"
                            onClick={() => setPreviewFocusClass(item.cls)}
                            title={`Klik untuk melihat detail siswa Kelas ${item.cls}`}
                            className={`bg-white rounded-2xl border p-3 sm:p-3.5 text-left flex flex-col justify-between gap-2 transition hover:shadow-md cursor-pointer ${
                              allPresentDone
                                ? 'border-emerald-300 hover:border-emerald-500'
                                : item.belumAbsenStudents.length > 0
                                ? 'border-amber-200 hover:border-amber-400'
                                : 'border-slate-200 hover:border-emerald-400'
                            }`}
                          >
                            <div className="space-y-1.5 w-full">
                              <div className="flex items-center justify-between gap-1.5">
                                <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">
                                  Kelas {item.cls}
                                </h3>
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-xs font-black font-mono tabular-nums shrink-0 ${
                                    item.percentage >= 90
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : item.percentage >= 75
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {item.percentage}%
                                </span>
                              </div>

                              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    item.percentage >= 90
                                      ? 'bg-emerald-500'
                                      : item.percentage >= 75
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${item.percentage}%` }}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 w-full tabular-nums">
                              <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80">
                                <p className="text-[10px] font-bold uppercase text-emerald-700 leading-none">
                                  Hadir
                                </p>
                                <p className="text-xl sm:text-2xl font-black text-emerald-900 leading-tight mt-0.5">
                                  {item.totalPresent}
                                  <span className="text-xs font-bold text-emerald-700/70">
                                    /{item.totalInClass}
                                  </span>
                                </p>
                              </div>
                              <div className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200/80">
                                <p className="text-[10px] font-bold uppercase text-amber-700 leading-none">
                                  Belum
                                </p>
                                <p className="text-xl sm:text-2xl font-black text-amber-800 leading-tight mt-0.5">
                                  {item.belumAbsenStudents.length}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-1 text-[10px] font-bold tabular-nums w-full pt-0.5 border-t border-slate-100">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-blue-700">I:{item.izinStudents.length}</span>
                                <span className="text-purple-700">S:{item.sakitStudents.length}</span>
                                <span className="text-rose-700">A:{item.alpaStudents.length}</span>
                                {item.terlambatStudents.length > 0 && (
                                  <span className="text-amber-700">
                                    T:{item.terlambatStudents.length}
                                  </span>
                                )}
                              </div>
                              <span className="text-emerald-700 font-extrabold shrink-0">
                                Detail →
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()
              ) : (
                /* All Classes Enlarged Monitoring Grid */
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {classBreakdown
                    .filter((item) => {
                      const q = previewSearch.trim().toLowerCase();
                      if (!q) return true;
                      if (item.cls.toLowerCase().includes(q)) return true;
                      return (
                        item.presentCombinedStudents.some(
                          (x) =>
                            x.student.name.toLowerCase().includes(q) ||
                            x.student.nis.toLowerCase().includes(q)
                        ) ||
                        item.belumAbsenStudents.some(
                          (x) =>
                            x.student.name.toLowerCase().includes(q) ||
                            x.student.nis.toLowerCase().includes(q)
                        )
                      );
                    })
                    .map((item) => {
                      const totalIssues =
                        item.sakitStudents.length +
                        item.izinStudents.length +
                        item.alpaStudents.length;
                      return (
                        <div
                          key={`preview-${item.cls}`}
                          className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-emerald-400 transition"
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <h3 className="text-lg font-black text-slate-900">
                                  Kelas {item.cls}
                                </h3>
                                <p className="text-xs text-slate-500">
                                  {item.totalInClass} Siswa Aktif
                                </p>
                              </div>
                              <span
                                className={`text-lg font-black font-mono tabular-nums px-3 py-1 rounded-xl ${
                                  item.percentage >= 90
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.percentage >= 75
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-800'
                                }`}
                              >
                                {item.percentage}%
                              </span>
                            </div>

                            <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  item.percentage >= 90
                                    ? 'bg-emerald-500'
                                    : item.percentage >= 75
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-600'
                                }`}
                                style={{ width: `${item.percentage}%` }}
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                                <p className="text-[11px] font-bold uppercase text-emerald-700">
                                  Total Hadir
                                </p>
                                <p className="text-3xl font-black text-emerald-900 leading-tight mt-0.5">
                                  {item.totalPresent}
                                </p>
                              </div>
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                                <p className="text-[11px] font-bold uppercase text-amber-700">
                                  Belum Absen
                                </p>
                                <p className="text-3xl font-black text-amber-800 leading-tight mt-0.5">
                                  {item.belumAbsenStudents.length}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                                Izin: {item.izinStudents.length}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700">
                                Sakit: {item.sakitStudents.length}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700">
                                Alpa: {item.alpaStudents.length}
                              </span>
                              {item.terlambatStudents.length > 0 && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Telat: {item.terlambatStudents.length}
                                </span>
                              )}
                            </div>

                            {item.belumAbsenStudents.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px]">
                                <p className="font-bold text-slate-600 mb-1">
                                  Belum Absen ({item.belumAbsenStudents.length}):
                                </p>
                                <p className="text-slate-700 line-clamp-2">
                                  {item.belumAbsenStudents
                                    .slice(0, 5)
                                    .map((b) => b.student.name)
                                    .join(', ')}
                                  {item.belumAbsenStudents.length > 5
                                    ? ` +${item.belumAbsenStudents.length - 5} lainnya`
                                    : ''}
                                </p>
                              </div>
                            )}

                            {item.belumAbsenStudents.length === 0 &&
                              totalIssues === 0 &&
                              item.totalInClass > 0 && (
                                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                                  <CheckCircle className="w-4 h-4 shrink-0" />
                                  <span>Semua siswa kelas {item.cls} sudah hadir</span>
                                </div>
                              )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setPreviewFocusClass(item.cls)}
                            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-amber-300" />
                            <span>Buka Detail Siswa Kelas {item.cls}</span>
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>

          {/* Live Bottom QR Scan Notification inside Enlarged/Fullscreen Monitoring */}
          {qrToast && (
            <div
              key={qrToast.id}
              className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-lg rounded-2xl border-2 shadow-2xl px-4 py-3 flex items-center justify-between gap-3 animate-fade-in ${
                qrToast.record.status === 'terlambat'
                  ? 'bg-amber-950 text-white border-amber-400'
                  : 'bg-emerald-950 text-white border-emerald-400'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`p-2.5 rounded-xl shrink-0 ${
                    qrToast.record.status === 'terlambat'
                      ? 'bg-amber-400 text-amber-950'
                      : 'bg-emerald-400 text-emerald-950'
                  }`}
                >
                  <QrCode className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider">
                    <span className="text-amber-300">Scan QR Masuk</span>
                    <span className="text-white/40">•</span>
                    <span className="text-emerald-200 truncate">{qrToast.record.categoryName}</span>
                    <span className="text-white/40">•</span>
                    <span className="font-mono text-white/90">{qrToast.record.time} WIB</span>
                  </div>
                  <p className="text-sm font-black text-white truncate mt-0.5">
                    {qrToast.record.studentName}{' '}
                    <span className="font-bold text-amber-300">({qrToast.record.classId})</span>
                  </p>
                  {qrToast.extraCount > 0 && (
                    <p className="text-[11px] text-emerald-200 font-semibold">
                      +{qrToast.extraCount} siswa lain baru saja scan QR
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                    qrToast.record.status === 'terlambat'
                      ? 'bg-amber-400 text-amber-950'
                      : 'bg-emerald-400 text-emerald-950'
                  }`}
                >
                  {qrToast.record.status === 'terlambat' ? 'Terlambat' : 'Hadir'}
                </span>
                <button
                  type="button"
                  onClick={() => setQrToast(null)}
                  className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Tutup notifikasi scan QR"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Bottom QR Scan Notification when on Dashboard Monitoring */}
      {!isPreviewOpen && qrToast && (
        <div
          key={qrToast.id}
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-lg rounded-2xl border-2 shadow-2xl px-4 py-3 flex items-center justify-between gap-3 animate-fade-in ${
            qrToast.record.status === 'terlambat'
              ? 'bg-amber-950 text-white border-amber-400'
              : 'bg-emerald-950 text-white border-emerald-400'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                qrToast.record.status === 'terlambat'
                  ? 'bg-amber-400 text-amber-950'
                  : 'bg-emerald-400 text-emerald-950'
              }`}
            >
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider">
                <span className="text-amber-300">Scan QR Masuk</span>
                <span className="text-white/40">•</span>
                <span className="text-emerald-200 truncate">{qrToast.record.categoryName}</span>
                <span className="text-white/40">•</span>
                <span className="font-mono text-white/90">{qrToast.record.time} WIB</span>
              </div>
              <p className="text-sm font-black text-white truncate mt-0.5">
                {qrToast.record.studentName}{' '}
                <span className="font-bold text-amber-300">({qrToast.record.classId})</span>
              </p>
              {qrToast.extraCount > 0 && (
                <p className="text-[11px] text-emerald-200 font-semibold">
                  +{qrToast.extraCount} siswa lain baru saja scan QR
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                qrToast.record.status === 'terlambat'
                  ? 'bg-amber-400 text-amber-950'
                  : 'bg-emerald-400 text-emerald-950'
              }`}
            >
              {qrToast.record.status === 'terlambat' ? 'Terlambat' : 'Hadir'}
            </span>
            <button
              type="button"
              onClick={() => setQrToast(null)}
              className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Tutup notifikasi scan QR"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
