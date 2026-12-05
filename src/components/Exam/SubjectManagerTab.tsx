import React, { useMemo, useState } from 'react';
import { ExamQuestion, ExamSubject, User } from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import {
  BookOpen,
  Edit3,
  GraduationCap,
  Plus,
  School,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface SubjectManagerTabProps {
  examSubjects: ExamSubject[];
  questions: ExamQuestion[];
  users: User[];
  availableClasses: string[];
  currentUser: User;
  isDark: boolean;
  onSaveSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteSubject: (subjectId: string) => Promise<void>;
}

export function SubjectManagerTab({
  examSubjects,
  questions,
  users,
  availableClasses,
  currentUser,
  isDark,
  onSaveSubject,
  onDeleteSubject,
}: SubjectManagerTabProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [teacherUserIds, setTeacherUserIds] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const staffUsers = useMemo(
    () =>
      users
        .filter((u) => u.role !== 'siswa' && u.approvalStatus !== 'rejected')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const myAssignedSubjects = useMemo(
    () =>
      isSuperAdmin
        ? examSubjects
        : examSubjects.filter((s) => s.teacherUserIds.includes(currentUser.id)),
    [examSubjects, isSuperAdmin, currentUser.id]
  );

  const openCreateModal = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setDescription('');
    setTeacherUserIds([]);
    setClassIds([]);
    setIsModalOpen(true);
  };

  const openEditModal = (sub: ExamSubject) => {
    setEditingId(sub.id);
    setCode(sub.code);
    setName(sub.name);
    setDescription(sub.description || '');
    setTeacherUserIds([...(sub.teacherUserIds || [])]);
    setClassIds([...(sub.classIds || [])]);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingId ? examSubjects.find((s) => s.id === editingId) : undefined;
      const payload: ExamSubject = {
        id:
          editingId ||
          sanitizeDocId(`${code.trim().toLowerCase()}-${Date.now()}`, 'sub'),
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || undefined,
        teacherUserIds,
        classIds,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveSubject(payload);
      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const cardBg = isDark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputCls = isDark
    ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400';

  if (!isSuperAdmin) {
    return (
      <div className={`p-4 sm:p-5 rounded-2xl border shadow-xs space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-emerald-500" />
              <span>Mata Pelajaran yang Anda Ampu ({myAssignedSubjects.length})</span>
            </h3>
            <p className="text-xs text-slate-400">
              Anda dapat menambahkan, mengimpor, dan mengelola bank soal khusus untuk mata pelajaran yang ditugaskan oleh Super Admin.
            </p>
          </div>
        </div>

        {myAssignedSubjects.length === 0 ? (
          <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-500 font-semibold">
            Super Admin belum menugaskan mata pelajaran ke akun Anda ({currentUser.name}). Hubungi Super Admin untuk menambahkan Anda sebagai guru pengampu.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {myAssignedSubjects.map((sub) => {
              const qCount = questions.filter((q) => q.subject === sub.name).length;
              return (
                <div
                  key={sub.id}
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    isDark ? 'bg-slate-900/70 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-500 font-mono text-[10px] font-extrabold">
                      {sub.code}
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">{qCount} Soal</span>
                  </div>
                  <p className="text-sm font-extrabold">{sub.name}</p>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1">
                    <School className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                    <span>
                      Kelas:{' '}
                      {sub.classIds.length > 0 ? sub.classIds.join(', ') : 'Semua Kelas Aktif'}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`p-4 sm:p-5 rounded-2xl border shadow-xs space-y-4 ${cardBg}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-500" />
            <span>Pengaturan Mata Pelajaran, Guru Pengampu &amp; Kelas Peserta (Super Admin)</span>
          </h3>
          <p className="text-xs text-slate-400">
            Tentukan guru pengampu per mapel (agar guru hanya menambah soal mapelnya) dan pilih kelas mana saja yang mengikuti mata pelajaran tersebut.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Mapel</span>
          </button>
        </div>
      </div>

      {examSubjects.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-slate-400/40 text-center space-y-2 text-xs">
          <p className="font-bold">Belum Ada Data Mata Pelajaran Ujian</p>
          <p className="text-slate-400">
            Klik &ldquo;Tambah Mapel&rdquo; untuk menambahkan mata pelajaran, guru pengampu, dan kelas peserta.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-500/20">
          <table className="w-full text-xs text-left">
            <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
              <tr className="border-b border-slate-500/20 font-bold">
                <th className="p-3">Mata Pelajaran</th>
                <th className="p-3">Guru Pengampu</th>
                <th className="p-3">Kelas Mengikuti</th>
                <th className="p-3 text-center">Jumlah Soal</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-500/15">
              {examSubjects.map((sub) => {
                const teachers = sub.teacherUserIds
                  .map((id) => userMap.get(id))
                  .filter((u): u is User => Boolean(u));
                const qCount = questions.filter((q) => q.subject === sub.name).length;

                return (
                  <tr key={sub.id} className="hover:bg-slate-500/5">
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-500 font-mono font-extrabold text-[10px]">
                          {sub.code}
                        </span>
                        <span className="font-extrabold">{sub.name}</span>
                      </div>
                      {sub.description && (
                        <p className="text-[11px] text-slate-400 mt-0.5">{sub.description}</p>
                      )}
                    </td>

                    <td className="p-3">
                      {teachers.length === 0 ? (
                        <span className="text-[11px] text-amber-500 font-semibold">
                          Belum ada guru pengampu
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {teachers.map((t) => (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-500 text-[11px] font-bold"
                            >
                              <Users className="w-3 h-3" />
                              {t.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="p-3">
                      {sub.classIds.length === 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 text-[11px] font-bold">
                          Semua Kelas Aktif
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {sub.classIds.map((cls) => (
                            <span
                              key={cls}
                              className="px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-500 text-[11px] font-bold"
                            >
                              {cls}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="p-3 text-center font-mono font-extrabold">{qCount}</td>

                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(sub)}
                          className="p-1.5 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-emerald-500 cursor-pointer"
                          title="Edit Mapel, Guru & Kelas"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSubject(sub.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                          title="Hapus Mapel"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Tambah / Edit Mapel */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
              <h3 className="text-base font-extrabold">
                {editingId ? 'Edit Mata Pelajaran & Guru Pengampu' : 'Tambah Mata Pelajaran Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Kode Mapel *</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: MTK"
                    className={`w-full px-3 py-2 border rounded-xl font-mono font-bold uppercase ${inputCls}`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Nama Mata Pelajaran *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Matematika Wajib"
                    className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Keterangan / Deskripsi (Opsional)</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Contoh: Mata pelajaran wajib tingkat SMA"
                  className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                />
              </div>

              {/* Assign Guru Pengampu */}
              <div className="p-3.5 rounded-xl border border-slate-500/25 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold">
                    Guru Pengampu Mata Pelajaran ({teacherUserIds.length} terpilih)
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Guru terpilih otomatis mendapat akses menambah soal mapel ini
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pt-1">
                  {staffUsers.map((u) => {
                    const checked = teacherUserIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`p-2 rounded-xl border flex items-center gap-2 cursor-pointer ${
                          checked
                            ? 'bg-emerald-600/15 border-emerald-500 font-bold'
                            : 'border-slate-500/20'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setTeacherUserIds((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                            )
                          }
                          className="rounded text-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{u.name}</p>
                          <p className="text-[10px] text-slate-400 uppercase">
                            {u.role.replace('_', ' ')}
                            {u.assignedClassId ? ` · ${u.assignedClassId}` : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Assign Participating Classes */}
              <div className="p-3.5 rounded-xl border border-slate-500/25 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold">
                    Kelas yang Mengikuti Mata Pelajaran Ini (kosongkan = Semua Kelas)
                  </label>
                  {classIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setClassIds([])}
                      className="text-emerald-500 font-bold hover:underline cursor-pointer"
                    >
                      Pilih Semua Kelas
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {availableClasses.map((cls) => {
                    const active = classIds.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() =>
                          setClassIds((prev) =>
                            active ? prev.filter((c) => c !== cls) : [...prev, cls]
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                          active
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'border-slate-400/30 opacity-80'
                        }`}
                      >
                        {cls}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Mata Pelajaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
