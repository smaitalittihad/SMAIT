import React, { useEffect, useRef, useState, useCallback, useMemo, startTransition } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { AttendanceCategory, AttendanceRecord, Student } from '../../types';
import { soundFx } from '../../services/audioService';
import { getLocalDateStr } from '../../utils/dateUtils';
import {
  Camera,
  CameraOff,
  Volume2,
  VolumeX,
  Keyboard,
  Clock,
  Sparkles,
  Search,
  HelpCircle,
  Loader2,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  Send,
  History,
  Info,
  SwitchCamera,
  Flashlight,
  RefreshCw,
  Maximize2,
  Minimize2,
} from 'lucide-react';

const SUPPORTED_SCAN_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
];

interface CameraDeviceInfo {
  id: string;
  label: string;
}

interface RecentScanEntry {
  id: string;
  student: Student;
  categoryId: string;
  categoryName: string;
  status: AttendanceRecord['status'];
  timeStr: string;
  notes?: string;
}

interface FloatingScanOverlayItem {
  uid: string;
  entry: RecentScanEntry;
  isFading: boolean;
}

interface QrScannerViewProps {
  students: Student[];
  categories: AttendanceCategory[];
  attendanceRecords: AttendanceRecord[];
  onAddAttendance: (record: Omit<AttendanceRecord, 'id'>) => void;
  currentUserRole: string;
}

export function QrScannerView({
  students,
  categories,
  attendanceRecords,
  onAddAttendance,
  currentUserRole,
}: QrScannerViewProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categories[0]?.id || '');
  const [isScanning, setIsScanning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [availableCameras, setAvailableCameras] = useState<CameraDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Non-blocking latest scan banner + immediate in-session scan history
  const [latestScan, setLatestScan] = useState<RecentScanEntry | null>(null);
  const [floatingScans, setFloatingScans] = useState<FloatingScanOverlayItem[]>([]);
  const [sessionScanHistory, setSessionScanHistory] = useState<RecentScanEntry[]>([]);
  const [isScannerFullscreen, setIsScannerFullscreen] = useState(false);
  const [scanNotice, setScanNotice] = useState<{
    type: 'already' | 'error';
    title: string;
    message: string;
    extra?: string;
  } | null>(null);

  // Manual / Barcode input gun state
  const [manualInput, setManualInput] = useState('');

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const scannerPanelRef = useRef<HTMLDivElement | null>(null);
  const enteredNativeFullscreenRef = useRef(false);
  const floatingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastDecodedRef = useRef<{ code: string; catId: string; at: number }>({
    code: '',
    catId: '',
    at: 0,
  });
  const optimisticRecordsRef = useRef<
    Map<string, { record: AttendanceRecord; createdAt: number }>
  >(new Map());
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const qrImageInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeCategory = categories.find((c) => c.id === selectedCategoryId) || categories[0];
  const todayStr = getLocalDateStr();

  useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  // Reset duplicate frame lock whenever active session changes so same student can scan new session right away
  useEffect(() => {
    lastDecodedRef.current = { code: '', catId: selectedCategoryId, at: 0 };
    setScanNotice(null);
  }, [selectedCategoryId]);

  // O(1) Student lookup map (eliminates linear array scan on every decoded frame)
  const studentByCodeMap = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => {
      if (s.qrCodeData) map.set(s.qrCodeData.trim(), s);
      if (s.nis) map.set(s.nis.trim(), s);
      if (s.nisn) map.set(s.nisn.trim(), s);
    });
    return map;
  }, [students]);

  // O(1) Today's attendance lookup keyed by `${studentId}|${categoryId}`
  const todayRecordByStudentCat = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    attendanceRecords.forEach((r) => {
      if (r.date === todayStr) {
        const key = `${r.studentId}|${r.categoryId}`;
        if (!map.has(key)) map.set(key, r);
      }
    });
    return map;
  }, [attendanceRecords, todayStr]);

  // Per-session scan counts for today (supports multi-session mandatory tracking)
  const sessionCountsToday = useMemo(() => {
    const counts = new Map<string, number>();
    attendanceRecords.forEach((r) => {
      if (r.date === todayStr) {
        counts.set(r.categoryId, (counts.get(r.categoryId) || 0) + 1);
      }
    });
    return counts;
  }, [attendanceRecords, todayStr]);

  const activeStudentCount = useMemo(
    () => students.filter((s) => s.status === 'aktif').length,
    [students]
  );

  const pushFloatingScan = useCallback((entry: RecentScanEntry) => {
    const uid = `${entry.id}-${Math.random().toString(36).slice(2, 7)}`;
    setFloatingScans((prev) => [{ uid, entry, isFading: false }, ...prev.slice(0, 7)]);

    const fadeTimer = setTimeout(() => {
      setFloatingScans((prev) =>
        prev.map((item) => (item.uid === uid ? { ...item, isFading: true } : item))
      );
    }, 3200);

    const removeTimer = setTimeout(() => {
      setFloatingScans((prev) => prev.filter((item) => item.uid !== uid));
    }, 4000);

    floatingTimersRef.current.push(fadeTimer, removeTimer);
  }, []);

  const showTransientNotice = useCallback(
    (type: 'already' | 'error', title: string, message: string, extra?: string) => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      setScanNotice({ type, title, message, extra });
      noticeTimerRef.current = setTimeout(() => {
        setScanNotice(null);
      }, 3200);
    },
    []
  );

  // Fast, per-session scan handler (always reads latest state via processScanRef)
  const processScan = useCallback(
    (decodedText: string, skipSameCodeCooldown = false) => {
      if (!activeCategory) {
        showTransientNotice(
          'error',
          'Sesi Tidak Aktif',
          'Belum ada kategori sesi presensi yang aktif.'
        );
        return;
      }

      const trimmed = decodedText.trim();
      if (!trimmed) return;

      const nowMs = Date.now();
      // Only throttle identical QR frames within 2.5s IN THE SAME SESSION
      if (
        !skipSameCodeCooldown &&
        lastDecodedRef.current.code === trimmed &&
        lastDecodedRef.current.catId === activeCategory.id &&
        nowMs - lastDecodedRef.current.at < 2500
      ) {
        return;
      }
      lastDecodedRef.current = { code: trimmed, catId: activeCategory.id, at: nowMs };

      // O(1) lookup first, partial match fallback only when needed
      let student = studentByCodeMap.get(trimmed);
      if (!student) {
        student = students.find(
          (s) => trimmed.includes(s.nis) || (s.nisn && trimmed.includes(s.nisn))
        );
      }

      if (!student) {
        if (soundEnabled) soundFx.playError();
        showTransientNotice(
          'error',
          'Siswa Tidak Dikenali',
          `Data siswa tidak ditemukan untuk kode: "${trimmed}"`
        );
        return;
      }

      const now = new Date();
      const currentDateStr = getLocalDateStr(now);
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const sessionKey = `${student.id}|${activeCategory.id}`;
      const optEntry = optimisticRecordsRef.current.get(sessionKey);
      if (optEntry && nowMs - optEntry.createdAt > 4000) {
        optimisticRecordsRef.current.delete(sessionKey);
      }
      const existing =
        todayRecordByStudentCat.get(sessionKey) ||
        (optEntry && nowMs - optEntry.createdAt <= 4000 ? optEntry.record : undefined);

      if (existing) {
        if (soundEnabled) soundFx.playWarning();

        // List remaining active sessions this student hasn't completed today
        const remainingSessions = categories
          .filter((c) => {
            if (c.id === activeCategory.id) return false;
            const otherKey = `${student.id}|${c.id}`;
            const otherOpt = optimisticRecordsRef.current.get(otherKey);
            const hasOtherOpt = otherOpt && nowMs - otherOpt.createdAt <= 4000;
            return !todayRecordByStudentCat.has(otherKey) && !hasOtherOpt;
          })
          .map((c) => c.name);

        showTransientNotice(
          'already',
          'Sudah Melakukan Presensi',
          `${student.name} (Kelas ${student.classId}) sudah melakukan presensi pada sesi "${activeCategory.name}" pukul ${existing.time} WIB (Status: ${existing.status.toUpperCase()}).`,
          remainingSessions.length > 0
            ? `Sesi wajib lain hari ini yang belum absen: ${remainingSessions.slice(0, 3).join(', ')}${remainingSessions.length > 3 ? '...' : ''}`
            : 'Seluruh sesi aktif hari ini sudah tercatat untuk siswa ini.'
        );
        setManualInput('');
        return;
      }

      const [startH, startM] = activeCategory.startTime.split(':').map(Number);
      const scheduledStartMin = startH * 60 + startM;
      const toleranceMinutes = Math.max(0, activeCategory.lateToleranceMinutes || 0);
      const lateCutoffMin = scheduledStartMin + toleranceMinutes;
      const currentMin = now.getHours() * 60 + now.getMinutes();

      let status: AttendanceRecord['status'] = 'hadir';
      let notes: string | undefined = undefined;

      if (currentMin > lateCutoffMin) {
        status = 'terlambat';
        const lateDiff = currentMin - lateCutoffMin;
        const cutoffHH = String(Math.floor(lateCutoffMin / 60) % 24).padStart(2, '0');
        const cutoffMM = String(lateCutoffMin % 60).padStart(2, '0');
        notes = `Terlambat ${lateDiff} menit melewati batas ${cutoffHH}:${cutoffMM} (Jadwal ${activeCategory.startTime}${
          toleranceMinutes > 0 ? ` + toleransi ${toleranceMinutes} mnt` : ''
        })`;
        if (soundEnabled) soundFx.playWarning();
      } else {
        if (soundEnabled) soundFx.playSuccess();
      }

      const recordPayload: Omit<AttendanceRecord, 'id'> = {
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        categoryId: activeCategory.id,
        categoryName: activeCategory.name,
        date: currentDateStr,
        time: timeStr,
        status,
        notes,
        method: 'qr_scan',
        verifiedBy: currentUserRole || 'Admin',
        notifiedParent: status === 'terlambat',
        parentNotifiedAt: status === 'terlambat' ? `${currentDateStr} ${timeStr}` : undefined,
      };

      // Reserve immediately in ref for 4s so consecutive frames don't duplicate before state commits
      optimisticRecordsRef.current.set(sessionKey, {
        record: { ...recordPayload, id: `opt-${sessionKey}` },
        createdAt: nowMs,
      });

      const entry: RecentScanEntry = {
        id: `${student.id}-${activeCategory.id}-${nowMs}`,
        student,
        categoryId: activeCategory.id,
        categoryName: activeCategory.name,
        status,
        timeStr,
        notes,
      };

      // Instant visual update first, then commit state/Firestore in transition to avoid camera frame stutter
      setLatestScan(entry);
      pushFloatingScan(entry);
      setSessionScanHistory((prev) => [entry, ...prev.slice(0, 49)]);
      setScanNotice(null);
      setManualInput('');

      startTransition(() => {
        onAddAttendance(recordPayload);
      });
    },
    [
      activeCategory,
      categories,
      currentUserRole,
      onAddAttendance,
      pushFloatingScan,
      showTransientNotice,
      soundEnabled,
      studentByCodeMap,
      students,
      todayRecordByStudentCat,
    ]
  );

  // Always keep a ref to latest processScan so running camera callback switches sessions immediately!
  const processScanRef = useRef(processScan);
  useEffect(() => {
    processScanRef.current = processScan;
  }, [processScan]);

  // Stop existing scanner cleanly
  const stopCamera = useCallback(async () => {
    const instance = html5QrCodeRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch (err) {
        console.warn('Error stopping scanner:', err);
      }
      html5QrCodeRef.current = null;
    }
    const viewportEl = document.getElementById('qr-reader-viewport');
    const lingeringVideo = viewportEl?.querySelector('video');
    if (lingeringVideo && lingeringVideo.srcObject instanceof MediaStream) {
      lingeringVideo.srcObject.getTracks().forEach((t) => t.stop());
      lingeringVideo.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setIsScanning(false);
    setIsStartingCamera(false);
  }, []);

  // Toggle mobile camera flash/torch when hardware supports it
  const toggleTorch = async () => {
    const instance = html5QrCodeRef.current;
    if (!instance || !isScanning) return;
    try {
      const capabilities = instance.getRunningTrackCameraCapabilities();
      const torch = capabilities.torchFeature();
      if (!torch.isSupported()) {
        setTorchSupported(false);
        return;
      }
      const nextState = !torchOn;
      await torch.apply(nextState);
      setTorchOn(nextState);
    } catch (err) {
      console.warn('Torch toggle failed:', err);
    }
  };

  // Start Camera QR Scanner without competing getCameras() probes that black out mobile streams
  const startCamera = async (
    overrideCameraId?: string,
    overrideFacing?: 'environment' | 'user'
  ) => {
    if (isStartingCamera) return;
    setScannerError(null);
    setIsStartingCamera(true);

    try {
      await stopCamera();
      setIsStartingCamera(true);

      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const scannerElementId = 'qr-reader-viewport';
      const viewportEl = document.getElementById(scannerElementId);
      if (!viewportEl) {
        throw new Error('Elemen viewport kamera tidak ditemukan.');
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Browser tidak mendukung akses kamera atau halaman tidak dijalankan via HTTPS.');
      }

      const html5QrCode = new Html5Qrcode(scannerElementId, {
        formatsToSupport: SUPPORTED_SCAN_FORMATS,
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });

      html5QrCodeRef.current = html5QrCode;

      const scanConfig = {
        fps: 10,
        disableFlip: false,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const width = Math.max(200, Math.min(340, Math.floor((viewfinderWidth || 320) * 0.84)));
          const height = Math.max(150, Math.min(240, Math.floor((viewfinderHeight || 280) * 0.72)));
          return { width, height };
        },
      };

      const targetFacing = overrideFacing || facingMode;
      const alternateFacing: 'environment' | 'user' =
        targetFacing === 'environment' ? 'user' : 'environment';
      const explicitCamId =
        overrideCameraId !== undefined ? overrideCameraId : selectedCameraId;

      const candidateConstraints: Array<string | MediaTrackConstraints> = explicitCamId
        ? [explicitCamId, { facingMode: targetFacing }, { facingMode: alternateFacing }]
        : [{ facingMode: targetFacing }, { facingMode: alternateFacing }];

      let started = false;
      let lastError: unknown = null;

      for (const camConfig of candidateConstraints) {
        try {
          await html5QrCode.start(
            camConfig,
            scanConfig,
            (decodedText) => {
              // Invoke via ref so switching session dropdown never suffers from stale closure
              processScanRef.current(decodedText);
            },
            () => {
              // Normal polling frame miss
            }
          );
          started = true;
          break;
        } catch (err) {
          lastError = err;
        }
      }

      if (!started) {
        throw lastError || new Error('Kamera tidak tersedia.');
      }

      // Harden mobile <video> playback attributes (iOS Safari / Android Chrome / WebViews)
      const videoEl = viewportEl.querySelector('video');
      if (videoEl) {
        videoEl.setAttribute('autoplay', 'true');
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.setAttribute('muted', 'true');
        videoEl.autoplay = true;
        videoEl.playsInline = true;
        videoEl.muted = true;
        videoEl.style.opacity = '1';
        videoEl.style.visibility = 'visible';

        if (videoEl.readyState < 2 || videoEl.videoWidth === 0) {
          await new Promise<void>((resolve) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              videoEl.removeEventListener('loadeddata', done);
              videoEl.removeEventListener('playing', done);
              resolve();
            };
            videoEl.addEventListener('loadeddata', done);
            videoEl.addEventListener('playing', done);
            setTimeout(done, 1200);
          });
        }

        if (videoEl.paused) {
          try {
            await videoEl.play();
          } catch {
            // Ignore autoplay promise error when muted+playsInline already started
          }
        }
      }

      // Check torch capability & active track settings (zero extra getUserMedia calls!)
      try {
        const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
        setTorchSupported(Boolean(capabilities.torchFeature()?.isSupported()));
        setTorchOn(false);
      } catch {
        setTorchSupported(false);
      }

      try {
        const settings = html5QrCode.getRunningTrackSettings();
        const activeDeviceId = settings?.deviceId || '';
        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices
            .filter((d) => d.kind === 'videoinput' && d.deviceId)
            .map((d, idx) => ({
              id: d.deviceId,
              label: d.label || `Kamera ${idx + 1}`,
            }));
          if (videoInputs.length > 0) {
            setAvailableCameras(videoInputs);
            if (activeDeviceId) {
              setSelectedCameraId(activeDeviceId);
            }
          }
        }
      } catch {
        // Passive device listing failed; active camera continues cleanly
      }

      setIsScanning(true);
    } catch (err: unknown) {
      console.warn('Camera start error:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('notallowed')) {
        setScannerError(
          'Izin kamera ditolak oleh browser/iframe. Klik ikon kamera di address bar untuk mengizinkan akses kamera, atau scan dari gambar QR / input NIS.'
        );
      } else {
        setScannerError(
          `Kamera tidak dapat ditampilkan (${errMsg}). Pastikan perangkat memiliki kamera aktif dan tidak sedang dipakai aplikasi lain.`
        );
      }
      setIsScanning(false);
    } finally {
      setIsStartingCamera(false);
    }
  };

  const handleSwitchFacingMode = () => {
    const nextFacing: 'environment' | 'user' =
      facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    setSelectedCameraId('');
    if (isScanning) {
      startCamera('', nextFacing);
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannerError(null);
    try {
      const tempScanner = new Html5Qrcode('qr-file-temp', {
        formatsToSupport: SUPPORTED_SCAN_FORMATS,
        verbose: false,
      });
      const result = await tempScanner.scanFile(file, false);
      tempScanner.clear();
      processScanRef.current(result, true);
    } catch {
      setScannerError('QR Code / Barcode tidak terbaca pada gambar tersebut. Pastikan gambar jelas.');
    } finally {
      if (qrImageInputRef.current) qrImageInputRef.current.value = '';
    }
  };

  const toggleScannerFullscreen = useCallback(async () => {
    const nextState = !isScannerFullscreen;
    setIsScannerFullscreen(nextState);
    try {
      if (nextState) {
        if (!document.fullscreenElement && scannerPanelRef.current?.requestFullscreen) {
          await scannerPanelRef.current.requestFullscreen();
          enteredNativeFullscreenRef.current = true;
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        enteredNativeFullscreenRef.current = false;
        await document.exitFullscreen();
      }
    } catch {
      // Fallback gracefully to fixed CSS fullscreen overlay when iframe/browser blocks native API
    }
  }, [isScannerFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === scannerPanelRef.current) {
        setIsScannerFullscreen(true);
      } else if (!document.fullscreenElement && enteredNativeFullscreenRef.current) {
        enteredNativeFullscreenRef.current = false;
        setIsScannerFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isScannerFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        enteredNativeFullscreenRef.current = false;
        setIsScannerFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isScannerFullscreen]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      floatingTimersRef.current.forEach((t) => clearTimeout(t));
      floatingTimersRef.current = [];
      if (html5QrCodeRef.current) {
        try {
          if (html5QrCodeRef.current.isScanning) {
            html5QrCodeRef.current.stop().catch(() => {});
          }
          html5QrCodeRef.current.clear();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    processScanRef.current(manualInput.trim(), true);
  };

  const sendWhatsAppNotification = (student: Student, note?: string) => {
    const phone = student.parentPhone.replace(/[^0-9]/g, '');
    const intlPhone = phone.startsWith('0') ? '62' + phone.slice(1) : phone;
    const msg = encodeURIComponent(
      `Assalamu'alaikum Wr. Wb. Yth. Bapak/Ibu Wali dari ${student.name} (Kelas ${student.classId}). ` +
        `Kami informasikan bahwa ananda telah tercatat presensi pada sesi ${activeCategory?.name || 'Sekolah'} SMA IT AL ITTIHAD hari ini dengan status TERLAMBAT. ` +
        `${note ? `Keterangan: ${note}. ` : ''}` +
        `Mohon bimbingan dan kerjasamanya. Jazakumullahu khairan katsiran. - Bagian Kesiswaan SMA IT AL ITTIHAD`
    );
    window.open(`https://api.whatsapp.com/send?phone=${intlPhone}&text=${msg}`, '_blank');
  };

  // Current session scans for today (persisted + instant pending)
  const mergedTodayScans = useMemo(() => {
    if (!activeCategory) return [];
    const persisted = attendanceRecords.filter(
      (r) => r.categoryId === activeCategory.id && r.date === todayStr
    );
    const persistedKeys = new Set(persisted.map((r) => `${r.studentId}-${r.categoryId}`));
    const pendingLocal = sessionScanHistory
      .filter(
        (entry) =>
          entry.categoryId === activeCategory.id &&
          !persistedKeys.has(`${entry.student.id}-${entry.categoryId}`)
      )
      .map((entry) => ({
        id: entry.id,
        studentId: entry.student.id,
        studentNis: entry.student.nis,
        studentName: entry.student.name,
        classId: entry.student.classId,
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        date: todayStr,
        time: entry.timeStr,
        status: entry.status,
        notes: entry.notes,
        method: 'qr_scan' as const,
        verifiedBy: currentUserRole,
        notifiedParent: entry.status === 'terlambat',
      }));
    return [...pendingLocal, ...persisted];
  }, [activeCategory, attendanceRecords, currentUserRole, sessionScanHistory, todayStr]);

  return (
    <div className="space-y-6">
      <div id="qr-file-temp" className="hidden" />

      {/* Session Selector Banner (Strict 1 session = 1 mandatory check-in) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200/60">
              Wajib Absen Per Sesi · Scan Kontinu
            </span>
            <h2 className="text-xl font-bold text-slate-900 mt-1.5">
              Pemindai QR Code &amp; Barcode Presensi Real-Time
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              Mendukung scan QR Code maupun Barcode (NIS) melalui kamera, foto, atau barcode reader. Kamera tetap aktif tanpa konfirmasi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-emerald-600" />
              <span>Sesi Aktif:</span>
            </label>
            <select
              value={activeCategory?.id || ''}
              onChange={(e) => {
                setSelectedCategoryId(e.target.value);
                setLatestScan(null);
              }}
              className="px-3.5 py-2 bg-emerald-50/70 text-emerald-950 font-semibold rounded-xl border border-emerald-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.startTime} - {c.endTime})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={toggleScannerFullscreen}
              title="Buka tampilan scan QR layar penuh"
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-amber-300 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              <span>Fullscreen Scan</span>
            </button>
          </div>
        </div>

        {/* Clickable Per-Session Switcher Strip */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">
            Pilih Cepat Sesi:
          </span>
          {categories.map((cat) => {
            const isSelected = activeCategory?.id === cat.id;
            const count = sessionCountsToday.get(cat.id) || 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategoryId(cat.id);
                  setLatestScan(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer flex items-center gap-2 tabular-nums ${
                  isSelected
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <span>{cat.code || cat.name}</span>
                <span
                  className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-white text-emerald-700 border border-slate-200'
                  }`}
                >
                  {count}/{activeStudentCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Scanner Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Camera Scanner View (7 cols) — expands seamlessly to Fullscreen */}
        <div
          ref={scannerPanelRef}
          className={
            isScannerFullscreen
              ? 'fixed inset-0 z-50 bg-slate-950 text-white p-3 sm:p-5 flex flex-col overflow-hidden'
              : 'lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col'
          }
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b ${
              isScannerFullscreen ? 'border-slate-800' : 'border-slate-100 pb-4 mb-4'
            }`}
          >
            <div className="flex items-center gap-2">
              <Camera className={`w-5 h-5 ${isScannerFullscreen ? 'text-amber-300' : 'text-emerald-600'}`} />
              <div>
                <h3 className={`font-bold text-base ${isScannerFullscreen ? 'text-white' : 'text-slate-800'}`}>
                  Kamera Pindai · {activeCategory?.name || 'Pilih Sesi'}
                </h3>
                {isScannerFullscreen && (
                  <p className="text-[11px] text-emerald-300 font-mono">
                    {mergedTodayScans.length}/{activeStudentCount} Siswa tercatat pada sesi ini
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isScannerFullscreen && (
                <select
                  value={activeCategory?.id || ''}
                  onChange={(e) => {
                    setSelectedCategoryId(e.target.value);
                    setLatestScan(null);
                  }}
                  className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs font-bold text-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleSwitchFacingMode}
                disabled={isStartingCamera}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                  isScannerFullscreen
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
                title="Ganti Kamera Belakang / Depan"
              >
                <SwitchCamera className={`w-3.5 h-3.5 ${isScannerFullscreen ? 'text-emerald-400' : 'text-emerald-700'}`} />
                <span>{facingMode === 'environment' ? 'Belakang' : 'Depan'}</span>
              </button>

              {isScanning && torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer border ${
                    torchOn
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : isScannerFullscreen
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent'
                  }`}
                  title={torchOn ? 'Matikan Lampu Flash' : 'Nyalakan Lampu Flash'}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  <span>{torchOn ? 'Flash ON' : 'Flash'}</span>
                </button>
              )}

              {availableCameras.length > 1 && (
                <select
                  value={selectedCameraId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedCameraId(nextId);
                    if (isScanning) {
                      startCamera(nextId);
                    }
                  }}
                  className={`px-2.5 py-1.5 border rounded-lg text-xs font-semibold max-w-[160px] ${
                    isScannerFullscreen
                      ? 'bg-slate-800 border-slate-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                  title="Pilih Lensa Kamera"
                >
                  {availableCameras.map((cam) => (
                    <option key={cam.id} value={cam.id}>
                      {cam.label}
                    </option>
                  ))}
                </select>
              )}

              {isScanning && (
                <button
                  type="button"
                  onClick={() => startCamera(selectedCameraId || undefined)}
                  className={`p-2 rounded-lg transition cursor-pointer ${
                    isScannerFullscreen
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                  title="Muat Ulang Pratinjau Kamera"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => qrImageInputRef.current?.click()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  isScannerFullscreen
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
                title="Pindai QR dari file foto"
              >
                <ImageIcon className={`w-3.5 h-3.5 ${isScannerFullscreen ? 'text-emerald-400' : 'text-emerald-700'}`} />
                <span>Scan Foto</span>
              </button>
              <input
                ref={qrImageInputRef}
                type="file"
                accept="image/*"
                onChange={handleScanImageFile}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`p-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                  soundEnabled
                    ? isScannerFullscreen
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : isScannerFullscreen
                    ? 'bg-slate-800 text-slate-400'
                    : 'bg-slate-100 text-slate-400'
                }`}
                title={soundEnabled ? 'Suara Scanner Aktif' : 'Suara Scanner Senyap'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              {isScanning ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" />
                  <span>Matikan Kamera</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isStartingCamera}
                  onClick={() => startCamera()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 rounded-xl text-xs font-semibold shadow-sm transition active:scale-95 cursor-pointer"
                >
                  {isStartingCamera ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>{isStartingCamera ? 'Menghubungkan...' : 'Buka Kamera Scan'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleScannerFullscreen}
                title={isScannerFullscreen ? 'Keluar dari Layar Penuh Scan' : 'Perbesar Scan Layar Penuh'}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  isScannerFullscreen
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-amber-300'
                }`}
              >
                {isScannerFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Keluar Fullscreen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Fullscreen</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Non-blocking Live Last Scan Result Banner (hidden in fullscreen because floating overlay handles it cleanly) */}
          {!isScannerFullscreen && latestScan && (
            <div
              className={`mb-4 p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                latestScan.status === 'hadir'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    latestScan.status === 'hadir'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-500 text-white'
                  }`}
                >
                  {latestScan.status === 'hadir' ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold uppercase tracking-wide">
                      {latestScan.status === 'hadir' ? 'Scan Berhasil' : 'Scan Terlambat'}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-semibold text-emerald-800">
                      {latestScan.categoryName}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-mono tabular-nums font-bold">
                      {latestScan.timeStr} WIB
                    </span>
                  </div>
                  <p className="font-bold text-sm truncate mt-0.5">
                    {latestScan.student.name}{' '}
                    <span className="font-mono text-xs font-normal text-slate-600">
                      (Kelas {latestScan.student.classId} · NIS {latestScan.student.nis})
                    </span>
                  </p>
                  {latestScan.notes && (
                    <p className="text-[11px] text-amber-800 mt-0.5">{latestScan.notes}</p>
                  )}
                </div>
              </div>

              {latestScan.status === 'terlambat' && (
                <button
                  type="button"
                  onClick={() => sendWhatsAppNotification(latestScan.student, latestScan.notes)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Kirim WA</span>
                </button>
              )}
            </div>
          )}

          {/* Clear "Sudah Melakukan Presensi" or Error Notice (non-blocking) */}
          {scanNotice && (
            <div
              className={`mb-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                scanNotice.type === 'already'
                  ? 'bg-blue-50 border-blue-200 text-blue-950'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {scanNotice.type === 'already' ? (
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-bold">{scanNotice.title}</p>
                <p className="mt-0.5">{scanNotice.message}</p>
                {scanNotice.extra && (
                  <p className="mt-1 text-[11px] font-semibold text-blue-800">{scanNotice.extra}</p>
                )}
              </div>
            </div>
          )}

          {/* Scanner Viewport (no backdrop-blur over video to prevent GPU frame stutter) */}
          <div
            className={`relative rounded-2xl overflow-hidden bg-slate-900 flex items-center justify-center ${
              isScannerFullscreen
                ? 'flex-1 min-h-0 border border-slate-800'
                : 'min-h-[280px] border-2 border-dashed border-slate-300'
            }`}
          >
            <div
              id="qr-reader-viewport"
              className={`w-full ${
                isScannerFullscreen
                  ? 'h-full flex items-center justify-center [&_video]:max-h-full [&_video]:w-auto [&_video]:mx-auto'
                  : 'min-h-[280px]'
              }`}
            />

            {/* Floating Live Scanned Student Names (4s auto-fade, newest at top pushes older items down) */}
            {floatingScans.length > 0 && (
              <div className="absolute top-3 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-30 pointer-events-none flex flex-col gap-2">
                {floatingScans.map((item, idx) => {
                  const isLate = item.entry.status === 'terlambat';
                  return (
                    <div
                      key={item.uid}
                      className={`rounded-2xl border-2 px-4 py-3 shadow-2xl flex items-center justify-between gap-3 transition-all duration-700 ease-out ${
                        item.isFading
                          ? 'opacity-0 -translate-y-1 scale-[0.98]'
                          : 'opacity-100 translate-y-0 scale-100'
                      } ${
                        isLate
                          ? 'bg-amber-950/95 border-amber-400 text-white'
                          : idx === 0
                          ? 'bg-emerald-900/95 border-emerald-400 text-white'
                          : 'bg-slate-900/95 border-emerald-500/70 text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isLate
                              ? 'bg-amber-400 text-amber-950'
                              : 'bg-emerald-400 text-emerald-950'
                          }`}
                        >
                          {isLate ? (
                            <AlertTriangle className="w-5 h-5" />
                          ) : (
                            <CheckCircle2 className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-black text-white truncate leading-tight">
                            {item.entry.student.name}
                          </p>
                          <p className="text-[11px] font-mono text-emerald-200 truncate mt-0.5">
                            Kelas {item.entry.student.classId} · {item.entry.timeStr} WIB
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase shrink-0 ${
                          isLate
                            ? 'bg-amber-400 text-amber-950'
                            : 'bg-emerald-400 text-emerald-950'
                        }`}
                      >
                        {isLate ? 'Terlambat' : 'Hadir'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {!isScanning && !isStartingCamera && (
              <div className="absolute inset-0 z-10 bg-slate-900/95 flex items-center justify-center p-8 text-center">
                <div className="max-w-sm">
                  <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-slate-800/80 text-emerald-400 flex items-center justify-center border border-slate-700">
                    <Camera className="w-8 h-8" />
                  </div>
                  <h4 className="text-white font-bold text-base mb-1">Kamera Belum Aktif</h4>
                  <p className="text-slate-400 text-xs mb-5">
                    Klik tombol di bawah untuk mengaktifkan kamera. Pemindaian mencatat langsung ke sesi yang dipilih dan berlanjut otomatis tanpa konfirmasi.
                  </p>
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-lg transition active:scale-95 cursor-pointer"
                  >
                    Aktifkan Kamera Sekarang
                  </button>
                </div>
              </div>
            )}

            {isStartingCamera && (
              <div className="absolute inset-0 z-10 bg-slate-900/90 flex flex-col items-center justify-center text-white gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                <p className="text-xs font-semibold">Membuka pratinjau kamera...</p>
              </div>
            )}

            {scannerError && (
              <div className="absolute inset-x-4 bottom-4 z-20 p-3 bg-rose-950 text-rose-100 text-xs rounded-xl border border-rose-700 flex items-start gap-2">
                <HelpCircle className="w-4 h-4 flex-shrink-0 text-rose-300 mt-0.5" />
                <span>{scannerError}</span>
              </div>
            )}
          </div>

          {/* Manual Input / Barcode Scanner Gun Bar */}
          <div className={`pt-4 border-t ${isScannerFullscreen ? 'mt-3 border-slate-800' : 'mt-5 border-slate-100'}`}>
            <form onSubmit={handleManualSubmit} className="space-y-2">
              <label
                className={`text-xs font-semibold flex items-center justify-between ${
                  isScannerFullscreen ? 'text-slate-200' : 'text-slate-700'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Keyboard className={`w-4 h-4 ${isScannerFullscreen ? 'text-amber-300' : 'text-emerald-600'}`} />
                  Input Cepat Barcode Gun / Ketik NIS Siswa
                </span>
                <span className="text-[11px] text-slate-400 font-normal">Tekan Enter untuk merekam</span>
              </label>

              <div className="relative">
                <input
                  ref={manualInputRef}
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Scan kartu dengan barcode reader atau ketik NIS..."
                  className={`w-full pl-10 pr-24 py-2.5 border rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500 transition ${
                    isScannerFullscreen
                      ? 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 focus:bg-white'
                  }`}
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <button
                  type="submit"
                  className="absolute right-1.5 top-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
                >
                  Proses
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Right: Session Info & Real-Time Scan Name History (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          {activeCategory && (() => {
            const tol = Math.max(0, activeCategory.lateToleranceMinutes || 0);
            const [sH, sM] = (activeCategory.startTime || '07:00').split(':').map(Number);
            const totalMin = (sH || 0) * 60 + (sM || 0) + tol;
            const cutoffStr = `${String(Math.floor(totalMin / 60) % 24).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
            return (
              <div className="bg-gradient-to-br from-emerald-800 to-teal-950 text-white p-5 rounded-2xl shadow-md border border-emerald-700/50">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Sesi Wajib Terpilih
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-600/60 border border-emerald-500 tabular-nums">
                    {tol > 0 ? `Toleransi ${tol} Menit` : 'Tanpa Toleransi'}
                  </span>
                </div>

                <h3 className="text-lg font-black mt-1 text-white">{activeCategory.name}</h3>
                <p className="text-xs text-emerald-200/90 mt-1 line-clamp-2">
                  {activeCategory.description || 'Pencatatan kehadiran tertib dan berkah.'}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                  <div className="p-2.5 bg-white/10 rounded-xl border border-white/10">
                    <span className="text-[10px] uppercase text-emerald-300 font-medium">Jam Mulai</span>
                    <p className="text-base font-black font-mono tabular-nums text-white mt-0.5">
                      {activeCategory.startTime} WIB
                    </p>
                  </div>
                  <div className="p-2.5 bg-white/10 rounded-xl border border-white/10">
                    <span className="text-[10px] uppercase text-emerald-300 font-medium">Batas Terlambat</span>
                    <p className="text-base font-black font-mono tabular-nums text-amber-300 mt-0.5">
                      {cutoffStr} WIB
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Live Scan Name History for selected session */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h4 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-600" />
                <span>Riwayat Nama yang Scan ({activeCategory?.name || '-'})</span>
              </h4>
              <span className="text-xs text-emerald-800 font-mono tabular-nums font-bold bg-emerald-50 px-2 py-0.5 rounded-md">
                {mergedTodayScans.length}/{activeStudentCount} Siswa
              </span>
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {mergedTodayScans.slice(0, 60).map((rec, idx) => {
                const isNewest = idx === 0;
                return (
                  <div
                    key={rec.id}
                    className={`flex items-center justify-between p-2.5 rounded-xl border ${
                      isNewest
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-slate-50 border-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                          isNewest ? 'bg-emerald-700 text-white' : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {idx + 1}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 truncate">{rec.studentName}</p>
                          {isNewest && (
                            <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                              · Baru masuk
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 font-mono">
                          Kelas {rec.classId} · NIS {rec.studentNis}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 ml-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold capitalize ${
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
                      <p className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {rec.time} WIB
                      </p>
                    </div>
                  </div>
                );
              })}

              {mergedTodayScans.length === 0 && (
                <div className="text-center py-8 text-slate-400">
                  <Sparkles className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                  <p className="text-xs">Belum ada siswa yang scan pada sesi ini hari ini.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
