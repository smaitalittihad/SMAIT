import React, { useState, useMemo, useRef, useEffect, useCallback, startTransition } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AttendanceRecord,
  AttendanceStatus,
  OrganizationMeeting,
  Student,
  StudentOrganization,
} from '../../types';
import { getLocalDateStr } from '../../utils/dateUtils';
import { sanitizeDocId } from '../../services/crypto';
import { ExportService } from '../../services/exportService';
import { soundFx } from '../../services/audioService';
import {
  Award,
  Users,
  UserPlus,
  CheckCircle,
  Search,
  Trash2,
  Plus,
  QrCode,
  FileSpreadsheet,
  Calendar,
  Clock,
  CheckSquare,
  Square,
  UserMinus,
  Camera,
  CameraOff,
  SwitchCamera,
  Flashlight,
  Volume2,
  VolumeX,
  Image as ImageIcon,
  Loader2,
  MapPin,
  CalendarDays,
  AlertTriangle,
} from 'lucide-react';

interface CameraDeviceInfo {
  id: string;
  label: string;
}

interface OrganizationAttendanceViewProps {
  organizations: StudentOrganization[];
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  currentUserName: string;
  isSuperAdmin: boolean;
  onSaveOrganization: (org: StudentOrganization) => Promise<void> | void;
  onDeleteOrganization: (orgId: string) => Promise<void> | void;
  onAddAttendance: (record: Omit<AttendanceRecord, 'id'>) => void;
  onBatchAddAttendance: (records: Omit<AttendanceRecord, 'id'>[]) => Promise<void> | void;
  onDeleteAttendanceRecord?: (recordId: string) => void;
}

export function OrganizationAttendanceView({
  organizations,
  students,
  attendanceRecords,
  currentUserName,
  isSuperAdmin,
  onSaveOrganization,
  onDeleteOrganization,
  onAddAttendance,
  onBatchAddAttendance,
  onDeleteAttendanceRecord,
}: OrganizationAttendanceViewProps) {
  const localToday = getLocalDateStr();
  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    organizations[0]?.id || 'org-osis'
  );
  const [activeSubTab, setActiveSubTab] = useState<'absensi' | 'rapat' | 'anggota'>('absensi');
  const [selectedDate, setSelectedDate] = useState<string>(localToday);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('');
  const [scanInput, setScanInput] = useState<string>('');
  const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Live QR Camera Scanner states
  const [isScannerOpen, setIsScannerOpen] = useState<boolean>(false);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isStartingCamera, setIsStartingCamera] = useState<boolean>(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [availableCameras, setAvailableCameras] = useState<CameraDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);

  // Add Organization modal/inline form
  const [isNewOrgOpen, setIsNewOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgDesc, setNewOrgDesc] = useState('');

  // Meeting Schedule creation form
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(localToday);
  const [meetingStartTime, setMeetingStartTime] = useState('15:30');
  const [meetingEndTime, setMeetingEndTime] = useState('17:00');
  const [meetingLocation, setMeetingLocation] = useState('Ruang OSIS');
  const [meetingNotes, setMeetingNotes] = useState('');

  // Member picker state
  const [pickerClassFilter, setPickerClassFilter] = useState<string>('all');
  const [pickerSearch, setPickerSearch] = useState<string>('');
  const [pendingSelectIds, setPendingSelectIds] = useState<Set<string>>(new Set());

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const orgImageInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDecodedRef = useRef<{ code: string; scope: string; at: number }>({
    code: '',
    scope: '',
    at: 0,
  });
  const optimisticScanSetRef = useRef<Map<string, number>>(new Map());

  const activeOrg = useMemo(() => {
    return (
      organizations.find((o) => o.id === selectedOrgId) ||
      organizations[0] || {
        id: 'org-osis',
        name: 'OSIS',
        description: 'Organisasi Siswa Intra Sekolah SMA IT AL ITTIHAD',
        memberStudentIds: [],
        meetings: [],
        createdAt: localToday,
      }
    );
  }, [organizations, selectedOrgId, localToday]);

  const orgMeetings = useMemo(
    () =>
      [...(activeOrg.meetings || [])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime)
      ),
    [activeOrg.meetings]
  );

  const activeMeeting = useMemo(
    () => orgMeetings.find((m) => m.id === selectedMeetingId) || null,
    [orgMeetings, selectedMeetingId]
  );

  // Clear invalid meeting selection when switching organizations
  useEffect(() => {
    if (selectedMeetingId && !orgMeetings.some((m) => m.id === selectedMeetingId)) {
      setSelectedMeetingId('');
    }
  }, [orgMeetings, selectedMeetingId]);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  const classes = useMemo(
    () => Array.from(new Set(activeStudents.map((s) => s.classId))).sort(),
    [activeStudents]
  );

  const memberIdSet = useMemo(
    () => new Set(activeOrg.memberStudentIds || []),
    [activeOrg.memberStudentIds]
  );

  const memberStudents = useMemo(
    () =>
      activeStudents
        .filter((s) => memberIdSet.has(s.id))
        .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name)),
    [activeStudents, memberIdSet]
  );

  const studentByCodeMap = useMemo(() => {
    const map = new Map<string, Student>();
    activeStudents.forEach((s) => {
      if (s.qrCodeData) map.set(s.qrCodeData.trim().toLowerCase(), s);
      if (s.nis) map.set(s.nis.trim().toLowerCase(), s);
      if (s.nisn) map.set(s.nisn.trim().toLowerCase(), s);
    });
    return map;
  }, [activeStudents]);

  const nonMemberFilteredStudents = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (memberIdSet.has(s.id)) return false;
      if (pickerClassFilter !== 'all' && s.classId !== pickerClassFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.classId.toLowerCase().includes(q)
      );
    });
  }, [activeStudents, memberIdSet, pickerClassFilter, pickerSearch]);

  const effectiveDate = activeMeeting ? activeMeeting.date : selectedDate;

  const orgRecordsOnDate = useMemo(() => {
    return attendanceRecords.filter((r) => {
      if (r.categoryId !== activeOrg.id || r.date !== effectiveDate) return false;
      if (activeMeeting) {
        return r.meetingId === activeMeeting.id;
      }
      return !r.meetingId;
    });
  }, [attendanceRecords, activeOrg.id, effectiveDate, activeMeeting]);

  const recordByStudentId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    orgRecordsOnDate.forEach((r) => {
      if (!map.has(r.studentId)) map.set(r.studentId, r);
    });
    return map;
  }, [orgRecordsOnDate]);

  const stats = useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    memberStudents.forEach((s) => {
      const rec = recordByStudentId.get(s.id);
      if (!rec) return;
      if (rec.status === 'hadir') hadir++;
      else if (rec.status === 'terlambat') terlambat++;
      else if (rec.status === 'izin') izin++;
      else if (rec.status === 'sakit') sakit++;
      else if (rec.status === 'alpa') alpa++;
    });
    const recorded = hadir + terlambat + izin + sakit + alpa;
    return {
      totalMembers: memberStudents.length,
      hadir,
      terlambat,
      izin,
      sakit,
      alpa,
      belum: Math.max(0, memberStudents.length - recorded),
    };
  }, [memberStudents, recordByStudentId]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setScanNotice({ type, text });
    noticeTimerRef.current = setTimeout(() => setScanNotice(null), 4000);
  }, []);

  const recordOrgQrScan = useCallback(
    (decodedText: string, skipCooldown = false) => {
      const trimmed = decodedText.trim();
      const q = trimmed.toLowerCase();
      if (!q) return;

      const scope = `${activeOrg.id}|${activeMeeting?.id || 'umum'}|${effectiveDate}`;
      const nowMs = Date.now();

      if (
        !skipCooldown &&
        lastDecodedRef.current.code === q &&
        lastDecodedRef.current.scope === scope &&
        nowMs - lastDecodedRef.current.at < 2500
      ) {
        return;
      }
      lastDecodedRef.current = { code: q, scope, at: nowMs };

      let student = studentByCodeMap.get(q);
      if (!student) {
        student = activeStudents.find(
          (s) =>
            (s.nis && q.includes(s.nis.toLowerCase())) ||
            (s.nisn && q.includes(s.nisn.toLowerCase())) ||
            s.name.toLowerCase() === q
        );
      }

      if (!student) {
        if (soundEnabled) soundFx.playError();
        showToast('err', `Siswa dengan kode QR/NIS "${trimmed}" tidak ditemukan.`);
        return;
      }

      if (!memberIdSet.has(student.id)) {
        if (soundEnabled) soundFx.playWarning();
        showToast(
          'err',
          `${student.name} (${student.classId}) belum terdaftar sebagai anggota ${activeOrg.name}.`
        );
        return;
      }

      const optKey = `${student.id}|${scope}`;
      const optAt = optimisticScanSetRef.current.get(optKey);
      if (optAt && nowMs - optAt > 4000) {
        optimisticScanSetRef.current.delete(optKey);
      }
      const existing = recordByStudentId.get(student.id);
      if (existing || (optAt && nowMs - optAt <= 4000)) {
        if (soundEnabled) soundFx.playWarning();
        showToast(
          'ok',
          `${student.name} sudah tercatat hadir di ${activeOrg.name}${
            activeMeeting ? ` (${activeMeeting.title})` : ''
          }.`
        );
        setScanInput('');
        return;
      }

      const now = new Date();
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      let status: AttendanceStatus = 'hadir';
      let notes = activeMeeting
        ? `Scan QR Rapat: ${activeMeeting.title}`
        : `Scan QR ${activeOrg.name}`;

      if (activeMeeting && activeMeeting.startTime && effectiveDate === localToday) {
        const [sH, sM] = activeMeeting.startTime.split(':').map(Number);
        const meetingStartMin = (sH || 0) * 60 + (sM || 0);
        const nowMin = now.getHours() * 60 + now.getMinutes();
        if (nowMin > meetingStartMin) {
          status = 'terlambat';
          notes = `Scan QR Rapat "${activeMeeting.title}" (Terlambat ${nowMin - meetingStartMin} menit dari ${activeMeeting.startTime})`;
          if (soundEnabled) soundFx.playWarning();
        } else if (soundEnabled) {
          soundFx.playSuccess();
        }
      } else if (soundEnabled) {
        soundFx.playSuccess();
      }

      optimisticScanSetRef.current.set(optKey, nowMs);

      const payload: Omit<AttendanceRecord, 'id'> = {
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        categoryId: activeOrg.id,
        categoryName: activeMeeting
          ? `Organisasi: ${activeOrg.name} — ${activeMeeting.title}`
          : `Organisasi: ${activeOrg.name}`,
        meetingId: activeMeeting?.id,
        meetingTitle: activeMeeting?.title,
        date: effectiveDate,
        time: timeStr,
        status,
        notes,
        method: 'qr_scan',
        verifiedBy: currentUserName,
        notifiedParent: false,
      };

      startTransition(() => {
        onAddAttendance(payload);
      });
      showToast(
        'ok',
        `${student.name} (${student.classId}) tercatat ${status.toUpperCase()} pada ${
          activeMeeting ? activeMeeting.title : activeOrg.name
        }.`
      );
      setScanInput('');
    },
    [
      activeMeeting,
      activeOrg.id,
      activeOrg.name,
      activeStudents,
      currentUserName,
      effectiveDate,
      localToday,
      memberIdSet,
      onAddAttendance,
      recordByStudentId,
      showToast,
      soundEnabled,
      studentByCodeMap,
    ]
  );

  const processOrgScanRef = useRef(recordOrgQrScan);
  useEffect(() => {
    processOrgScanRef.current = recordOrgQrScan;
  }, [recordOrgQrScan]);

  const stopCamera = useCallback(async () => {
    const instance = html5QrCodeRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch (err) {
        console.warn('Error stopping org scanner:', err);
      }
      html5QrCodeRef.current = null;
    }
    const viewportEl = document.getElementById('org-qr-reader-viewport');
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
    } catch {
      // Ignore hardware torch error
    }
  };

  const startCamera = async (
    overrideCameraId?: string,
    overrideFacing?: 'environment' | 'user'
  ) => {
    if (isStartingCamera) return;
    setIsScannerOpen(true);
    setScannerError(null);
    setIsStartingCamera(true);

    try {
      await stopCamera();
      setIsStartingCamera(true);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const scannerElementId = 'org-qr-reader-viewport';
      const viewportEl = document.getElementById(scannerElementId);
      if (!viewportEl) {
        throw new Error('Elemen viewport kamera tidak ditemukan.');
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Browser tidak mendukung akses kamera pada konteks ini.');
      }

      const supportedFormats: Html5QrcodeSupportedFormats[] = [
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

      const html5QrCode = new Html5Qrcode(scannerElementId, {
        formatsToSupport: supportedFormats,
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      html5QrCodeRef.current = html5QrCode;

      const scanConfig = {
        fps: 10,
        disableFlip: false,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const width = Math.max(190, Math.min(320, Math.floor((viewfinderWidth || 300) * 0.84)));
          const height = Math.max(140, Math.min(230, Math.floor((viewfinderHeight || 260) * 0.72)));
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
              processOrgScanRef.current(decodedText);
            },
            () => {}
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

      const videoEl = viewportEl.querySelector('video');
      if (videoEl) {
        videoEl.setAttribute('autoplay', 'true');
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.setAttribute('muted', 'true');
        videoEl.autoplay = true;
        videoEl.playsInline = true;
        videoEl.muted = true;
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
        }
      }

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
            if (activeDeviceId) setSelectedCameraId(activeDeviceId);
          }
        }
      } catch {
        // ignore device enumeration failure
      }

      setIsScanning(true);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setScannerError(
        errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('notallowed')
          ? 'Izin kamera ditolak. Izinkan akses kamera di browser atau gunakan upload foto QR / input NIS.'
          : `Kamera tidak dapat dibuka (${errMsg}). Gunakan scan foto QR atau input NIS.`
      );
      setIsScanning(false);
    } finally {
      setIsStartingCamera(false);
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannerError(null);
    try {
      const tempScanner = new Html5Qrcode('org-qr-file-temp', {
        formatsToSupport: [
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
        ],
        verbose: false,
      });
      const result = await tempScanner.scanFile(file, false);
      tempScanner.clear();
      processOrgScanRef.current(result, true);
    } catch {
      setScannerError('QR Code / Barcode tidak terbaca pada foto tersebut. Pastikan gambar tajam.');
    } finally {
      if (orgImageInputRef.current) orgImageInputRef.current.value = '';
    }
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (html5QrCodeRef.current) {
        try {
          if (html5QrCodeRef.current.isScanning) {
            html5QrCodeRef.current.stop().catch(() => {});
          }
          html5QrCodeRef.current.clear();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    if (activeSubTab !== 'absensi' && isScanning) {
      stopCamera();
    }
  }, [activeSubTab, isScanning, stopCamera]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    const newOrg: StudentOrganization = {
      id: sanitizeDocId(`${newOrgName.trim()}-${Date.now()}`, 'org'),
      name: newOrgName.trim(),
      description: newOrgDesc.trim() || undefined,
      memberStudentIds: [],
      meetings: [],
      createdAt: localToday,
    };
    await onSaveOrganization(newOrg);
    setSelectedOrgId(newOrg.id);
    setNewOrgName('');
    setNewOrgDesc('');
    setIsNewOrgOpen(false);
    showToast('ok', `Organisasi "${newOrg.name}" berhasil dibuat.`);
  };

  const handleAddMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTitle.trim() || !meetingDate) return;
    const newMeeting: OrganizationMeeting = {
      id: sanitizeDocId(`mtg-${meetingDate}-${Date.now()}`, 'mtg'),
      title: meetingTitle.trim(),
      date: meetingDate,
      startTime: meetingStartTime || '15:30',
      endTime: meetingEndTime || '17:00',
      location: meetingLocation.trim() || undefined,
      notes: meetingNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    await onSaveOrganization({
      ...activeOrg,
      meetings: [newMeeting, ...(activeOrg.meetings || [])],
    });
    setSelectedMeetingId(newMeeting.id);
    setSelectedDate(newMeeting.date);
    setMeetingTitle('');
    setMeetingNotes('');
    showToast('ok', `Jadwal rapat "${newMeeting.title}" ditambahkan untuk ${activeOrg.name}.`);
  };

  const handleDeleteMeeting = async (mtg: OrganizationMeeting) => {
    if (!window.confirm(`Hapus jadwal pertemuan "${mtg.title}" (${mtg.date})?`)) return;
    const nextMeetings = (activeOrg.meetings || []).filter((m) => m.id !== mtg.id);
    await onSaveOrganization({
      ...activeOrg,
      meetings: nextMeetings,
    });
    if (selectedMeetingId === mtg.id) {
      setSelectedMeetingId('');
    }
    showToast('ok', `Jadwal "${mtg.title}" dihapus.`);
  };

  const handleAddSelectedMembers = async () => {
    if (pendingSelectIds.size === 0) return;
    const merged = Array.from(new Set([...(activeOrg.memberStudentIds || []), ...pendingSelectIds]));
    await onSaveOrganization({
      ...activeOrg,
      memberStudentIds: merged,
    });
    const addedCount = pendingSelectIds.size;
    setPendingSelectIds(new Set());
    showToast('ok', `${addedCount} siswa berhasil ditambahkan ke ${activeOrg.name}.`);
  };

  const handleAddSingleMember = async (studentId: string) => {
    const merged = Array.from(new Set([...(activeOrg.memberStudentIds || []), studentId]));
    await onSaveOrganization({
      ...activeOrg,
      memberStudentIds: merged,
    });
  };

  const handleRemoveMember = async (studentId: string) => {
    const nextIds = (activeOrg.memberStudentIds || []).filter((id) => id !== studentId);
    await onSaveOrganization({
      ...activeOrg,
      memberStudentIds: nextIds,
    });
  };

  const handleMarkStatus = (student: Student, status: AttendanceStatus) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    onAddAttendance({
      studentId: student.id,
      studentNis: student.nis,
      studentName: student.name,
      classId: student.classId,
      categoryId: activeOrg.id,
      categoryName: activeMeeting
        ? `Organisasi: ${activeOrg.name} — ${activeMeeting.title}`
        : `Organisasi: ${activeOrg.name}`,
      meetingId: activeMeeting?.id,
      meetingTitle: activeMeeting?.title,
      date: effectiveDate,
      time: timeStr,
      status,
      notes: activeMeeting ? `Rapat ${activeMeeting.title}` : `Absensi ${activeOrg.name}`,
      method: 'manual',
      verifiedBy: currentUserName,
      notifiedParent: false,
    });
  };

  const handleQuickOrgScan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    recordOrgQrScan(scanInput, true);
  };

  const handleMarkAllRemainingHadir = async () => {
    const remaining = memberStudents.filter((s) => !recordByStudentId.has(s.id));
    if (remaining.length === 0) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    await onBatchAddAttendance(
      remaining.map((s) => ({
        studentId: s.id,
        studentNis: s.nis,
        studentName: s.name,
        classId: s.classId,
        categoryId: activeOrg.id,
        categoryName: activeMeeting
          ? `Organisasi: ${activeOrg.name} — ${activeMeeting.title}`
          : `Organisasi: ${activeOrg.name}`,
        meetingId: activeMeeting?.id,
        meetingTitle: activeMeeting?.title,
        date: effectiveDate,
        time: timeStr,
        status: 'hadir',
        notes: activeMeeting
          ? `Presensi massal Rapat: ${activeMeeting.title}`
          : `Presensi massal ${activeOrg.name}`,
        method: 'manual',
        verifiedBy: currentUserName,
        notifiedParent: false,
      }))
    );
    showToast('ok', `${remaining.length} anggota ${activeOrg.name} ditandai Hadir.`);
  };

  return (
    <div className="space-y-5">
      <div id="org-qr-file-temp" className="hidden" />

      {/* Header Bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Presensi Terpisah Khusus Organisasi · Scan QR &amp; Rapat
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" />
            <span>Absensi Organisasi: {activeOrg.name}</span>
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Catatan presensi &amp; scan QR {activeOrg.name} hanya tersimpan di kehadiran organisasi dan tidak mencampuri rekap presensi kelas reguler.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeOrg.id}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} ({org.memberStudentIds.length} Anggota)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setIsNewOrgOpen(!isNewOrgOpen)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Organisasi</span>
          </button>

          {isSuperAdmin && organizations.length > 1 && activeOrg.id !== 'org-osis' && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Hapus organisasi "${activeOrg.name}"?`)) {
                  onDeleteOrganization(activeOrg.id);
                  setSelectedOrgId('org-osis');
                }
              }}
              className="p-2 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl transition cursor-pointer"
              title="Hapus Organisasi"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* New Organization Form */}
      {isNewOrgOpen && (
        <form
          onSubmit={handleCreateOrg}
          className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200 flex flex-col sm:flex-row items-end gap-3"
        >
          <div className="flex-1 w-full">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Nama Organisasi *
            </label>
            <input
              type="text"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="Contoh: MPK, Rohis, Pramuka Inti, Paskibra..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>
          <div className="flex-1 w-full">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Keterangan Singkat
            </label>
            <input
              type="text"
              value={newOrgDesc}
              onChange={(e) => setNewOrgDesc(e.target.value)}
              placeholder="Deskripsi atau jadwal rapat rutin..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setIsNewOrgOpen(false)}
              className="px-3 py-2 bg-white border border-slate-200 text-slate-600 text-xs font-medium rounded-xl cursor-pointer"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Feedback Banner */}
      {scanNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            scanNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {scanNotice.type === 'ok' ? (
            <CheckCircle className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{scanNotice.text}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap bg-white p-1 rounded-xl border border-slate-200 shadow-xs gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('absensi')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === 'absensi'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Absensi &amp; Scan QR {activeOrg.name}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('rapat')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === 'rapat'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Jadwal Rapat &amp; Pertemuan ({orgMeetings.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('anggota')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === 'anggota'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Kelola Anggota ({memberStudents.length})</span>
          </button>
        </div>

        {/* Summary Counters */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700">
            Anggota: {stats.totalMembers}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-700">
            Hadir: {stats.hadir + stats.terlambat}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 font-bold text-amber-700">
            Belum: {stats.belum}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 font-bold text-purple-700">
            I/S/A: {stats.izin + stats.sakit + stats.alpa}
          </span>
        </div>
      </div>

      {/* TAB 1: ABSENSI + LIVE QR SCANNER */}
      {activeSubTab === 'absensi' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-emerald-700" />
                  <span className="text-xs font-bold text-slate-700">Agenda / Rapat:</span>
                  <select
                    value={selectedMeetingId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedMeetingId(nextId);
                      const found = orgMeetings.find((m) => m.id === nextId);
                      if (found) setSelectedDate(found.date);
                    }}
                    className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950"
                  >
                    <option value="">Kegiatan Harian Umum ({activeOrg.name})</option>
                    {orgMeetings.map((mtg) => (
                      <option key={mtg.id} value={mtg.id}>
                        {mtg.title} ({mtg.date} · {mtg.startTime})
                      </option>
                    ))}
                  </select>
                </div>

                {!activeMeeting && (
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-slate-500" />
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value || localToday)}
                      className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                    />
                  </div>
                )}

                {activeMeeting && (
                  <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
                    {activeMeeting.date} · {activeMeeting.startTime}-{activeMeeting.endTime} WIB
                    {activeMeeting.location ? ` · ${activeMeeting.location}` : ''}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isScannerOpen) {
                      stopCamera();
                      setIsScannerOpen(false);
                    } else {
                      setIsScannerOpen(true);
                      startCamera();
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    isScannerOpen
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs'
                  }`}
                >
                  {isScannerOpen ? (
                    <>
                      <CameraOff className="w-3.5 h-3.5" />
                      <span>Tutup Kamera QR</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      <span>Buka Kamera QR {activeOrg.name}</span>
                    </>
                  )}
                </button>

                {memberStudents.length > 0 && stats.belum > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRemainingHadir}
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Tandai Semua Hadir ({stats.belum})
                  </button>
                )}

                <button
                  type="button"
                  disabled={orgRecordsOnDate.length === 0}
                  onClick={() =>
                    ExportService.exportAttendanceToExcel(
                      orgRecordsOnDate,
                      `Absensi_${activeOrg.name.replace(/\s+/g, '_')}${
                        activeMeeting ? `_${activeMeeting.title.replace(/\s+/g, '_')}` : ''
                      }`
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Ekspor Excel</span>
                </button>
              </div>
            </div>

            {/* Live Camera QR Scanner Panel */}
            {isScannerOpen && (
              <div className="p-4 rounded-xl border border-emerald-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Pemindai QR {activeOrg.name}
                      {activeMeeting ? ` · Rapat: ${activeMeeting.title}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Hanya anggota terdaftar {activeOrg.name} yang dapat dicatat ke presensi organisasi ini.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nextFacing: 'environment' | 'user' =
                          facingMode === 'environment' ? 'user' : 'environment';
                        setFacingMode(nextFacing);
                        setSelectedCameraId('');
                        if (isScanning) startCamera('', nextFacing);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      <SwitchCamera className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{facingMode === 'environment' ? 'Belakang' : 'Depan'}</span>
                    </button>

                    {isScanning && torchSupported && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                          torchOn
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        <Flashlight className="w-3.5 h-3.5" />
                        <span>{torchOn ? 'Flash ON' : 'Flash'}</span>
                      </button>
                    )}

                    {availableCameras.length > 1 && (
                      <select
                        value={selectedCameraId}
                        onChange={(e) => {
                          const next = e.target.value;
                          setSelectedCameraId(next);
                          if (isScanning) startCamera(next);
                        }}
                        className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 max-w-[140px]"
                      >
                        {availableCameras.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={() => orgImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Scan Foto</span>
                    </button>
                    <input
                      ref={orgImageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleScanImageFile}
                      className="hidden"
                    />

                    <button
                      type="button"
                      onClick={() => setSoundEnabled((prev) => !prev)}
                      className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-600 cursor-pointer"
                      title="Suara scanner"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="relative rounded-xl overflow-hidden bg-slate-900 min-h-[240px] max-w-md mx-auto flex items-center justify-center border border-slate-300">
                  <div id="org-qr-reader-viewport" className="w-full min-h-[240px]" />
                  {isStartingCamera && (
                    <div className="absolute inset-0 z-10 bg-slate-900/90 flex flex-col items-center justify-center text-white gap-2">
                      <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                      <span className="text-xs">Membuka kamera QR organisasi...</span>
                    </div>
                  )}
                  {!isScanning && !isStartingCamera && (
                    <div className="absolute inset-0 z-10 bg-slate-900/90 flex flex-col items-center justify-center p-4 text-center gap-2">
                      <Camera className="w-7 h-7 text-emerald-400" />
                      <button
                        type="button"
                        onClick={() => startCamera()}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg cursor-pointer"
                      >
                        Aktifkan Kamera QR
                      </button>
                    </div>
                  )}
                </div>

                {scannerError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {scannerError}
                  </p>
                )}
              </div>
            )}

            {/* Quick Barcode / NIS Input */}
            <form onSubmit={handleQuickOrgScan} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <QrCode className="w-4 h-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder={`Scan kartu QR (barcode gun) atau ketik NIS / Nama anggota ${activeOrg.name}...`}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Catat Hadir
              </button>
            </form>
          </div>

          {/* Member Attendance Table */}
          {memberStudents.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center space-y-3">
              <Users className="w-10 h-10 mx-auto text-slate-300" />
              <h3 className="text-sm font-bold text-slate-800">
                Belum Ada Siswa Terdaftar di {activeOrg.name}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Tambahkan siswa pilihan dari kelas mana saja untuk dimasukkan ke dalam organisasi {activeOrg.name}.
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab('anggota')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Pilih Siswa dari Kelas Sekarang</span>
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="py-2.5 px-4">No</th>
                      <th className="py-2.5 px-3">Siswa &amp; NIS</th>
                      <th className="py-2.5 px-3">Asal Kelas</th>
                      <th className="py-2.5 px-3">
                        {activeMeeting ? `Status (${activeMeeting.title})` : 'Status Hari Ini'}
                      </th>
                      <th className="py-2.5 px-4 text-right">Ubah / Catat Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {memberStudents.map((student, idx) => {
                      const rec = recordByStudentId.get(student.id);
                      return (
                        <tr key={student.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-slate-900">{student.name}</p>
                            <p className="text-[10px] font-mono text-slate-400">NIS: {student.nis}</p>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px]">
                              {student.classId}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {rec ? (
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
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
                                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                  {rec.time}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">Belum absen</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              {(['hadir', 'terlambat', 'izin', 'sakit', 'alpa'] as AttendanceStatus[]).map(
                                (st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => handleMarkStatus(student, st)}
                                    className={`px-2 py-1 rounded text-[11px] font-bold capitalize transition cursor-pointer ${
                                      rec?.status === st
                                        ? 'bg-emerald-700 text-white shadow-xs'
                                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                )
                              )}
                              {rec && onDeleteAttendanceRecord && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteAttendanceRecord(rec.id)}
                                  title="Reset status"
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: JADWAL RAPAT & PERTEMUAN ORGANISASI */}
      {activeSubTab === 'rapat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddMeeting}
            className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3"
          >
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Tambah Jadwal Rapat / Pertemuan {activeOrg.name}
              </h3>
              <p className="text-xs text-slate-500">
                Jadwal rapat dapat dipilih langsung saat scan QR presensi organisasi.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Judul Rapat / Pertemuan *
              </label>
              <input
                type="text"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="Contoh: Rapat Kerja Bulanan OSIS"
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal *</label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Mulai</label>
                <input
                  type="time"
                  value={meetingStartTime}
                  onChange={(e) => setMeetingStartTime(e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Selesai</label>
                <input
                  type="time"
                  value={meetingEndTime}
                  onChange={(e) => setMeetingEndTime(e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Lokasi / Tempat</label>
              <input
                type="text"
                value={meetingLocation}
                onChange={(e) => setMeetingLocation(e.target.value)}
                placeholder="Ruang OSIS / Aula / Masjid"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Agenda / Catatan</label>
              <textarea
                rows={2}
                value={meetingNotes}
                onChange={(e) => setMeetingNotes(e.target.value)}
                placeholder="Pembahasan program kerja, evaluasi..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Jadwal Pertemuan</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Jadwal Pertemuan ({orgMeetings.length})
              </h3>
            </div>

            {orgMeetings.length === 0 ? (
              <div className="p-8 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-400">
                Belum ada jadwal rapat terdaftar untuk {activeOrg.name}.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {orgMeetings.map((mtg) => {
                  const attendeeCount = attendanceRecords.filter(
                    (r) =>
                      r.categoryId === activeOrg.id &&
                      r.date === mtg.date &&
                      r.meetingId === mtg.id
                  ).length;
                  const isActive = selectedMeetingId === mtg.id;

                  return (
                    <div
                      key={mtg.id}
                      className={`p-3.5 rounded-xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isActive ? 'bg-emerald-50/80 border-emerald-300' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-slate-900 text-sm">{mtg.title}</h4>
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-bold text-slate-700">
                            {mtg.date}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            {attendeeCount}/{memberStudents.length} Hadir
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="w-3 h-3 text-emerald-600" />
                            {mtg.startTime} - {mtg.endTime} WIB
                          </span>
                          {mtg.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {mtg.location}
                            </span>
                          )}
                        </div>
                        {mtg.notes && <p className="text-[11px] text-slate-500">{mtg.notes}</p>}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMeetingId(mtg.id);
                            setSelectedDate(mtg.date);
                            setActiveSubTab('absensi');
                          }}
                          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Mulai Absen QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMeeting(mtg)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer"
                          title="Hapus jadwal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PILIH & KELOLA ANGGOTA ORGANISASI */}
      {activeSubTab === 'anggota' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Picker from Any Class */}
          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Tambahkan Siswa Pilihan dari Kelas
                </h3>
                <p className="text-xs text-slate-500">
                  Filter kelas lalu ceklis atau klik Tambah untuk memasukkan ke {activeOrg.name}.
                </p>
              </div>
              {pendingSelectIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleAddSelectedMembers}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambahkan {pendingSelectIds.size} Terpilih</span>
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={pickerClassFilter}
                onChange={(e) => setPickerClassFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="all">Semua Kelas ({activeStudents.length} Siswa)</option>
                {classes.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Cari nama atau NIS siswa..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {nonMemberFilteredStudents.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Tidak ada siswa tersedia untuk filter ini (atau sudah terdaftar semua).
                </div>
              ) : (
                nonMemberFilteredStudents.map((student) => {
                  const checked = pendingSelectIds.has(student.id);
                  return (
                    <div
                      key={student.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const next = new Set(pendingSelectIds);
                          if (next.has(student.id)) next.delete(student.id);
                          else next.add(student.id);
                          setPendingSelectIds(next);
                        }}
                        className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{student.name}</p>
                          <p className="text-[10px] font-mono text-slate-400">
                            NIS: {student.nis} · Kelas {student.classId}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddSingleMember(student.id)}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-700 text-emerald-800 hover:text-white rounded-lg text-[11px] font-bold transition cursor-pointer shrink-0"
                      >
                        + {activeOrg.name}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Current Members List */}
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Anggota Terdaftar {activeOrg.name} ({memberStudents.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Daftar siswa dari berbagai kelas yang tergabung.
                </p>
              </div>
            </div>

            <div className="max-h-[470px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {memberStudents.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Belum ada anggota terpilih di {activeOrg.name}.
                </div>
              ) : (
                memberStudents.map((student, idx) => (
                  <div
                    key={student.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded bg-emerald-100 text-emerald-800 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">{student.name}</p>
                        <p className="text-[10px] font-mono text-slate-500">
                          Kelas {student.classId} · NIS: {student.nis}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveMember(student.id)}
                      title="Keluarkan dari organisasi"
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer shrink-0"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
