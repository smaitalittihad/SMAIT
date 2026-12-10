import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  History,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  getWorkspaceAuthState,
  initWorkspaceAuth,
  signInGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../../services/googleWorkspaceAuth';
import {
  appendBackupToGoogleSheet,
  auditPayloadFootprint,
  buildBackupPayload,
  createArchiveSpreadsheet,
  DatabaseBackupPayload,
  exportReportsToGoogleSheet,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  GoogleSheetsSyncConfig,
  listBackupsFromGoogleSheet,
  parseBackupEntryPayload,
  PRIMARY_GOOGLE_SHEET_ID,
  PRIMARY_GOOGLE_SHEET_URL,
  ReportExportSelection,
  saveGoogleSheetsConfig,
  SheetBackupEntry,
} from '../../services/googleSheetsService';
import {
  DB_SHEET_SPECS,
  inspectSheetsDatabase,
  pullAllTextTablesFromGoogleSheets,
  pushAllTextTablesToGoogleSheets,
  type SheetsDbInspectionResult,
} from '../../services/googleSheetsDatabase';
import {
  FIRESTORE_DAILY_LIMITS,
  getFirestoreQuotaStats,
  getPacificResetCountdown,
  resetLocalFirestoreQuotaStats,
  subscribeFirestoreQuotaStats,
  type FirestoreDailyQuotaStats,
} from '../../services/firestoreQuotaTracker';
import { FIRESTORE_UPGRADE_URL } from '../../lib/firebase';

interface GoogleSheetsBackupPanelProps {
  schoolName: string;
  currentUserName: string;
  isSuperAdmin: boolean;
  backupData: DatabaseBackupPayload['data'];
  remedialDefaultKkm: number;
  gsheetsConfig: GoogleSheetsSyncConfig;
  onUpdateConfig: (next: GoogleSheetsSyncConfig) => void;
  onRestoreBackup: (payload: DatabaseBackupPayload) => Promise<void>;
  onPruneWebcamSnapshots: () => Promise<number>;
}

interface PendingConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'emerald' | 'amber' | 'rose';
  onConfirm: () => Promise<void>;
}

export function GoogleSheetsBackupPanel({
  schoolName,
  currentUserName,
  isSuperAdmin,
  backupData,
  remedialDefaultKkm,
  gsheetsConfig,
  onUpdateConfig,
  onRestoreBackup,
  onPruneWebcamSnapshots,
}: GoogleSheetsBackupPanelProps) {
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getWorkspaceAccessToken());
  const [authEmail, setAuthEmail] = useState<string | null>(
    () => getWorkspaceAuthState().email
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [sheetInput, setSheetInput] = useState(gsheetsConfig.spreadsheetId || '');
  const [newSheetTitle, setNewSheetTitle] = useState(
    `Arsip & Backup ${schoolName || 'Sekolah'}`
  );
  const [backups, setBackups] = useState<SheetBackupEntry[]>([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [dbInspection, setDbInspection] = useState<SheetsDbInspectionResult | null>(null);
  const [isInspectingDb, setIsInspectingDb] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [reportSelection, setReportSelection] = useState<ReportExportSelection>({
    presensi: true,
    ujian: true,
    remedial: true,
    siswa: true,
    guru: true,
  });

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [quotaStats, setQuotaStats] = useState<FirestoreDailyQuotaStats>(() =>
    getFirestoreQuotaStats()
  );

  useEffect(() => {
    const unsubQuota = subscribeFirestoreQuotaStats((nextStats) => {
      setQuotaStats(nextStats);
    });
    return unsubQuota;
  }, []);

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (user) => {
        setAuthEmail(user.email);
        setNeedsAuth(false);
      },
      () => {
        setNeedsAuth(!getWorkspaceAccessToken());
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    setSheetInput(gsheetsConfig.spreadsheetId || '');
  }, [gsheetsConfig.spreadsheetId]);

  const footprint = useMemo(() => auditPayloadFootprint(backupData), [backupData]);
  const quotaBreakdown = useMemo(() => {
    const resetInfo = getPacificResetCountdown();
    const isExhausted = quotaStats.quotaExceededOnServer;

    const buildMetric = (
      key: string,
      label: string,
      used: number,
      limit: number,
      unitSuffix: string,
      subDetail: string,
      colorClass: string,
      barClass: string
    ) => {
      const clampedUsed = isExhausted ? Math.max(used, limit) : used;
      const remaining = isExhausted ? 0 : Math.max(0, limit - used);
      const pct = Math.min(100, Math.round((clampedUsed / limit) * 1000) / 10);
      return {
        key,
        label,
        used: clampedUsed,
        remaining,
        limit,
        pct,
        unitSuffix,
        subDetail,
        colorClass,
        barClass,
      };
    };

    const storageRemainingKb = Math.max(
      0,
      Math.round((FIRESTORE_DAILY_LIMITS.STORAGE_KB - footprint.totalKb) * 10) / 10
    );
    const storagePct =
      Math.min(
        100,
        Math.round((footprint.totalKb / FIRESTORE_DAILY_LIMITS.STORAGE_KB) * 10000) / 100
      );

    return {
      resetInfo,
      isExhausted,
      metrics: [
        buildMetric(
          'read',
          'Kuota Baca (Read)',
          quotaStats.readUnits,
          FIRESTORE_DAILY_LIMITS.READ_UNITS,
          'unit',
          `${quotaStats.readOps.toLocaleString('id-ID')} dok dibaca • ${(
            quotaStats.bytesRead / 1024
          ).toFixed(1)} KB`,
          'text-blue-700',
          'bg-blue-600'
        ),
        buildMetric(
          'write',
          'Kuota Tulis (Write/Hapus)',
          quotaStats.writeUnits,
          FIRESTORE_DAILY_LIMITS.WRITE_UNITS,
          'unit',
          `${quotaStats.writeOps.toLocaleString('id-ID')} operasi • ${(
            quotaStats.bytesWritten / 1024
          ).toFixed(1)} KB`,
          'text-emerald-700',
          'bg-emerald-600'
        ),
        buildMetric(
          'realtime',
          'Pembaruan Real-Time',
          quotaStats.realtimeUnits,
          FIRESTORE_DAILY_LIMITS.REALTIME_UNITS,
          'unit',
          `${quotaStats.realtimeEvents.toLocaleString('id-ID')} push sinkronisasi langsung`,
          'text-purple-700',
          'bg-purple-600'
        ),
      ],
      storage: {
        usedKb: footprint.totalKb,
        remainingKb: storageRemainingKb,
        limitKb: FIRESTORE_DAILY_LIMITS.STORAGE_KB,
        usedMb: (footprint.totalKb / 1024).toFixed(2),
        remainingMb: (storageRemainingKb / 1024).toFixed(1),
        pct: storagePct,
      },
    };
  }, [quotaStats, footprint.totalKb]);

  const showSuccess = (message: string) => {
    setStatusBanner({ type: 'success', message });
  };

  const showError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('AUTH_EXPIRED:')) {
      setNeedsAuth(true);
    }
    setStatusBanner({ type: 'error', message: msg.replace(/^AUTH_EXPIRED:\s*/, '') });
  };

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setStatusBanner(null);
    try {
      const res = await signInGoogleWorkspace();
      setAuthEmail(res.user.email);
      setNeedsAuth(false);
      showSuccess(`Terhubung dengan Google Sheets (${res.user.email || 'Akun Google'}).`);
      const targetId = gsheetsConfig.spreadsheetId || PRIMARY_GOOGLE_SHEET_ID;
      if (targetId) {
        await Promise.all([
          refreshBackupList(res.accessToken, targetId),
          handleInspectSheetsDb(res.accessToken, targetId),
        ]);
      }
    } catch (err) {
      showError(err);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogleWorkspace();
    setAuthEmail(null);
    setNeedsAuth(true);
    setBackups([]);
    showSuccess('Koneksi Google Sheets diputus.');
  };

  const requireAccessToken = (): string => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsAuth(true);
      throw new Error('Silakan hubungkan akun Google Sheets terlebih dahulu.');
    }
    return token;
  };

  const refreshBackupList = async (tokenOverride?: string, idOverride?: string) => {
    const targetId = extractSpreadsheetId(idOverride ?? gsheetsConfig.spreadsheetId);
    if (!targetId) return;
    setIsLoadingBackups(true);
    try {
      const token = tokenOverride || requireAccessToken();
      const [meta, list] = await Promise.all([
        getSpreadsheetMetadata(token, targetId),
        listBackupsFromGoogleSheet(token, targetId),
      ]);
      const nextCfg: GoogleSheetsSyncConfig = {
        ...gsheetsConfig,
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
      };
      saveGoogleSheetsConfig(nextCfg);
      onUpdateConfig(nextCfg);
      setBackups(list);
    } catch (err) {
      showError(err);
    } finally {
      setIsLoadingBackups(false);
    }
  };

  const handleCreateSpreadsheet = async () => {
    setIsBusy(true);
    setStatusBanner(null);
    try {
      const token = requireAccessToken();
      const meta = await createArchiveSpreadsheet(token, newSheetTitle);
      const nextCfg: GoogleSheetsSyncConfig = {
        ...gsheetsConfig,
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
      };
      saveGoogleSheetsConfig(nextCfg);
      onUpdateConfig(nextCfg);
      setSheetInput(meta.spreadsheetId);
      setBackups([]);
      showSuccess(`Spreadsheet baru "${meta.title}" berhasil dibuat & dihubungkan.`);
    } catch (err) {
      showError(err);
    } finally {
      setIsBusy(false);
    }
  };

  const handleLinkSpreadsheet = async () => {
    const cleanId = extractSpreadsheetId(sheetInput);
    if (!cleanId) {
      showError('Masukkan ID atau URL Google Sheets terlebih dahulu.');
      return;
    }
    setIsBusy(true);
    setStatusBanner(null);
    try {
      const token = requireAccessToken();
      await refreshBackupList(token, cleanId);
      showSuccess('Spreadsheet berhasil dihubungkan.');
      await handleInspectSheetsDb(token, cleanId);
    } catch (err) {
      showError(err);
    } finally {
      setIsBusy(false);
    }
  };

  const handleInspectSheetsDb = async (tokenOverride?: string, idOverride?: string) => {
    const targetId = extractSpreadsheetId(idOverride ?? gsheetsConfig.spreadsheetId);
    if (!targetId) return;
    setIsInspectingDb(true);
    try {
      const token = tokenOverride || requireAccessToken();
      const result = await inspectSheetsDatabase(token, targetId);
      setDbInspection(result);
    } catch (err) {
      showError(err);
    } finally {
      setIsInspectingDb(false);
    }
  };

  const totalTextRecordsCount = useMemo(() => {
    return (
      backupData.students.length +
      backupData.teachers.length +
      backupData.schoolClasses.length +
      backupData.categories.length +
      backupData.attendanceRecords.length +
      backupData.examSubjects.length +
      backupData.examQuestions.length +
      backupData.exams.length +
      backupData.examAttempts.length +
      backupData.remedialRecords.length +
      backupData.semesterRanks.length +
      backupData.announcements.length +
      Object.keys(backupData.studentPersonalAnnouncements || {}).length +
      backupData.organizations.length +
      (backupData.users?.length || 0) +
      Object.keys(backupData.studentAccounts || {}).length +
      Object.keys(backupData.teacherAccounts || {}).length +
      (backupData.uploads?.length || 0) +
      6
    );
  }, [backupData]);

  const requestPushAllTextTables = () => {
    if (!gsheetsConfig.spreadsheetId) {
      showError('Buat atau hubungkan Spreadsheet Google Sheets terlebih dahulu.');
      return;
    }
    setPendingConfirm({
      title: 'Simpan Semua Data Tulisan ke Database Google Sheets?',
      description: `Sebanyak ${DB_SHEET_SPECS.length} tab database terstruktur (DB_Siswa, DB_Guru, DB_Kelas, DB_Presensi, DB_Bank_Soal, DB_Jadwal_Ujian, DB_Nilai_Ujian, DB_Remedial, DB_Peringkat_Semester, DB_Pengumuman, DB_Konfigurasi, dll — total ~${totalTextRecordsCount.toLocaleString('id-ID')} baris teks) akan ditulis ulang ke spreadsheet "${gsheetsConfig.spreadsheetTitle || gsheetsConfig.spreadsheetId}". Foto/gambar base64 tidak ikut ditulis agar sel Google Sheets tetap ringan & rapi.`,
      confirmLabel: 'Tulis Semua ke Google Sheets',
      tone: 'emerald',
      onConfirm: async () => {
        const token = requireAccessToken();
        const res = await pushAllTextTablesToGoogleSheets(
          token,
          gsheetsConfig.spreadsheetId,
          backupData,
          {
            schoolName,
            syncedBy: currentUserName,
          }
        );
        const summary = `${res.totalRows.toLocaleString('id-ID')} baris teks di ${res.syncedTabs} tab`;
        const nextCfg: GoogleSheetsSyncConfig = {
          ...gsheetsConfig,
          lastSheetsDbPushAt: res.syncedAt,
          lastSheetsDbPushSummary: summary,
        };
        saveGoogleSheetsConfig(nextCfg);
        onUpdateConfig(nextCfg);
        await handleInspectSheetsDb(token, gsheetsConfig.spreadsheetId);
        showSuccess(`Semua data tulisan (${summary}) berhasil disimpan ke Google Sheets sebagai database.`);
      },
    });
  };

  const requestPullFromSheetsDb = async () => {
    if (!gsheetsConfig.spreadsheetId) {
      showError('Buat atau hubungkan Spreadsheet Google Sheets terlebih dahulu.');
      return;
    }
    setIsBusy(true);
    setStatusBanner(null);
    try {
      const token = requireAccessToken();
      const preview = await pullAllTextTablesFromGoogleSheets(
        token,
        gsheetsConfig.spreadsheetId,
        backupData,
        {
          schoolName,
          pulledBy: currentUserName,
        }
      );
      setIsBusy(false);
      setPendingConfirm({
        title: 'Muat & Terapkan Data dari Database Google Sheets?',
        description: `Berhasil membaca ${preview.totalRows.toLocaleString('id-ID')} baris data tulisan dari ${preview.pulledTabsCount} tab pada spreadsheet "${preview.spreadsheetTitle}" (${preview.payload.counts.students} siswa, ${preview.payload.counts.teachers} guru, ${preview.payload.counts.attendanceRecords} presensi, ${preview.payload.counts.examQuestions} soal, ${preview.payload.counts.exams} ujian, ${preview.payload.counts.remedialRecords} remedial). Data di aplikasi & pemantauan live akan diperbarui sesuai isi Google Sheets (foto profil tersimpan tetap dipertahankan).`,
        confirmLabel: 'Terapkan Data Google Sheets',
        tone: 'amber',
        onConfirm: async () => {
          await onRestoreBackup(preview.payload);
          const nextCfg: GoogleSheetsSyncConfig = {
            ...gsheetsConfig,
            lastSheetsDbPullAt: new Date().toISOString(),
          };
          saveGoogleSheetsConfig(nextCfg);
          onUpdateConfig(nextCfg);
          showSuccess(
            `Berhasil memuat ${preview.totalRows.toLocaleString('id-ID')} baris data tulisan dari ${preview.pulledTabsCount} tab Google Sheets ke aplikasi.`
          );
        },
      });
    } catch (err) {
      setIsBusy(false);
      showError(err);
    }
  };

  const handleToggleAutoSheetsDbSync = (checked: boolean) => {
    if (!checked) {
      const next = { ...gsheetsConfig, autoSheetsDbSyncEnabled: false };
      saveGoogleSheetsConfig(next);
      onUpdateConfig(next);
      return;
    }
    if (!gsheetsConfig.spreadsheetId) {
      showError('Hubungkan atau buat Spreadsheet terlebih dahulu sebelum mengaktifkan sinkronisasi otomatis.');
      return;
    }
    setPendingConfirm({
      title: 'Aktifkan Sinkronisasi Otomatis ke Database Google Sheets?',
      description: `Selama Super Admin aktif & akun Google terhubung, aplikasi akan memperbarui seluruh ${DB_SHEET_SPECS.length} tab data tulisan pada spreadsheet "${gsheetsConfig.spreadsheetTitle || gsheetsConfig.spreadsheetId}" secara berkala sesuai interval yang dipilih.`,
      confirmLabel: 'Aktifkan Sinkronisasi Otomatis',
      tone: 'emerald',
      onConfirm: async () => {
        const next = { ...gsheetsConfig, autoSheetsDbSyncEnabled: true };
        saveGoogleSheetsConfig(next);
        onUpdateConfig(next);
        showSuccess('Sinkronisasi otomatis ke tabel database Google Sheets diaktifkan.');
      },
    });
  };

  const requestBackupNow = () => {
    if (!gsheetsConfig.spreadsheetId) {
      showError('Buat atau hubungkan Spreadsheet Google Sheets terlebih dahulu.');
      return;
    }
    const modeLabel = gsheetsConfig.excludeHeavyImagesInBackup
      ? 'Ringkas (tanpa foto/gambar base64 besar)'
      : 'Lengkap (termasuk gambar)';
    setPendingConfirm({
      title: 'Simpan Cadangan JSON ke Google Sheets?',
      description: `Aplikasi akan menambahkan 1 baris snapshot cadangan database (${backupData.students.length} siswa, ${backupData.attendanceRecords.length} presensi, ${backupData.exams.length} ujian, ${backupData.remedialRecords.length} remedial) dalam mode ${modeLabel} ke tab "Backup_JSON" pada spreadsheet "${gsheetsConfig.spreadsheetTitle || gsheetsConfig.spreadsheetId}".`,
      confirmLabel: 'Simpan Cadangan Sekarang',
      tone: 'emerald',
      onConfirm: async () => {
        const token = requireAccessToken();
        const payload = buildBackupPayload(backupData, {
          exportedBy: currentUserName,
          schoolName,
          compactNoImages: gsheetsConfig.excludeHeavyImagesInBackup,
        });
        const res = await appendBackupToGoogleSheet(
          token,
          gsheetsConfig.spreadsheetId,
          payload
        );
        const nowIso = new Date().toISOString();
        const summary = `${res.sizeKb} KB (${res.chunksCount} bagian) • ${backupData.students.length} siswa`;
        const nextCfg: GoogleSheetsSyncConfig = {
          ...gsheetsConfig,
          lastBackupAt: nowIso,
          lastBackupSummary: summary,
        };
        saveGoogleSheetsConfig(nextCfg);
        onUpdateConfig(nextCfg);
        await refreshBackupList(token, gsheetsConfig.spreadsheetId);
        showSuccess(`Cadangan JSON berhasil disimpan ke Google Sheets (${summary}).`);
      },
    });
  };

  const requestExportReports = () => {
    if (!gsheetsConfig.spreadsheetId) {
      showError('Buat atau hubungkan Spreadsheet Google Sheets terlebih dahulu.');
      return;
    }
    const selectedLabels = [
      reportSelection.presensi ? 'Rekap_Presensi' : null,
      reportSelection.ujian ? 'Nilai_Ujian' : null,
      reportSelection.remedial ? 'Data_Remedial' : null,
      reportSelection.siswa ? 'Master_Siswa' : null,
      reportSelection.guru ? 'Master_Guru' : null,
    ].filter(Boolean);
    if (selectedLabels.length === 0) {
      showError('Pilih minimal satu jenis laporan untuk diekspor.');
      return;
    }

    setPendingConfirm({
      title: 'Perbarui Arsip Laporan di Google Sheets?',
      description: `Tab berikut pada spreadsheet "${gsheetsConfig.spreadsheetTitle || gsheetsConfig.spreadsheetId}" akan dibersihkan dan diisi ulang dengan data sekolah terbaru: ${selectedLabels.join(', ')}.`,
      confirmLabel: 'Ekspor ke Google Sheets',
      tone: 'emerald',
      onConfirm: async () => {
        const token = requireAccessToken();
        const res = await exportReportsToGoogleSheet(
          token,
          gsheetsConfig.spreadsheetId,
          reportSelection,
          {
            students: backupData.students,
            attendanceRecords: backupData.attendanceRecords,
            exams: backupData.exams,
            examAttempts: backupData.examAttempts,
            remedialRecords: backupData.remedialRecords,
            teachers: backupData.teachers,
            remedialDefaultKkm,
          }
        );
        const nextCfg: GoogleSheetsSyncConfig = {
          ...gsheetsConfig,
          lastReportExportAt: new Date().toISOString(),
        };
        saveGoogleSheetsConfig(nextCfg);
        onUpdateConfig(nextCfg);
        showSuccess(
          `${res.totalRows} baris arsip laporan berhasil diekspor ke ${res.exportedTabs.length} tab Google Sheets.`
        );
      },
    });
  };

  const requestRestoreEntry = (entry: SheetBackupEntry) => {
    setPendingConfirm({
      title: 'Pulihkan Database dari Cadangan Google Sheets?',
      description: `Snapshot ${entry.backupId} (${new Date(entry.exportedAt).toLocaleString('id-ID')}, oleh ${entry.exportedBy}) berisi ${entry.studentsCount} siswa, ${entry.attendanceCount} presensi, ${entry.examsCount} ujian, dan ${entry.remedialCount} remedial. Data dengan ID yang sama di Firestore akan diperbarui sesuai snapshot ini.`,
      confirmLabel: 'Ya, Pulihkan Database',
      tone: 'amber',
      onConfirm: async () => {
        const payload = parseBackupEntryPayload(entry);
        await onRestoreBackup(payload);
        showSuccess(
          `Database berhasil dipulihkan dari snapshot Google Sheets (${new Date(
            payload.exportedAt
          ).toLocaleString('id-ID')}).`
        );
      },
    });
  };

  const requestPruneSnapshots = () => {
    const snapItem = footprint.items.find((i) => i.key === 'examAttempts');
    const count = snapItem?.heavyImagesCount || 0;
    if (count === 0) {
      showSuccess('Tidak ada snapshot webcam ujian lama yang membebani Firestore.');
      return;
    }
    setPendingConfirm({
      title: 'Bersihkan Snapshot Webcam Ujian Selesai?',
      description: `Akan menghapus ${count} gambar snapshot kamera (~${snapItem?.heavyImagesKb || 0} KB) dari riwayat ujian yang statusnya sudah "selesai". Nilai dan jawaban siswa tetap aman tersimpan, namun kuota baca/tulis Firestore akan menjadi jauh lebih hemat.`,
      confirmLabel: 'Bersihkan Snapshot',
      tone: 'rose',
      onConfirm: async () => {
        const cleaned = await onPruneWebcamSnapshots();
        showSuccess(`${cleaned} snapshot kamera ujian selesai berhasil dibersihkan dari Firestore.`);
      },
    });
  };

  const handleDownloadLocalJson = () => {
    const payload = buildBackupPayload(backupData, {
      exportedBy: currentUserName,
      schoolName,
      compactNoImages: false,
    });
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Backup_Lengkap_${schoolName.replace(/\s+/g, '_')}_${
      new Date().toISOString().split('T')[0]
    }.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showSuccess('File cadangan JSON lengkap berhasil diunduh ke perangkat.');
  };

  const handleUploadLocalJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as DatabaseBackupPayload;
        if (!parsed || !parsed.data || !Array.isArray(parsed.data.students)) {
          showError('Format file JSON cadangan tidak valid.');
          return;
        }
        setPendingConfirm({
          title: 'Pulihkan Database dari File JSON Lokal?',
          description: `File "${file.name}" berisi ${parsed.data.students.length} siswa, ${
            parsed.data.attendanceRecords?.length || 0
          } presensi, dan ${
            parsed.data.remedialRecords?.length || 0
          } data remedial. Data dengan ID yang sama di Firestore akan diperbarui.`,
          confirmLabel: 'Pulihkan dari JSON',
          tone: 'amber',
          onConfirm: async () => {
            await onRestoreBackup(parsed);
            showSuccess(`Database berhasil dipulihkan dari file "${file.name}".`);
          },
        });
      } catch {
        showError('Gagal membaca file JSON. Pastikan file tidak rusak.');
      }
    };
    reader.readAsText(file);
  };

  if (!isSuperAdmin) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Main Google Sheets Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                Google Sheets Backup &amp; Arsip Laporan
              </span>
              {!needsAuth && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Terhubung{authEmail ? `: ${authEmail}` : ''}
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1.5 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              <span>Cadangan JSON Otomatis &amp; Ekspor Arsip ke Google Sheets</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Simpan cadangan database JSON ke Google Sheets milik Admin, pulihkan data kapan saja,
              dan ekspor rekap presensi, nilai ujian, serta remedial dalam format spreadsheet rapi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {needsAuth ? (
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                className="inline-flex items-center gap-2.5 px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-60"
              >
                <svg
                  className="w-4 h-4 shrink-0"
                  viewBox="0 0 48 48"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{isLoggingIn ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Putus Koneksi</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadLocalJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Unduh JSON Lokal</span>
            </button>

            <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-blue-700" />
              <span>Pulihkan JSON Lokal</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleUploadLocalJson}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {statusBanner && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{statusBanner.message}</span>
          </div>
        )}

        {/* Spreadsheet Target Configuration */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-emerald-600" />
              <span>Buat Spreadsheet Arsip Baru</span>
            </h4>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newSheetTitle}
                onChange={(e) => setNewSheetTitle(e.target.value)}
                placeholder="Nama spreadsheet arsip sekolah..."
                className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                disabled={needsAuth || isBusy}
                onClick={handleCreateSpreadsheet}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition cursor-pointer shrink-0"
              >
                Buat Spreadsheet
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Otomatis membuat tab <span className="font-mono">Backup_JSON</span>,{' '}
              <span className="font-mono">Rekap_Presensi</span>,{' '}
              <span className="font-mono">Nilai_Ujian</span>,{' '}
              <span className="font-mono">Data_Remedial</span>,{' '}
              <span className="font-mono">Master_Siswa</span>, &amp;{' '}
              <span className="font-mono">Master_Guru</span>.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-blue-600" />
              <span>Atau Hubungkan Spreadsheet yang Sudah Ada</span>
            </h4>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={sheetInput}
                onChange={(e) => setSheetInput(e.target.value)}
                placeholder="Tempel URL atau Spreadsheet ID Google Sheets..."
                className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                disabled={needsAuth || isBusy}
                onClick={handleLinkSpreadsheet}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition cursor-pointer shrink-0"
              >
                Hubungkan
              </button>
              {extractSpreadsheetId(sheetInput) !== PRIMARY_GOOGLE_SHEET_ID && (
                <button
                  type="button"
                  onClick={() => {
                    setSheetInput(PRIMARY_GOOGLE_SHEET_ID);
                    const nextCfg: GoogleSheetsSyncConfig = {
                      ...gsheetsConfig,
                      spreadsheetId: PRIMARY_GOOGLE_SHEET_ID,
                      spreadsheetTitle: 'Database Utama SMA IT AL ITTIHAD',
                      spreadsheetUrl: PRIMARY_GOOGLE_SHEET_URL,
                    };
                    saveGoogleSheetsConfig(nextCfg);
                    onUpdateConfig(nextCfg);
                    showSuccess('Target spreadsheet dikembalikan ke Sheet Utama sekolah.');
                  }}
                  className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold rounded-xl transition cursor-pointer shrink-0"
                >
                  Pakai Sheet Utama
                </button>
              )}
            </div>
            {gsheetsConfig.spreadsheetId && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white px-3 py-2 rounded-lg border border-slate-200">
                <span className="text-slate-700 font-semibold truncate">
                  Target Sheet: {gsheetsConfig.spreadsheetTitle || gsheetsConfig.spreadsheetId}{' '}
                  <span className="text-slate-400 font-mono">
                    ({gsheetsConfig.spreadsheetId.slice(0, 12)}…)
                  </span>
                </span>
                {gsheetsConfig.spreadsheetUrl && (
                  <a
                    href={gsheetsConfig.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline shrink-0"
                  >
                    Buka Google Sheets
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Full 18-Table Structured Text Database in Google Sheets */}
        <div className="p-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-700 text-white">
                  Database Utama Data Tulisan
                </span>
                <span className="text-[11px] font-semibold text-emerald-900">
                  {DB_SHEET_SPECS.length} Tabel Terstruktur • ~{totalTextRecordsCount.toLocaleString('id-ID')} Baris Teks
                </span>
              </div>
              <h4 className="text-sm font-bold text-slate-900 mt-1">
                Semua Data Tulisan Tersimpan Rapi per Tab di Google Sheets
              </h4>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Setiap data tulisan (Siswa, Guru, Kelas, Kategori, Presensi, Mapel, Bank Soal, Jadwal &amp; Nilai Ujian, Remedial, Peringkat, Pengumuman, Organisasi, Akun Admin/Portal, Catatan Upload, &amp; Konfigurasi) disimpan sebagai tabel asli <span className="font-mono">DB_*</span> yang bisa dibaca, diedit, atau dipulihkan kembali ke aplikasi. Foto &amp; gambar base64 besar otomatis dilewati agar spreadsheet cepat &amp; ringan.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={needsAuth || isBusy || !gsheetsConfig.spreadsheetId}
                onClick={requestPushAllTextTables}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>Simpan Semua Data Tulisan ke Sheets</span>
              </button>

              <button
                type="button"
                disabled={needsAuth || isBusy || !gsheetsConfig.spreadsheetId}
                onClick={requestPullFromSheetsDb}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tarik Data dari Sheets ke Aplikasi</span>
              </button>

              <button
                type="button"
                disabled={needsAuth || isInspectingDb || !gsheetsConfig.spreadsheetId}
                onClick={() => handleInspectSheetsDb()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isInspectingDb ? 'animate-spin' : ''}`} />
                <span>Cek Isi Tabel</span>
              </button>
            </div>
          </div>

          {needsAuth && gsheetsConfig.spreadsheetId && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>
                Spreadsheet target sudah disambungkan (ID:{' '}
                <span className="font-mono font-bold">{gsheetsConfig.spreadsheetId}</span>). Klik{' '}
                <b>Sign in with Google</b> agar aplikasi memiliki izin membaca &amp; mengisi data
                ke Google Sheet Anda.
              </span>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] transition cursor-pointer shrink-0"
              >
                {isLoggingIn ? 'Menghubungkan...' : 'Hubungkan Akun Google'}
              </button>
            </div>
          )}

          {/* Auto-Sync toggle for structured Sheets DB */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 rounded-xl bg-white border border-emerald-200/80">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(gsheetsConfig.autoSheetsDbSyncEnabled)}
                onChange={(e) => handleToggleAutoSheetsDbSync(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <div>
                <p className="text-xs font-bold text-slate-800">
                  Sinkronisasi Otomatis Semua Data Tulisan ke Google Sheets
                </p>
                <p className="text-[11px] text-slate-500">
                  Otomatis memperbarui seluruh 18 tab <span className="font-mono">DB_*</span> secara berkala selama Super Admin aktif &amp; Google Sheets terhubung.
                </p>
              </div>
            </label>

            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {gsheetsConfig.autoSheetsDbSyncEnabled && (
                <select
                  value={gsheetsConfig.autoSheetsDbSyncIntervalMinutes || 30}
                  onChange={(e) => {
                    const next = {
                      ...gsheetsConfig,
                      autoSheetsDbSyncIntervalMinutes: Number(e.target.value) || 30,
                    };
                    saveGoogleSheetsConfig(next);
                    onUpdateConfig(next);
                  }}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                >
                  <option value={15}>Setiap 15 menit</option>
                  <option value={30}>Setiap 30 menit</option>
                  <option value={60}>Setiap 1 jam</option>
                  <option value={180}>Setiap 3 jam</option>
                </select>
              )}
              {gsheetsConfig.lastSheetsDbPushAt && (
                <span className="text-emerald-800 font-mono bg-emerald-100/70 px-2.5 py-1 rounded-lg">
                  Sync Tulis: {new Date(gsheetsConfig.lastSheetsDbPushAt).toLocaleString('id-ID')}
                  {gsheetsConfig.lastSheetsDbPushSummary ? ` (${gsheetsConfig.lastSheetsDbPushSummary})` : ''}
                </span>
              )}
            </div>
          </div>

          {/* 18-Tab Live Status Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {DB_SHEET_SPECS.map((spec) => {
              const inspected = dbInspection?.tabs.find((t) => t.tabName === spec.tabName);
              const localCount =
                spec.key === 'STUDENTS'
                  ? backupData.students.length
                  : spec.key === 'TEACHERS'
                  ? backupData.teachers.length
                  : spec.key === 'CLASSES'
                  ? backupData.schoolClasses.length
                  : spec.key === 'CATEGORIES'
                  ? backupData.categories.length
                  : spec.key === 'ATTENDANCE'
                  ? backupData.attendanceRecords.length
                  : spec.key === 'EXAM_SUBJECTS'
                  ? backupData.examSubjects.length
                  : spec.key === 'EXAM_QUESTIONS'
                  ? backupData.examQuestions.length
                  : spec.key === 'EXAMS'
                  ? backupData.exams.length
                  : spec.key === 'EXAM_ATTEMPTS'
                  ? backupData.examAttempts.length
                  : spec.key === 'REMEDIAL'
                  ? backupData.remedialRecords.length
                  : spec.key === 'SEMESTER_RANKS'
                  ? backupData.semesterRanks.length
                  : spec.key === 'ANNOUNCEMENTS'
                  ? backupData.announcements.length
                  : spec.key === 'PERSONAL_ANNOUNCEMENTS'
                  ? Object.keys(backupData.studentPersonalAnnouncements || {}).length
                  : spec.key === 'ORGANIZATIONS'
                  ? backupData.organizations.length
                  : spec.key === 'ADMIN_USERS'
                  ? backupData.users?.length || 0
                  : spec.key === 'PORTAL_ACCOUNTS'
                  ? Object.keys(backupData.studentAccounts || {}).length +
                    Object.keys(backupData.teacherAccounts || {}).length
                  : spec.key === 'UPLOADS'
                  ? backupData.uploads?.length || 0
                  : 6;

              return (
                <div
                  key={spec.tabName}
                  title={spec.description}
                  className="bg-white px-2.5 py-2 rounded-xl border border-slate-200/90 text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-emerald-800 truncate">
                      {spec.tabName}
                    </span>
                    <span className="font-mono font-extrabold text-slate-900 shrink-0">
                      {inspected ? (inspected.exists ? inspected.rowCount : '-') : localCount}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 truncate">{spec.label}</p>
                  {inspected && (
                    <p className="text-[9px] text-slate-400">
                      {inspected.exists
                        ? `Di Sheets: ${inspected.rowCount} • Lokal: ${localCount}`
                        : `Belum dibuat • Lokal: ${localCount}`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Auto-backup settings + Manual Backup + Export Report Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Backup JSON Section */}
          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-600" />
                <span>Backup Database JSON ke Google Sheets</span>
              </h4>
              {gsheetsConfig.lastBackupAt && (
                <span className="text-[10px] text-slate-500 font-mono">
                  Terakhir: {new Date(gsheetsConfig.lastBackupAt).toLocaleString('id-ID')}
                </span>
              )}
            </div>

            <label className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 rounded-lg border border-slate-100 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  Aktifkan Backup Otomatis Berkala
                </p>
                <p className="text-[11px] text-slate-500">
                  Berjalan otomatis selama Super Admin aktif &amp; Google Sheets terhubung
                </p>
              </div>
              <input
                type="checkbox"
                checked={gsheetsConfig.autoBackupEnabled}
                onChange={(e) => {
                  const next = { ...gsheetsConfig, autoBackupEnabled: e.target.checked };
                  saveGoogleSheetsConfig(next);
                  onUpdateConfig(next);
                }}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            {gsheetsConfig.autoBackupEnabled && (
              <div className="flex items-center justify-between gap-2 text-xs px-1">
                <span className="text-slate-600 font-medium">Interval Backup Otomatis:</span>
                <select
                  value={gsheetsConfig.autoBackupIntervalMinutes}
                  onChange={(e) => {
                    const next = {
                      ...gsheetsConfig,
                      autoBackupIntervalMinutes: Number(e.target.value) || 60,
                    };
                    saveGoogleSheetsConfig(next);
                    onUpdateConfig(next);
                  }}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                >
                  <option value={30}>Setiap 30 menit</option>
                  <option value={60}>Setiap 1 jam</option>
                  <option value={180}>Setiap 3 jam</option>
                  <option value={360}>Setiap 6 jam</option>
                </select>
              </div>
            )}

            <label className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 rounded-lg border border-slate-100 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  Mode Ringkas (kecualikan foto base64 besar)
                </p>
                <p className="text-[11px] text-slate-500">
                  Disarankan agar cadangan JSON jauh lebih cepat &amp; hemat sel spreadsheet
                </p>
              </div>
              <input
                type="checkbox"
                checked={gsheetsConfig.excludeHeavyImagesInBackup}
                onChange={(e) => {
                  const next = {
                    ...gsheetsConfig,
                    excludeHeavyImagesInBackup: e.target.checked,
                  };
                  saveGoogleSheetsConfig(next);
                  onUpdateConfig(next);
                }}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={needsAuth || isBusy || !gsheetsConfig.spreadsheetId}
                onClick={requestBackupNow}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>Simpan Cadangan JSON Sekarang</span>
              </button>
              <button
                type="button"
                disabled={needsAuth || isLoadingBackups || !gsheetsConfig.spreadsheetId}
                onClick={() => refreshBackupList()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingBackups ? 'animate-spin' : ''}`} />
                <span>Muat Riwayat</span>
              </button>
            </div>
          </div>

          {/* Export Reports Section */}
          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                <span>Ekspor Arsip Laporan ke Google Sheets</span>
              </h4>
              {gsheetsConfig.lastReportExportAt && (
                <span className="text-[10px] text-slate-500 font-mono">
                  Ekspor: {new Date(gsheetsConfig.lastReportExportAt).toLocaleString('id-ID')}
                </span>
              )}
            </div>

            <p className="text-[11px] text-slate-500">
              Pilih lembar laporan yang ingin diperbarui ke dalam Google Sheets untuk keperluan
              arsip sekolah atau olah lanjutan:
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                {
                  key: 'presensi' as const,
                  label: `Rekap Presensi (${backupData.attendanceRecords.length})`,
                },
                {
                  key: 'ujian' as const,
                  label: `Nilai Ujian & Remedial (${backupData.examAttempts.length})`,
                },
                {
                  key: 'remedial' as const,
                  label: `Data Remedial (${backupData.remedialRecords.length})`,
                },
                {
                  key: 'siswa' as const,
                  label: `Master Siswa (${backupData.students.length})`,
                },
                {
                  key: 'guru' as const,
                  label: `Master Guru (${backupData.teachers.length})`,
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 border border-slate-100 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={reportSelection[item.key]}
                    onChange={(e) =>
                      setReportSelection((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="w-3.5 h-3.5 accent-blue-600"
                  />
                  <span className="text-[11px] font-semibold text-slate-700">{item.label}</span>
                </label>
              ))}
            </div>

            <button
              type="button"
              disabled={needsAuth || isBusy || !gsheetsConfig.spreadsheetId}
              onClick={requestExportReports}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Ekspor Arsip Laporan ke Sheets</span>
            </button>
          </div>
        </div>

        {/* Snapshot History in Google Sheets */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <History className="w-4 h-4 text-emerald-600" />
              <span>Riwayat Snapshot Cadangan di Google Sheets ({backups.length})</span>
            </h4>
            {gsheetsConfig.lastBackupSummary && (
              <span className="text-[11px] text-slate-500">{gsheetsConfig.lastBackupSummary}</span>
            )}
          </div>

          {backups.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              {needsAuth
                ? 'Hubungkan akun Google di atas lalu klik "Muat Riwayat" untuk melihat cadangan yang tersimpan.'
                : gsheetsConfig.spreadsheetId
                ? 'Belum ada snapshot cadangan di tab Backup_JSON atau klik "Muat Riwayat".'
                : 'Belum ada Google Spreadsheet yang dihubungkan.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {backups.map((b) => (
                <div
                  key={b.backupId}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {new Date(b.exportedAt).toLocaleString('id-ID')}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        {b.sizeKb} KB
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {b.mode === 'compact_no_images' ? 'Ringkas' : 'Lengkap'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Oleh <b>{b.exportedBy}</b> • {b.studentsCount} Siswa • {b.attendanceCount}{' '}
                      Presensi • {b.examsCount} Ujian • {b.remedialCount} Remedial
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => requestRestoreEntry(b)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Pulihkan Snapshot</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Firestore Quota & Payload Size Optimizer Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-amber-600" />
              <span>Audit Ukuran Data &amp; Penghemat Kuota Firestore</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Batas harian gratis Spark (Enterprise): 50.000 Read (4 KiB), 40.000 Write (1 KiB),
              50.000 Real-Time (4 KiB), &amp; 1 GiB Storage. Reset otomatis 00:00 Pasifik (~
              {quotaBreakdown.resetInfo.resetLabelWib}, sisa {quotaBreakdown.resetInfo.hoursLeft}j{' '}
              {quotaBreakdown.resetInfo.minutesLeft}m lagi).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold">
              Total Payload: {footprint.totalKb} KB ({footprint.totalHeavyImagesKb} KB Gambar)
            </span>
            <a
              href={FIRESTORE_UPGRADE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition"
            >
              <span>Grafik Resmi Console</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => {
                resetLocalFirestoreQuotaStats();
                showSuccess('Counter pemakaian lokal perangkat ini di-reset ke 0.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Counter Lokal</span>
            </button>
          </div>
        </div>

        {quotaBreakdown.isExhausted && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">
                Kuota Harian Proyek Firestore Habis (Sisa 0 Unit di Server)
              </p>
              <p className="text-[11px] text-rose-800">
                Server Firestore mengembalikan error batas kuota harian pada{' '}
                {quotaStats.quotaExceededAt
                  ? new Date(quotaStats.quotaExceededAt).toLocaleString('id-ID')
                  : 'hari ini'}
                . Kuota proyek merupakan gabungan seluruh siswa, guru, dan admin yang aktif.
                Otomatis pulih pukul {quotaBreakdown.resetInfo.resetLabelWib}.
              </p>
            </div>
          </div>
        )}

        {/* Quota Used vs Remaining Summary Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {quotaBreakdown.metrics.map((m) => (
            <div
              key={m.key}
              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">{m.label}</span>
                <span className={`text-[11px] font-extrabold ${m.colorClass}`}>{m.pct}%</span>
              </div>

              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    m.remaining === 0 ? 'bg-rose-600' : m.barClass
                  }`}
                  style={{ width: `${Math.max(m.used > 0 ? 2 : 0, m.pct)}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px]">
                <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/70">
                  <p className="text-[10px] text-slate-500 font-semibold">Terpakai</p>
                  <p className="font-extrabold text-slate-900 font-mono">
                    {m.used.toLocaleString('id-ID')} {m.unitSuffix}
                  </p>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded-lg border ${
                    m.remaining === 0
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200/80'
                  }`}
                >
                  <p className="text-[10px] text-slate-500 font-semibold">Sisa Kuota</p>
                  <p
                    className={`font-extrabold font-mono ${
                      m.remaining === 0 ? 'text-rose-700' : 'text-emerald-800'
                    }`}
                  >
                    {m.remaining.toLocaleString('id-ID')} {m.unitSuffix}
                  </p>
                </div>
              </div>

              <p className="text-[10px] text-slate-500">
                Batas {m.limit.toLocaleString('id-ID')} {m.unitSuffix}/hari • {m.subDetail}
              </p>
            </div>
          ))}

          {/* Storage Card */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">Penyimpanan (Storage)</span>
              <span className="text-[11px] font-extrabold text-amber-700">
                {quotaBreakdown.storage.pct}%
              </span>
            </div>

            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-500 transition-all"
                style={{ width: `${Math.max(quotaBreakdown.storage.usedKb > 0 ? 2 : 0, quotaBreakdown.storage.pct)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px]">
              <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/70">
                <p className="text-[10px] text-slate-500 font-semibold">Terpakai</p>
                <p className="font-extrabold text-slate-900 font-mono">
                  {quotaBreakdown.storage.usedMb} MB
                </p>
              </div>
              <div className="bg-emerald-50/70 px-2.5 py-1.5 rounded-lg border border-emerald-200/80">
                <p className="text-[10px] text-slate-500 font-semibold">Sisa Ruang</p>
                <p className="font-extrabold text-emerald-800 font-mono">
                  {quotaBreakdown.storage.remainingMb} MB
                </p>
              </div>
            </div>

            <p className="text-[10px] text-slate-500">
              Batas 1 GiB (1.024 MB) • {quotaBreakdown.storage.usedKb.toLocaleString('id-ID')} KB
              data terukur
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/70">
          Catatan: Penghitung Read/Write/Real-Time di atas melacak pemakaian perangkat ini sejak
          reset {quotaStats.pacificDate} (waktu Pasifik). Karena kuota gratis Spark dipakai bersama
          oleh seluruh akun siswa, guru, dan admin yang online, pantau total akumulasi proyek di{' '}
          <span className="font-semibold text-slate-700">Grafik Resmi Console</span>.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {footprint.items.map((item) => (
            <div
              key={item.key}
              className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1"
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span>{item.label}</span>
                <span className="font-mono text-emerald-700">{item.totalKb} KB</span>
              </div>
              <p className="text-[11px] text-slate-500">
                {item.count} item
                {item.heavyImagesCount > 0
                  ? ` • ${item.heavyImagesCount} gambar (${item.heavyImagesKb} KB)`
                  : ''}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Tips: Gunakan foto beresolusi ringkas (&lt;50 KB) dan bersihkan snapshot webcam ujian
              yang sudah selesai secara berkala.
            </span>
          </p>
          <button
            type="button"
            disabled={isBusy}
            onClick={requestPruneSnapshots}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Bersihkan Snapshot Webcam Ujian Selesai</span>
          </button>
        </div>
      </div>

      {/* Explicit Confirmation Modal (Mandatory for Workspace Updates & Restores) */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  pendingConfirm.tone === 'rose'
                    ? 'bg-rose-100 text-rose-700'
                    : pendingConfirm.tone === 'amber'
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900">{pendingConfirm.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={async () => {
                  setIsBusy(true);
                  setStatusBanner(null);
                  try {
                    await pendingConfirm.onConfirm();
                  } catch (err) {
                    showError(err);
                  } finally {
                    setIsBusy(false);
                    setPendingConfirm(null);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-60 ${
                  pendingConfirm.tone === 'rose'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : pendingConfirm.tone === 'amber'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{pendingConfirm.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
