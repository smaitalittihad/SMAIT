import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AttendanceRecord,
  AttendanceStatus,
  ExamSubject,
  SchoolClass,
  Student,
} from '../../types';
import { getLocalDateStr } from '../../utils/dateUtils';
import { soundFx } from '../../services/audioService';
import { normalizeSubjectKey, toSubjectCategoryId } from '../../utils/subjectAttendance';
import { doesClassMatchExamSubject, formatSubjectTargetSummary } from '../Exam/examUtils';
import {
  BookMarked,
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  Search,
  Volume2,
  VolumeX,
  SwitchCamera,
  Flashlight,
  Maximize2,
  Minimize2,
  Table2,
  Trash2,
  UserCheck,
  Loader2,
  Send,
} from 'lucide-react';

const SUPPORTED_SCAN_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
];

interface CameraDeviceInfo {
  id: string;
  label: string;
}

interface FloatingOverlayItem {
  uid: string;
  studentName: string;
  classId: string;
  statusLabel: string;
  isAlready: boolean;
  isFading: boolean;
}

interface TeacherSubjectAttendanceViewProps {
  assignedSubjects: string[];
  students: Student[];
  subjectRecords: AttendanceRecord[];
  currentUserName: string;
  isSuperAdmin?: boolean;
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
  onAddAttendance: (record: Omit<AttendanceRecord, 'id'>) => void;
  onBatchAddAttendance: (records: Omit<AttendanceRecord, 'id'>[]) => Promise<void>;
  onDeleteRecord: (recordId: string) => void;
  onOpenSubjectRecap?: () => void;
}

export function TeacherSubjectAttendanceView({
  assignedSubjects,
  students,
  subjectRecords,
  currentUserName,
  isSuperAdmin = false,
  examSubjects = [],
  schoolClasses = [],
  onAddAttendance,
  onBatchAddAttendance,
  onDeleteRecord,
  onOpenSubjectRecap,
}: TeacherSubjectAttendanceViewProps) {
  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  const [selectedSubject, setSelectedSubject] = useState<string>(assignedSubjects[0] || '');
  const effectiveSubject = assignedSubjects.includes(selectedSubject)
    ? selectedSubject
    : assignedSubjects[0] || '';
  const effectiveCategoryId = effectiveSubject ? toSubjectCategoryId(effectiveSubject) : '';

  const matchedExamSubject = useMemo(() => {
    if (!effectiveSubject) return undefined;
    const targetKey = normalizeSubjectKey(effectiveSubject);
    return examSubjects.find((es) => normalizeSubjectKey(es.name) === targetKey);
  }, [examSubjects, effectiveSubject]);

  const eligibleStudents = useMemo(
    () =>
      activeStudents.filter((s) =>
        doesClassMatchExamSubject(s.classId, matchedExamSubject, schoolClasses)
      ),
    [activeStudents, matchedExamSubject, schoolClasses]
  );

  const classes = useMemo(() => {
    const set = new Set(eligibleStudents.map((s) => s.classId).filter(Boolean));
    return Array.from(set).sort();
  }, [eligibleStudents]);

  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateStr());
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const effectiveSelectedClass =
    selectedClass === 'all' || classes.includes(selectedClass) ? selectedClass : 'all';
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionTopicNote, setSessionTopicNote] = useState('');

  // Camera Scanner states
  const [isScanning, setIsScanning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [availableCameras, setAvailableCameras] = useState<CameraDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [floatingNotices, setFloatingNotices] = useState<FloatingOverlayItem[]>([]);
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const scannerPanelRef = useRef<HTMLDivElement | null>(null);
  const floatingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const optimisticMarkedRef = useRef<Set<string>>(new Set());

  const dateSubjectRecords = useMemo(() => {
    if (!effectiveCategoryId) return [];
    return subjectRecords.filter(
      (r) => r.categoryId === effectiveCategoryId && r.date === selectedDate
    );
  }, [subjectRecords, effectiveCategoryId, selectedDate]);

  const recordByStudentId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    dateSubjectRecords.forEach((r) => map.set(r.studentId, r));
    return map;
  }, [dateSubjectRecords]);

  const classFilteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eligibleStudents
      .filter((s) => {
        if (effectiveSelectedClass !== 'all' && s.classId !== effectiveSelectedClass) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.classId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [eligibleStudents, effectiveSelectedClass, searchQuery]);

  const stats = useMemo(() => {
    let h = 0;
    let t = 0;
    let i = 0;
    let s = 0;
    let a = 0;
    let recorded = 0;
    classFilteredStudents.forEach((stu) => {
      const rec = recordByStudentId.get(stu.id);
      if (rec) {
        recorded++;
        if (rec.status === 'hadir') h++;
        else if (rec.status === 'terlambat') t++;
        else if (rec.status === 'izin') i++;
        else if (rec.status === 'sakit') s++;
        else if (rec.status === 'alpa') a++;
      }
    });
    return {
      total: classFilteredStudents.length,
      h,
      t,
      i,
      s,
      a,
      unmarked: Math.max(0, classFilteredStudents.length - recorded),
    };
  }, [classFilteredStudents, recordByStudentId]);

  const pushFloatingToast = useCallback(
    (studentName: string, classId: string, statusLabel: string, isAlready: boolean) => {
      const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setFloatingNotices((prev) =>
        [{ uid, studentName, classId, statusLabel, isAlready, isFading: false }, ...prev].slice(
          0,
          3
        )
      );
      const tFade = setTimeout(() => {
        setFloatingNotices((prev) =>
          prev.map((item) => (item.uid === uid ? { ...item, isFading: true } : item))
        );
      }, 3300);
      const tRemove = setTimeout(() => {
        setFloatingNotices((prev) => prev.filter((item) => item.uid !== uid));
      }, 4000);
      floatingTimersRef.current.push(tFade, tRemove);
    },
    []
  );

  const markStudentStatus = useCallback(
    (
      student: Student,
      status: AttendanceStatus,
      method: 'qr_scan' | 'manual' = 'manual',
      noteOverride?: string
    ) => {
      if (!effectiveSubject || !effectiveCategoryId) return;
      const now = new Date();
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const defaultNote =
        sessionTopicNote.trim() ||
        `Presensi Mapel ${effectiveSubject}`;
      onAddAttendance({
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        categoryId: effectiveCategoryId,
        categoryName: effectiveSubject,
        date: selectedDate,
        time: timeStr,
        status,
        notes: noteOverride ?? defaultNote,
        method,
        verifiedBy: currentUserName,
        notifiedParent: false,
      });
    },
    [
      effectiveSubject,
      effectiveCategoryId,
      selectedDate,
      sessionTopicNote,
      onAddAttendance,
      currentUserName,
    ]
  );

  const handleDecodedCode = useCallback(
    (rawCode: string, method: 'qr_scan' | 'manual' = 'qr_scan') => {
      const code = rawCode.trim();
      if (!code || !effectiveSubject || !effectiveCategoryId) return;

      const nowMs = Date.now();
      if (
        method === 'qr_scan' &&
        lastDecodedRef.current.code === code &&
        nowMs - lastDecodedRef.current.at < 2000
      ) {
        return;
      }
      lastDecodedRef.current = { code, at: nowMs };

      const matched = activeStudents.find(
        (s) =>
          s.nis.trim().toLowerCase() === code.toLowerCase() ||
          s.nisn.trim().toLowerCase() === code.toLowerCase() ||
          s.qrCodeData.trim().toLowerCase() === code.toLowerCase()
      );

      if (!matched) {
        if (soundEnabled) soundFx.playError();
        pushFloatingToast(`Kode "${code}" tidak dikenal`, '-', 'TIDAK DITEMUKAN', true);
        return;
      }

      if (!doesClassMatchExamSubject(matched.classId, matchedExamSubject, schoolClasses)) {
        if (soundEnabled) soundFx.playError();
        pushFloatingToast(
          matched.name,
          matched.classId,
          `TIDAK TERDAFTAR DI ${effectiveSubject.toUpperCase()}`,
          true
        );
        return;
      }

      const key = `${matched.id}_${effectiveCategoryId}_${selectedDate}`;
      const existing = recordByStudentId.get(matched.id) || optimisticMarkedRef.current.has(key);
      if (existing) {
        if (soundEnabled) soundFx.playSuccess();
        pushFloatingToast(matched.name, matched.classId, 'SUDAH DIABSEN', true);
        return;
      }

      optimisticMarkedRef.current.add(key);
      markStudentStatus(matched, 'hadir', method);
      if (soundEnabled) soundFx.playSuccess();
      pushFloatingToast(matched.name, matched.classId, 'HADIR MAPEL', false);
    },
    [
      activeStudents,
      matchedExamSubject,
      schoolClasses,
      effectiveSubject,
      effectiveCategoryId,
      selectedDate,
      recordByStudentId,
      soundEnabled,
      markStudentStatus,
      pushFloatingToast,
    ]
  );

  const stopCamera = useCallback(async () => {
    try {
      if (html5QrCodeRef.current?.isScanning) {
        await html5QrCodeRef.current.stop();
      }
    } catch {
      // ignore stop error
    }
    setIsScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startCamera = useCallback(
    async (camIdOverride?: string, facingOverride?: 'environment' | 'user') => {
      if (!effectiveSubject) return;
      setScannerError(null);
      setIsStartingCamera(true);
      try {
        await stopCamera();
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cameras && cameras.length > 0) {
          setAvailableCameras(cameras.map((c) => ({ id: c.id, label: c.label || 'Kamera' })));
        }

        if (!html5QrCodeRef.current) {
          html5QrCodeRef.current = new Html5Qrcode('mapel-qr-reader', {
            formatsToSupport: SUPPORTED_SCAN_FORMATS,
            verbose: false,
          });
        }

        const chosenId = camIdOverride || selectedCameraId;
        const chosenFacing = facingOverride || facingMode;
        const cameraConfig = chosenId ? { deviceId: { exact: chosenId } } : { facingMode: chosenFacing };

        await html5QrCodeRef.current.start(
          cameraConfig,
          { fps: 12, qrbox: { width: 250, height: 180 } },
          (decoded) => handleDecodedCode(decoded, 'qr_scan'),
          () => {}
        );
        setIsScanning(true);
        try {
          const caps = html5QrCodeRef.current.getRunningTrackCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
          };
          setTorchSupported(Boolean(caps?.torch));
        } catch {
          setTorchSupported(false);
        }
      } catch (err) {
        console.warn('Camera start error:', err);
        setScannerError('Kamera tidak dapat diakses. Pastikan izin kamera diberikan atau gunakan input NIS manual.');
      } finally {
        setIsStartingCamera(false);
      }
    },
    [effectiveSubject, stopCamera, selectedCameraId, facingMode, handleDecodedCode]
  );

  useEffect(() => {
    return () => {
      floatingTimersRef.current.forEach(clearTimeout);
      if (html5QrCodeRef.current?.isScanning) {
        html5QrCodeRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const handleToggleFullscreen = async () => {
    if (!scannerPanelRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await scannerPanelRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((p) => !p);
    }
  };

  const handleToggleTorch = async () => {
    if (!html5QrCodeRef.current?.isScanning || !torchSupported) return;
    const next = !torchOn;
    try {
      await html5QrCodeRef.current.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore torch error
    }
  };

  const handleMarkAllRemainingPresent = async () => {
    if (!effectiveSubject || !effectiveCategoryId) return;
    const unmarkedStudents = classFilteredStudents.filter((s) => !recordByStudentId.has(s.id));
    if (unmarkedStudents.length === 0) return;

    setIsSavingBatch(true);
    try {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const note = sessionTopicNote.trim() || `Presensi Mapel ${effectiveSubject}`;
      await onBatchAddAttendance(
        unmarkedStudents.map((stu) => ({
          studentId: stu.id,
          studentNis: stu.nis,
          studentName: stu.name,
          classId: stu.classId,
          categoryId: effectiveCategoryId,
          categoryName: effectiveSubject,
          date: selectedDate,
          time: timeStr,
          status: 'hadir' as const,
          notes: note,
          method: 'manual' as const,
          verifiedBy: currentUserName,
          notifiedParent: false,
        }))
      );
    } finally {
      setIsSavingBatch(false);
    }
  };

  if (assignedSubjects.length === 0) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-amber-200 shadow-sm text-center space-y-2">
        <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">
          Mata Pelajaran Belum Dipilih Admin
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          {isSuperAdmin
            ? 'Belum ada mata pelajaran pada master Guru / Mapel Ujian. Tambahkan mata pelajaran pada menu Kelola Guru terlebih dahulu.'
            : 'Admin sekolah belum memilihkan mata pelajaran yang Anda ampu pada akun Anda. Hubungi Super Admin untuk menambahkan mata pelajaran.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Menu Guru · Presensi Mata Pelajaran
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <BookMarked className="w-5 h-5 text-emerald-700" />
            <span>Presensi Kehadiran Per Mata Pelajaran</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Khusus mata pelajaran yang dipilihkan admin. Data tersimpan terpisah dari absensi harian &amp; langsung masuk ke Rekap Presensi Mapel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSubjectRecap && (
            <button
              type="button"
              onClick={onOpenSubjectRecap}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs"
            >
              <Table2 className="w-4 h-4 text-amber-300" />
              <span>Buka Rekap Lengkap Mapel</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters & Topic Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="block font-bold text-slate-600 mb-1">
            Mata Pelajaran (Pilihan Admin)
          </label>
          <select
            value={effectiveSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="w-full px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl font-extrabold text-emerald-950"
          >
            {assignedSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
          {matchedExamSubject && (
            <p className="text-[10px] font-semibold text-emerald-700 mt-1 truncate">
              Peserta: {formatSubjectTargetSummary(matchedExamSubject, classes, schoolClasses)}
            </p>
          )}
        </div>

        <div>
          <label className="block font-bold text-slate-600 mb-1">Tanggal Pertemuan</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 mb-1">Filter Kelas / Rombel</label>
          <select
            value={effectiveSelectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800"
          >
            <option value="all">Semua Kelas ({eligibleStudents.length})</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                Kelas {cls}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-600 mb-1">
            Catatan Materi / Jam Ke- (Opsional)
          </label>
          <input
            type="text"
            value={sessionTopicNote}
            onChange={(e) => setSessionTopicNote(e.target.value)}
            placeholder="Contoh: Jam 1-2 · Bab Eksponen"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
          />
        </div>
      </div>

      {/* KPI Counters */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        <div className="bg-white p-3 rounded-xl border border-slate-200 text-center">
          <p className="text-[10px] font-bold text-slate-500 uppercase">Siswa</p>
          <p className="text-lg font-black text-slate-900">{stats.total}</p>
        </div>
        <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-center">
          <p className="text-[10px] font-bold text-emerald-700 uppercase">Hadir</p>
          <p className="text-lg font-black text-emerald-900">{stats.h}</p>
        </div>
        <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-center">
          <p className="text-[10px] font-bold text-amber-700 uppercase">Terlambat</p>
          <p className="text-lg font-black text-amber-900">{stats.t}</p>
        </div>
        <div className="bg-sky-50 p-3 rounded-xl border border-sky-200 text-center">
          <p className="text-[10px] font-bold text-sky-700 uppercase">Izin</p>
          <p className="text-lg font-black text-sky-900">{stats.i}</p>
        </div>
        <div className="bg-indigo-50 p-3 rounded-xl border border-indigo-200 text-center">
          <p className="text-[10px] font-bold text-indigo-700 uppercase">Sakit</p>
          <p className="text-lg font-black text-indigo-900">{stats.s}</p>
        </div>
        <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 text-center">
          <p className="text-[10px] font-bold text-rose-700 uppercase">Alpa</p>
          <p className="text-lg font-black text-rose-900">{stats.a}</p>
        </div>
      </div>

      {/* Scanner + Quick Manual NIS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          ref={scannerPanelRef}
          className={`lg:col-span-5 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3 ${
            isFullscreen ? 'flex flex-col justify-between bg-slate-950 text-white' : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
              Pindai QR &amp; Barcode Siswa ({effectiveSubject})
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSoundEnabled((p) => !p)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title={soundEnabled ? 'Matikan Suara' : 'Nyalakan Suara'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              {torchSupported && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    torchOn ? 'bg-amber-400 text-slate-900' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                </button>
              )}
              {isScanning && (
                <button
                  type="button"
                  onClick={() => {
                    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
                    setFacingMode(nextFacing);
                    setSelectedCameraId('');
                    startCamera('', nextFacing);
                  }}
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  title="Ganti Kamera Depan/Belakang"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="relative rounded-2xl overflow-hidden bg-slate-900 min-h-[220px] flex items-center justify-center">
            <div id="mapel-qr-reader" className="w-full" />
            {!isScanning && !isStartingCamera && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 space-y-2">
                <Camera className="w-8 h-8 text-emerald-400" />
                <p className="text-xs text-slate-200">
                  Kamera siap memindai QR Code &amp; Barcode NIS siswa untuk mapel <b>{effectiveSubject}</b>.
                </p>
              </div>
            )}

            {/* Floating auto-fading scan toasts */}
            {floatingNotices.length > 0 && (
              <div className="absolute bottom-3 left-3 right-3 space-y-1.5 pointer-events-none z-10">
                {floatingNotices.map((fn) => (
                  <div
                    key={fn.uid}
                    className={`px-3 py-2 rounded-xl shadow-lg text-xs font-bold flex items-center justify-between transition-opacity duration-500 ${
                      fn.isFading ? 'opacity-0' : 'opacity-100'
                    } ${
                      fn.isAlready
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {fn.studentName} ({fn.classId})
                      </span>
                    </div>
                    <span className="text-[10px] uppercase shrink-0 ml-2">
                      {fn.statusLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {scannerError && (
            <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 p-2.5 rounded-xl">
              {scannerError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!isScanning ? (
              <button
                type="button"
                disabled={isStartingCamera}
                onClick={() => startCamera()}
                className="flex-1 py-2.5 px-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isStartingCamera ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                <span>{isStartingCamera ? 'Membuka Kamera...' : 'Mulai Scan Kamera'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="flex-1 py-2.5 px-3 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-1.5"
              >
                <CameraOff className="w-4 h-4" />
                <span>Hentikan Kamera</span>
              </button>
            )}

            {availableCameras.length > 1 && (
              <select
                value={selectedCameraId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCameraId(id);
                  if (isScanning) startCamera(id);
                }}
                className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 max-w-[160px]"
              >
                <option value="">Kamera Otomatis</option>
                {availableCameras.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Manual / Barcode Scanner USB Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualInput.trim()) return;
              handleDecodedCode(manualInput, 'manual');
              setManualInput('');
            }}
            className="flex gap-2 pt-1"
          >
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Ketik / Scan USB Barcode NIS siswa lalu Enter..."
              className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
            />
            <button
              type="submit"
              className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Absen</span>
            </button>
          </form>
        </div>

        {/* Right: Quick Attendance Student Roster Table */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama / NIS siswa..."
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <button
              type="button"
              disabled={isSavingBatch || stats.unmarked === 0}
              onClick={handleMarkAllRemainingPresent}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-300" />
              <span>
                {isSavingBatch
                  ? 'Menyimpan...'
                  : `Tandai Hadir Sisa (${stats.unmarked})`}
              </span>
            </button>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-3 w-10">No</th>
                  <th className="py-2.5 px-3">Siswa &amp; Kelas</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Ubah / Catat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classFilteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-400">
                      Tidak ada siswa aktif pada filter kelas ini.
                    </td>
                  </tr>
                ) : (
                  classFilteredStudents.map((stu, idx) => {
                    const rec = recordByStudentId.get(stu.id);
                    const buttons: { status: AttendanceStatus; code: string; cls: string }[] = [
                      { status: 'hadir', code: 'H', cls: 'bg-emerald-600 text-white' },
                      { status: 'terlambat', code: 'T', cls: 'bg-amber-500 text-slate-950' },
                      { status: 'izin', code: 'I', cls: 'bg-sky-600 text-white' },
                      { status: 'sakit', code: 'S', cls: 'bg-indigo-600 text-white' },
                      { status: 'alpa', code: 'A', cls: 'bg-rose-600 text-white' },
                    ];
                    return (
                      <tr key={stu.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2.5 px-3">
                          <p className="font-bold text-slate-900">{stu.name}</p>
                          <p className="text-[10px] font-mono text-slate-500">
                            {stu.nis} · {stu.classId}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {rec ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                rec.status === 'hadir'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : rec.status === 'terlambat'
                                  ? 'bg-amber-100 text-amber-800'
                                  : rec.status === 'izin'
                                  ? 'bg-sky-100 text-sky-800'
                                  : rec.status === 'sakit'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {rec.status} · {rec.time}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-semibold">
                              Belum diabsen
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {buttons.map((b) => {
                              const active = rec?.status === b.status;
                              return (
                                <button
                                  key={b.status}
                                  type="button"
                                  onClick={() => markStudentStatus(stu, b.status, 'manual')}
                                  className={`w-7 h-7 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                                    active
                                      ? `${b.cls} shadow-xs`
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {b.code}
                                </button>
                              );
                            })}
                            {rec && (
                              <button
                                type="button"
                                onClick={() => onDeleteRecord(rec.id)}
                                title="Hapus catatan presensi mapel"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
