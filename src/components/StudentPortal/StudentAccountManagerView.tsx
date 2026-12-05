import React, { useState, useMemo, useEffect } from 'react';
import {
  Student,
  StudentAccountRecord,
  StudentEditableField,
  StudentPortalConfig,
} from '../../types';
import { hashPassword } from '../../services/crypto';
import { PRESENCE_STALE_MS } from '../../utils/presence';
import {
  UserCog,
  Key,
  RotateCcw,
  Search,
  CheckCircle,
  CheckSquare,
  Square,
  ShieldCheck,
  Users,
  Radio,
} from 'lucide-react';

interface StudentAccountManagerViewProps {
  students: Student[];
  studentAccounts: Record<string, StudentAccountRecord>;
  portalConfig: StudentPortalConfig;
  isSuperAdmin: boolean;
  onSaveStudentAccount: (account: StudentAccountRecord) => Promise<void>;
  onSavePortalConfig: (config: StudentPortalConfig) => Promise<void>;
}

const EDITABLE_FIELD_OPTIONS: { key: StudentEditableField; label: string; desc: string }[] = [
  { key: 'name', label: 'Nama Lengkap', desc: 'Izinkan siswa memperbaiki penulisan namanya' },
  { key: 'nisn', label: 'NISN', desc: 'Izinkan siswa memperbarui nomor NISN' },
  { key: 'gender', label: 'Jenis Kelamin', desc: 'Izinkan ubah L / P' },
  { key: 'parentName', label: 'Nama Orang Tua / Wali', desc: 'Izinkan ubah nama wali murid' },
  { key: 'parentPhone', label: 'No. WhatsApp Wali', desc: 'Izinkan siswa memperbarui nomor WA aktif' },
  { key: 'address', label: 'Alamat Rumah', desc: 'Izinkan siswa memperbarui alamat tempat tinggal' },
];

export function isStudentAccountOnline(
  account: StudentAccountRecord | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!account) return false;
  const sessionList = Object.values(account.activeSessions || {});
  if (sessionList.length > 0) {
    return sessionList.some((s) => {
      if (!s || !s.isActive) return false;
      if (!s.lastSeenAt) return true;
      const parsed = Date.parse(s.lastSeenAt);
      return Number.isNaN(parsed) ? true : nowMs - parsed <= PRESENCE_STALE_MS;
    });
  }
  if (account.isOnline !== true) return false;
  if (!account.lastSeenAt) return true;
  const parsed = Date.parse(account.lastSeenAt);
  return Number.isNaN(parsed) ? true : nowMs - parsed <= PRESENCE_STALE_MS;
}

export function StudentAccountManagerView({
  students,
  studentAccounts,
  portalConfig,
  isSuperAdmin,
  onSaveStudentAccount,
  onSavePortalConfig,
}: StudentAccountManagerViewProps) {
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingPwStudentId, setEditingPwStudentId] = useState<string | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  const classes = useMemo(
    () => Array.from(new Set(activeStudents.map((s) => s.classId))).sort(),
    [activeStudents]
  );

  const onlineStudentIds = useMemo(() => {
    const set = new Set<string>();
    activeStudents.forEach((s) => {
      if (isStudentAccountOnline(studentAccounts[s.id], nowMs)) {
        set.add(s.id);
      }
    });
    return set;
  }, [activeStudents, studentAccounts, nowMs]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (classFilter !== 'all' && s.classId !== classFilter) return false;
        if (statusFilter === 'online' && !onlineStudentIds.has(s.id)) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.classId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aOn = onlineStudentIds.has(a.id) ? 1 : 0;
        const bOn = onlineStudentIds.has(b.id) ? 1 : 0;
        if (aOn !== bOn) return bOn - aOn;
        return a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name);
      });
  }, [activeStudents, classFilter, statusFilter, searchQuery, onlineStudentIds]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleToggleEditableField = async (field: StudentEditableField) => {
    if (!isSuperAdmin) return;
    const current = portalConfig.editableFields || [];
    const next = current.includes(field)
      ? current.filter((f) => f !== field)
      : [...current, field];
    await onSavePortalConfig({
      ...portalConfig,
      editableFields: next,
    });
    showToast('Izin edit profil pada Dashboard Siswa diperbarui.');
  };

  const handleSetCustomPassword = async (student: Student) => {
    if (!newPasswordInput.trim() || newPasswordInput.trim().length < 4) return;
    setIsSaving(true);
    try {
      const passwordHash = await hashPassword(newPasswordInput.trim());
      const existing = studentAccounts[student.id] || {
        id: student.id,
        studentId: student.id,
      };
      await onSaveStudentAccount({
        ...existing,
        id: student.id,
        studentId: student.id,
        passwordHash,
        isCustomPassword: true,
        updatedAt: new Date().toISOString(),
      });
      setEditingPwStudentId(null);
      setNewPasswordInput('');
      showToast(`Password akun ${student.name} berhasil diubah.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetToNis = async (student: Student) => {
    setIsSaving(true);
    try {
      const passwordHash = await hashPassword(student.nis);
      const existing = studentAccounts[student.id] || {
        id: student.id,
        studentId: student.id,
      };
      await onSaveStudentAccount({
        ...existing,
        id: student.id,
        studentId: student.id,
        passwordHash,
        isCustomPassword: false,
        updatedAt: new Date().toISOString(),
      });
      showToast(`Password ${student.name} direset ke default NIS (${student.nis}).`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Portal Akun Siswa (Default User &amp; Pass = NIS)
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
            <UserCog className="w-5 h-5 text-emerald-700" />
            <span>Pengaturan Akun Siswa &amp; Pantau Login</span>
          </h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Semua siswa aktif otomatis dapat login memakai Username &amp; Password default = NIS masing-masing dan hanya membuka menu Dashboard Siswa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
            <span>{onlineStudentIds.size} Siswa Sedang Login</span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 font-bold flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>{activeStudents.length} Siswa Aktif</span>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Super Admin Checkboxes: Profile Fields Students Can Self-Edit */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span>Data Profil yang Diizinkan Diubah oleh Siswa</span>
            </h3>
            <p className="text-xs text-slate-500">
              Ceklis kolom data di bawah ini agar siswa dapat memperbaruinya sendiri pada menu Dashboard Siswa.
            </p>
          </div>
          {!isSuperAdmin && (
            <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
              Hanya Super Admin yang dapat mengubah ceklis
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {EDITABLE_FIELD_OPTIONS.map((opt) => {
            const checked = (portalConfig.editableFields || []).includes(opt.key);
            return (
              <button
                key={opt.key}
                type="button"
                disabled={!isSuperAdmin}
                onClick={() => handleToggleEditableField(opt.key)}
                className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
                  checked
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                } ${isSuperAdmin ? 'cursor-pointer hover:border-emerald-400' : 'opacity-80 cursor-default'}`}
              >
                {checked ? (
                  <CheckSquare className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                )}
                <div>
                  <p className="text-xs font-bold">{opt.label}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters & Student Accounts Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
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

            <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Semua ({activeStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('online')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  statusFilter === 'online'
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'text-emerald-700'
                }`}
              >
                Sedang Login ({onlineStudentIds.size})
              </button>
            </div>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS siswa..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 w-10 text-center">No</th>
                <th className="py-2.5 px-3">Siswa &amp; Username (NIS)</th>
                <th className="py-2.5 px-3">Kelas</th>
                <th className="py-2.5 px-3">Status Login</th>
                <th className="py-2.5 px-3">Status Password</th>
                <th className="py-2.5 px-4 text-right">Ubah / Reset Password</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.map((student, idx) => {
                const acc = studentAccounts[student.id];
                const online = onlineStudentIds.has(student.id);
                const isEditingPw = editingPwStudentId === student.id;

                return (
                  <React.Fragment key={student.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              online ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                            }`}
                          />
                          <div>
                            <p className="font-bold text-slate-900">{student.name}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              User: {student.nis}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[11px]">
                          {student.classId}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {online ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            Sedang Login
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {acc?.lastSeenAt
                              ? `Terakhir ${new Date(acc.lastSeenAt).toLocaleString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`
                              : 'Belum login'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {acc?.isCustomPassword ? (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                            Password Kustom
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono font-semibold">
                            Default ({student.nis})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPwStudentId(isEditingPw ? null : student.id);
                              setNewPasswordInput('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] cursor-pointer"
                          >
                            <Key className="w-3 h-3 text-emerald-700" />
                            <span>Ubah Password</span>
                          </button>

                          {acc?.isCustomPassword && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleResetToNis(student)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-[11px] cursor-pointer"
                              title="Reset password kembali ke NIS"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset ke NIS</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isEditingPw && (
                      <tr className="bg-emerald-50/60">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-emerald-950">
                              Set Password Baru untuk {student.name}:
                            </span>
                            <input
                              type="password"
                              value={newPasswordInput}
                              onChange={(e) => setNewPasswordInput(e.target.value)}
                              placeholder="Minimal 4 karakter..."
                              minLength={4}
                              className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs"
                            />
                            <button
                              type="button"
                              disabled={isSaving || newPasswordInput.trim().length < 4}
                              onClick={() => handleSetCustomPassword(student)}
                              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg cursor-pointer"
                            >
                              Simpan Password
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPwStudentId(null)}
                              className="px-3 py-1.5 bg-white border border-slate-200 text-slate-600 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}

              {filteredStudents.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-slate-400">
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
