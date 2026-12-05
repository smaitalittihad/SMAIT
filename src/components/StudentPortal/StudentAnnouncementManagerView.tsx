import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Student,
  StudentPersonalAnnouncement,
  StudentPortalConfig,
} from '../../types';
import { ExportService } from '../../services/exportService';
import {
  Megaphone,
  FileSpreadsheet,
  Upload,
  Trash2,
  Edit3,
  Save,
  Search,
  CheckCircle,
  AlertTriangle,
  Sparkles,
  Eye,
} from 'lucide-react';

interface StudentAnnouncementManagerViewProps {
  students: Student[];
  portalConfig: StudentPortalConfig;
  personalAnnouncements: Record<string, StudentPersonalAnnouncement>;
  currentUserName: string;
  onSavePortalConfig: (config: StudentPortalConfig) => Promise<void>;
  onSavePersonalAnnouncement: (item: StudentPersonalAnnouncement) => Promise<void>;
  onBatchSavePersonalAnnouncements: (items: StudentPersonalAnnouncement[]) => Promise<void>;
  onDeletePersonalAnnouncement: (studentId: string) => Promise<void>;
}

export function StudentAnnouncementManagerView({
  students,
  portalConfig,
  personalAnnouncements,
  currentUserName,
  onSavePortalConfig,
  onSavePersonalAnnouncement,
  onBatchSavePersonalAnnouncements,
  onDeletePersonalAnnouncement,
}: StudentAnnouncementManagerViewProps) {
  const [globalTitle, setGlobalTitle] = useState(
    portalConfig.globalAnnouncementTitle || 'Pengumuman Resmi Sekolah'
  );
  const [globalContent, setGlobalContent] = useState(
    portalConfig.globalAnnouncementContent || ''
  );

  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setGlobalTitle(portalConfig.globalAnnouncementTitle || 'Pengumuman Resmi Sekolah');
    setGlobalContent(portalConfig.globalAnnouncementContent || '');
  }, [portalConfig.globalAnnouncementTitle, portalConfig.globalAnnouncementContent]);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  const classes = useMemo(
    () => Array.from(new Set(activeStudents.map((s) => s.classId))).sort(),
    [activeStudents]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (classFilter !== 'all' && s.classId !== classFilter) return false;
        if (!q) return true;
        const annText = personalAnnouncements[s.id]?.content?.toLowerCase() || '';
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          annText.includes(q)
        );
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [activeStudents, classFilter, searchQuery, personalAnnouncements]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4500);
  };

  const handleSaveGlobalAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onSavePortalConfig({
        ...portalConfig,
        globalAnnouncementTitle: globalTitle.trim() || 'Pengumuman Resmi Sekolah',
        globalAnnouncementContent: globalContent.trim(),
        globalAnnouncementUpdatedAt: new Date().toISOString(),
        globalAnnouncementAuthor: currentUserName,
      });
      showToast('ok', 'Pengumuman umum siswa berhasil diperbarui & tayang di seluruh Dashboard Siswa.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearGlobalAnnouncement = async () => {
    if (!window.confirm('Hapus pengumuman umum dari Dashboard Siswa?')) return;
    setIsSaving(true);
    try {
      await onSavePortalConfig({
        ...portalConfig,
        globalAnnouncementTitle: '',
        globalAnnouncementContent: '',
        globalAnnouncementUpdatedAt: new Date().toISOString(),
        globalAnnouncementAuthor: currentUserName,
      });
      setGlobalContent('');
      showToast('ok', 'Pengumuman umum siswa telah dihapus.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEditStudent = (student: Student) => {
    const existing = personalAnnouncements[student.id];
    setEditingStudentId(student.id);
    setEditTitle(existing?.title || 'Informasi Nilai & Catatan Wali');
    setEditContent(existing?.content || '');
  };

  const handleSaveStudentAnnouncement = async (student: Student) => {
    if (!editContent.trim()) {
      await onDeletePersonalAnnouncement(student.id);
      setEditingStudentId(null);
      showToast('ok', `Pengumuman pribadi ${student.name} dikosongkan.`);
      return;
    }
    setIsSaving(true);
    try {
      await onSavePersonalAnnouncement({
        id: student.id,
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        title: editTitle.trim() || 'Informasi Nilai & Catatan Wali',
        content: editContent.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: currentUserName,
      });
      setEditingStudentId(null);
      showToast('ok', `Pengumuman pribadi untuk ${student.name} berhasil disimpan.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsSaving(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

      const studentByNis = new Map<string, Student>();
      students.forEach((s) => {
        if (s.nis) studentByNis.set(s.nis.trim().toLowerCase(), s);
      });

      const itemsToSave: StudentPersonalAnnouncement[] = [];
      const studentIdsToDelete: string[] = [];

      rows.forEach((row) => {
        const rawNis = String(row['NIS'] ?? row['nis'] ?? '').trim().toLowerCase();
        const rawTitle = String(
          row['Judul Pengumuman'] ?? row['Judul'] ?? row['Title'] ?? 'Informasi Pribadi Siswa'
        ).trim();
        const rawContent = String(
          row['Isi Pengumuman / Nilai Pribadi'] ??
            row['Isi Pengumuman'] ??
            row['Nilai / Pengumuman'] ??
            row['Pengumuman'] ??
            row['Nilai'] ??
            ''
        ).trim();

        if (!rawNis) return;
        const st = studentByNis.get(rawNis);
        if (!st) return;

        if (!rawContent) {
          studentIdsToDelete.push(st.id);
          return;
        }

        itemsToSave.push({
          id: st.id,
          studentId: st.id,
          studentNis: st.nis,
          studentName: st.name,
          classId: st.classId,
          title: rawTitle || 'Informasi Pribadi Siswa',
          content: rawContent,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUserName,
        });
      });

      if (itemsToSave.length > 0) {
        await onBatchSavePersonalAnnouncements(itemsToSave);
      }
      for (const delId of studentIdsToDelete) {
        await onDeletePersonalAnnouncement(delId);
      }

      if (itemsToSave.length === 0 && studentIdsToDelete.length === 0) {
        showToast(
          'err',
          'Tidak ada baris valid ditemukan. Pastikan kolom NIS dan Isi Pengumuman / Nilai Pribadi sesuai template.'
        );
      } else {
        showToast(
          'ok',
          `Import selesai: ${itemsToSave.length} pengumuman siswa diperbarui${
            studentIdsToDelete.length > 0 ? `, ${studentIdsToDelete.length} dihapus` : ''
          }.`
        );
      }
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Gagal membaca file Excel template pengumuman.'
      );
    } finally {
      setIsSaving(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const assignedCount = Object.keys(personalAnnouncements).filter(
    (id) => personalAnnouncements[id]?.content?.trim()
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Manajemen Konten Dashboard Siswa
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-500" />
            <span>Pengumuman Umum &amp; Nilai Pribadi Per-Siswa</span>
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Atur informasi umum untuk semua siswa serta pengumuman khusus per-individu (seperti nilai ujian pribadi) melalui editor tabel atau import template Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              ExportService.downloadStudentAnnouncementTemplate(
                filteredStudents,
                personalAnnouncements
              )
            }
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold rounded-xl cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Download Template Excel</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Import Excel Pengumuman</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleImportExcel}
            className="hidden"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Global Announcement Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSaveGlobalAnnouncement}
          className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900">
            1. Pengumuman Umum (Tampil di Dashboard Semua Siswa)
          </h3>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Judul Pengumuman</label>
            <input
              type="text"
              value={globalTitle}
              onChange={(e) => setGlobalTitle(e.target.value)}
              placeholder="Contoh: Jadwal Penilaian Akhir Semester"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Isi Teks Pengumuman untuk Semua Siswa
            </label>
            <textarea
              rows={3}
              value={globalContent}
              onChange={(e) => setGlobalContent(e.target.value)}
              placeholder="Tulis pengumuman yang muncul di Dashboard Siswa..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan &amp; Tayangkan ke Siswa</span>
            </button>
            {portalConfig.globalAnnouncementContent && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleClearGlobalAnnouncement}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Pengumuman Umum</span>
              </button>
            )}
          </div>
        </form>

        {/* Live Preview of What Appears on Student Dashboard */}
        <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Eye className="w-4 h-4 text-emerald-700" />
            <span>Pratinjau Tampil di Dashboard Siswa</span>
          </div>

          {portalConfig.globalAnnouncementContent ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
              <p className="text-xs font-extrabold uppercase text-amber-900">
                {portalConfig.globalAnnouncementTitle || 'Pengumuman Sekolah untuk Siswa'}
              </p>
              <p className="text-xs text-slate-800 whitespace-pre-line">
                {portalConfig.globalAnnouncementContent}
              </p>
            </div>
          ) : (
            <div className="p-6 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
              Belum ada pengumuman umum aktif saat ini.
            </div>
          )}

          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[11px] text-emerald-900">
            <b>{assignedCount} siswa</b> saat ini memiliki pesan/nilai pribadi khusus yang tampil di dashboard mereka masing-masing.
          </div>
        </div>
      </div>

      {/* Section 2: Per-Student Monitoring & Inline Editor Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-700" />
              <span>2. Tabel Pantau &amp; Edit Pengumuman / Nilai Pribadi Per-Siswa</span>
            </h3>
            <p className="text-xs text-slate-500">
              Di samping nama ananda tertera teks pengumuman yang muncul di Dashboard Siswa tersebut dan dapat diedit atau dihapus langsung.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              <option value="all">Semua Kelas ({activeStudents.length})</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  Kelas {c}
                </option>
              ))}
            </select>

            <div className="relative w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari siswa atau isi pesan..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 w-10 text-center">No</th>
                <th className="py-2.5 px-3 min-w-[200px]">Nama Ananda &amp; NIS</th>
                <th className="py-2.5 px-3 w-24">Kelas</th>
                <th className="py-2.5 px-3">Pengumuman Pribadi Yang Tampil Di Dashboard Siswa</th>
                <th className="py-2.5 px-4 text-right w-40">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.map((student, idx) => {
                const ann = personalAnnouncements[student.id];
                const isEditing = editingStudentId === student.id;

                return (
                  <tr key={student.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-4 text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-slate-900">{student.name}</p>
                      <p className="text-[10px] font-mono text-slate-500">NIS: {student.nis}</p>
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[11px]">
                        {student.classId}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            placeholder="Judul pesan/nilai pribadi..."
                            className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold"
                          />
                          <textarea
                            rows={2}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            placeholder="Isi pengumuman atau nilai pribadi untuk ananda ini..."
                            className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleSaveStudentAnnouncement(student)}
                              className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStudentId(null)}
                              className="px-3 py-1 bg-slate-100 text-slate-600 rounded-lg text-[11px] font-semibold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : ann && ann.content.trim() ? (
                        <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-0.5">
                          <p className="font-bold text-emerald-950 text-[11px]">{ann.title}</p>
                          <p className="text-slate-700 whitespace-pre-line text-xs">{ann.content}</p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">
                          Belum ada pengumuman pribadi
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!isEditing && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleStartEditStudent(student)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3 text-emerald-700" />
                            <span>{ann ? 'Edit' : 'Tambah'}</span>
                          </button>
                          {ann && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={async () => {
                                await onDeletePersonalAnnouncement(student.id);
                                showToast('ok', `Pengumuman pribadi ${student.name} dihapus.`);
                              }}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                              title="Hapus pengumuman pribadi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredStudents.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-slate-400">
                    Tidak ada siswa sesuai filter saat ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
