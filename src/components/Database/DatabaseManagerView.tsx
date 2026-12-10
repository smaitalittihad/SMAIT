import React, { useState, useMemo } from 'react';
import {
  Student,
  AttendanceRecord,
  AttendanceCategory,
  User,
  SharedUploadBatch,
} from '../../types';
import { BulkImportModal } from '../Students/BulkImportModal';
import { BulkAttendanceImportModal } from '../Attendance/BulkAttendanceImportModal';
import { GoogleSheetsBackupPanel } from './GoogleSheetsBackupPanel';
import type {
  DatabaseBackupPayload,
  GoogleSheetsSyncConfig,
} from '../../services/googleSheetsService';
import {
  Database,
  UploadCloud,
  Trash2,
  Users,
  CalendarCheck2,
  FileSpreadsheet,
  Plus,
  CheckCircle,
  Clock,
  ShieldCheck,
  FileText,
  RefreshCw,
} from 'lucide-react';

interface DatabaseManagerViewProps {
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  categories: AttendanceCategory[];
  users: User[];
  uploads: SharedUploadBatch[];
  currentUser: User;
  onBulkImportStudents: (rows: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[], fileName?: string) => void;
  onBulkImportAttendance: (rows: Omit<AttendanceRecord, 'id'>[], fileName?: string) => void;
  onCreateSharedNote: (title: string, notes: string) => void;
  onDeleteUploadBatch: (batch: SharedUploadBatch, removeLinkedRecords: boolean) => Promise<void> | void;
  schoolName?: string;
  backupData: DatabaseBackupPayload['data'];
  remedialDefaultKkm: number;
  gsheetsConfig: GoogleSheetsSyncConfig;
  onUpdateGsheetsConfig: (next: GoogleSheetsSyncConfig) => void;
  onRestoreBackup: (payload: DatabaseBackupPayload) => Promise<void>;
  onPruneWebcamSnapshots: () => Promise<number>;
  onRefreshPermanentData?: () => Promise<void>;
}

export function DatabaseManagerView({
  students,
  attendanceRecords,
  categories,
  users,
  uploads,
  currentUser,
  onBulkImportStudents,
  onBulkImportAttendance,
  onCreateSharedNote,
  onDeleteUploadBatch,
  schoolName = 'SMA IT AL ITTIHAD',
  backupData,
  remedialDefaultKkm,
  gsheetsConfig,
  onUpdateGsheetsConfig,
  onRestoreBackup,
  onPruneWebcamSnapshots,
  onRefreshPermanentData,
}: DatabaseManagerViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [isStudentImportOpen, setIsStudentImportOpen] = useState(false);
  const [isAttendanceImportOpen, setIsAttendanceImportOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isRefreshingData, setIsRefreshingData] = useState(false);

  const classes = useMemo(() => {
    return Array.from(new Set(students.map((s) => s.classId))).sort();
  }, [students]);

  const showNotice = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleSaveSharedNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    onCreateSharedNote(noteTitle.trim(), noteBody.trim());
    setNoteTitle('');
    setNoteBody('');
    showNotice('Catatan / berkas pengumuman bersama berhasil diunggah ke Cloud Database.');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
              Pusat Database Bersama
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-100/80 px-2.5 py-0.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Pemantauan Langsung Aktif
            </span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 mt-1.5">
            Database Google Sheets (Data Tulisan), Backup &amp; Sinkronisasi
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Seluruh data tulisan (siswa, guru, kelas, kategori, presensi, mapel, bank soal, jadwal &amp; nilai ujian, remedial, peringkat, pengumuman, organisasi, akun, &amp; konfigurasi) dapat disimpan, dibaca, dan disinkronkan sebagai 18 tabel terstruktur di Google Sheets, sementara pemantauan langsung berjalan real-time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshPermanentData && (
            <button
              type="button"
              disabled={isRefreshingData}
              onClick={async () => {
                setIsRefreshingData(true);
                try {
                  await onRefreshPermanentData();
                  showNotice('Data permanen terbaru berhasil dimuat ulang dari server.');
                } finally {
                  setIsRefreshingData(false);
                }
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 font-bold text-xs rounded-xl transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isRefreshingData ? 'animate-spin' : ''}`} />
              <span>{isRefreshingData ? 'Memuat...' : 'Muat Ulang Data Permanen'}</span>
            </button>
          )}
          {isSuperAdmin && (
            <button
              onClick={() => setIsStudentImportOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload Excel Siswa</span>
            </button>
          )}
          <button
            onClick={() => setIsAttendanceImportOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Upload Excel Presensi</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Live Collection Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Data Siswa</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{students.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{classes.length} rombel kelas</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Log Presensi</span>
            <CalendarCheck2 className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{attendanceRecords.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Catatan tersimpan</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Kategori Sesi</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{categories.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Jadwal aktif</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Akun Admin</span>
            <ShieldCheck className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{users.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Tersinkron cloud</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Upload Bersama</span>
            <Database className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{uploads.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Batch / catatan</p>
        </div>
      </div>

      {/* Google Sheets Backup, Report Export & Quota Audit */}
      <GoogleSheetsBackupPanel
        schoolName={schoolName}
        currentUserName={currentUser.name}
        isSuperAdmin={isSuperAdmin}
        backupData={backupData}
        remedialDefaultKkm={remedialDefaultKkm}
        gsheetsConfig={gsheetsConfig}
        onUpdateConfig={onUpdateGsheetsConfig}
        onRestoreBackup={onRestoreBackup}
        onPruneWebcamSnapshots={onPruneWebcamSnapshots}
      />

      {/* Upload / Add Shared Data Note */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-600" />
            <span>Tambah Pengumuman / Catatan Upload Bersama</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Tambahkan informasi atau rekap teks ke database bersama agar terbaca oleh seluruh admin.
          </p>
        </div>

        <form onSubmit={handleSaveSharedNote} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Judul Data / Pengumuman *
            </label>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Contoh: Jadwal Ujian & Rekap Piket Pekan Ini"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Isi Catatan / Keterangan *
            </label>
            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Tuliskan isi data atau instruksi admin bersama..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-xs transition active:scale-95 cursor-pointer"
          >
            Simpan ke Database Bersama
          </button>
        </form>
      </div>

      {/* Shared Upload History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Riwayat Upload & Data Bersama ({uploads.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Setiap unggahan Excel atau catatan bersama tercatat di sini dan dapat ditarik/dihapus kembali.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Admin Aktif: @{currentUser.username}
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {uploads.map((item) => (
            <div
              key={item.id}
              className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50 transition"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                    item.dataType === 'students'
                      ? 'bg-emerald-100 text-emerald-700'
                      : item.dataType === 'attendance'
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {item.dataType === 'document' ? (
                    <FileText className="w-5 h-5" />
                  ) : (
                    <FileSpreadsheet className="w-5 h-5" />
                  )}
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-bold text-slate-900 text-sm">{item.title}</h4>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        item.dataType === 'students'
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.dataType === 'attendance'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.dataType === 'students'
                        ? `${item.recordCount} Siswa`
                        : item.dataType === 'attendance'
                        ? `${item.recordCount} Presensi`
                        : 'Catatan Bersama'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-500 mt-0.5">
                    File: <span className="font-mono">{item.fileName}</span> • Diunggah oleh{' '}
                    <b>{item.uploadedByName}</b> (@{item.uploadedBy}) •{' '}
                    {new Date(item.uploadedAt).toLocaleString('id-ID')}
                  </p>
                  {item.notes && (
                    <p className="text-xs text-slate-700 bg-slate-100/80 px-2.5 py-1.5 rounded-lg mt-1.5">
                      {item.notes}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                {isSuperAdmin && item.dataType !== 'document' && item.targetIds && item.targetIds.length > 0 && (
                  <button
                    onClick={async () => {
                      if (
                        window.confirm(
                          `Hapus batch "${item.title}" BESERTA ${item.targetIds.length} data hasil unggahannya dari database?`
                        )
                      ) {
                        await onDeleteUploadBatch(item, true);
                        showNotice(`Batch "${item.title}" beserta datanya telah dihapus dari database.`);
                      }
                    }}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Tarik &amp; Hapus Data
                  </button>
                )}

                <button
                  onClick={async () => {
                    if (window.confirm(`Hapus riwayat upload "${item.title}" dari daftar log?`)) {
                      await onDeleteUploadBatch(item, false);
                      showNotice(`Riwayat "${item.title}" dihapus dari daftar.`);
                    }
                  }}
                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 transition cursor-pointer"
                  title="Hapus Entri Log"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

          {uploads.length === 0 && (
            <div className="py-10 text-center text-slate-400">
              <UploadCloud className="w-10 h-10 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-medium">Belum ada riwayat unggahan bersama.</p>
              <p className="text-xs mt-0.5">
                Gunakan tombol Upload Excel Siswa, Upload Excel Presensi, atau tambah catatan di atas.
              </p>
            </div>
          )}
        </div>
      </div>

      {isSuperAdmin && isStudentImportOpen && (
        <BulkImportModal
          onImport={(rows, fileName) => {
            onBulkImportStudents(rows, fileName);
            setIsStudentImportOpen(false);
            showNotice(`${rows.length} data siswa diunggah dan disinkronkan ke Cloud Database.`);
          }}
          onClose={() => setIsStudentImportOpen(false)}
        />
      )}

      {isAttendanceImportOpen && (
        <BulkAttendanceImportModal
          students={students}
          categories={categories}
          currentUserId={currentUser.username}
          onImport={(rows, fileName) => {
            onBulkImportAttendance(rows, fileName);
            setIsAttendanceImportOpen(false);
            showNotice(`${rows.length} data presensi diunggah dan disinkronkan ke Cloud Database.`);
          }}
          onClose={() => setIsAttendanceImportOpen(false)}
        />
      )}
    </div>
  );
}
