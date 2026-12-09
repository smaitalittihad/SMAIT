import React, { useState } from 'react';
import { ExamSubject, Teacher } from '../../types';
import { ProfilePhotoControl } from '../common/ProfilePhotoControl';
import { Briefcase, Plus, ShieldCheck, X } from 'lucide-react';

interface TeacherFormModalProps {
  teacher?: Teacher | null;
  availableClasses: string[];
  examSubjects?: ExamSubject[];
  onSave: (data: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>) => void;
  onClose: () => void;
}

const COMMON_SUBJECT_SUGGESTIONS = [
  'Matematika',
  'Bahasa Indonesia',
  'Bahasa Inggris',
  'Bahasa Arab',
  'PAI / Al-Qur’an Hadis',
  'Tahfidz Al-Qur’an',
  'Fisika',
  'Kimia',
  'Biologi',
  'Ekonomi',
  'Geografi',
  'Sosiologi',
  'Sejarah',
  'PPKn',
  'Informatika',
  'PJOK',
  'Seni Budaya',
];

export function TeacherFormModal({
  teacher,
  availableClasses,
  examSubjects = [],
  onSave,
  onClose,
}: TeacherFormModalProps) {
  const [badgeNumber, setBadgeNumber] = useState(teacher?.badgeNumber || '');
  const [nip, setNip] = useState(teacher?.nip || '');
  const [name, setName] = useState(teacher?.name || '');
  const [gender, setGender] = useState<'L' | 'P'>(teacher?.gender || 'L');
  const [subjects, setSubjects] = useState<string[]>(teacher?.subjects || []);
  const [subjectInput, setSubjectInput] = useState('');
  const [position, setPosition] = useState(teacher?.position || 'Guru Mapel');
  const [assignedClassId, setAssignedClassId] = useState(teacher?.assignedClassId || '');
  const [phone, setPhone] = useState(teacher?.phone || '');
  const [email, setEmail] = useState(teacher?.email || '');
  const [address, setAddress] = useState(teacher?.address || '');
  const [photoUrl, setPhotoUrl] = useState(teacher?.photoUrl || '');
  const [status, setStatus] = useState<Teacher['status']>(teacher?.status || 'aktif');
  const [adminApprovalStatus, setAdminApprovalStatus] = useState<
    'none' | 'pending' | 'approved' | 'rejected'
  >(
    teacher?.isAdmin && teacher?.adminApprovalStatus !== 'rejected'
      ? 'approved'
      : teacher?.adminApprovalStatus || 'none'
  );

  const suggestedSubjects = Array.from(
    new Set([...examSubjects.map((s) => s.name.trim()).filter(Boolean), ...COMMON_SUBJECT_SUGGESTIONS])
  );

  const addSubjectTag = (raw: string) => {
    const parts = raw
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setSubjects((prev) => {
      const existingLower = new Set(prev.map((p) => p.toLowerCase()));
      const additions = parts.filter((p) => !existingLower.has(p.toLowerCase()));
      return [...prev, ...additions];
    });
    setSubjectInput('');
  };

  const toggleSuggestedSubject = (subjName: string) => {
    const exists = subjects.some((s) => s.toLowerCase() === subjName.toLowerCase());
    if (exists) {
      setSubjects((prev) => prev.filter((s) => s.toLowerCase() !== subjName.toLowerCase()));
    } else {
      setSubjects((prev) => [...prev, subjName]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!badgeNumber.trim() || !name.trim()) return;

    const finalSubjects = subjectInput.trim()
      ? Array.from(
          new Set([
            ...subjects,
            ...subjectInput
              .split(/[,;]/)
              .map((s) => s.trim())
              .filter(Boolean),
          ])
        )
      : subjects;

    onSave({
      badgeNumber: badgeNumber.trim(),
      nip: nip.trim() || undefined,
      name: name.trim(),
      gender,
      subjects: finalSubjects,
      position: position.trim() || 'Guru Mapel',
      assignedClassId: assignedClassId.trim() || undefined,
      phone: phone.trim() || '-',
      email: email.trim() || undefined,
      address: address.trim() || undefined,
      photoUrl,
      status,
      isAdmin: adminApprovalStatus === 'approved',
      adminApprovalStatus,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-emerald-700" />
            <h3 className="font-bold text-slate-800 text-base">
              {teacher ? 'Edit Data Guru' : 'Tambah Data Guru Baru'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Foto Profil Guru (Opsional)
            </label>
            <ProfilePhotoControl
              compact
              photoUrl={photoUrl}
              alt={name || 'Foto Guru'}
              helperText="Kosongkan jika belum ada foto. Guru juga bisa mengunggah fotonya sendiri di Portal Guru."
              onChangePhoto={(nextUrl) => setPhotoUrl(nextUrl)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                No Badge * <span className="text-[10px] font-normal text-slate-400">(Login &amp; Sandi Awal)</span>
              </label>
              <input
                type="text"
                required
                value={badgeNumber}
                onChange={(e) => setBadgeNumber(e.target.value)}
                placeholder="Contoh: GR-1001"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NIP / NIY / NUPTK
              </label>
              <input
                type="text"
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                placeholder="Opsional..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Lengkap &amp; Gelar Guru *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Ustadz Ahmad Fauzi, Lc."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Mata Pelajaran yang Diampu */}
          <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-emerald-950">
                Mata Pelajaran yang Diampu ({subjects.length})
              </label>
              <span className="text-[10px] text-emerald-700 font-semibold">
                Bisa pilih lebih dari 1 mapel
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={subjectInput}
                onChange={(e) => setSubjectInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSubjectTag(subjectInput);
                  }
                }}
                placeholder="Ketik mata pelajaran lalu klik + Tambah (pisahkan koma untuk banyak)"
                className="flex-1 px-3 py-1.5 bg-white border border-emerald-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => addSubjectTag(subjectInput)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            {subjects.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {subjects.map((subj) => (
                  <span
                    key={subj}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-bold"
                  >
                    <span>{subj}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSubjects((prev) => prev.filter((item) => item !== subj))
                      }
                      className="hover:text-amber-300 cursor-pointer"
                      aria-label={`Hapus mapel ${subj}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="pt-1">
              <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">
                Pilih Cepat Mata Pelajaran:
              </p>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {suggestedSubjects.map((sName) => {
                  const active = subjects.some((s) => s.toLowerCase() === sName.toLowerCase());
                  return (
                    <button
                      key={sName}
                      type="button"
                      onClick={() => toggleSuggestedSubject(sName)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-emerald-100 border-emerald-400 text-emerald-900 font-bold'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-400'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {sName}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis Kelamin
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as 'L' | 'P')}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="L">Laki-laki (L)</option>
                <option value="P">Perempuan (P)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jabatan / Tugas
              </label>
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Guru Mapel / Wali Kelas"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kelas Binaan (Walas)
              </label>
              <select
                value={assignedClassId}
                onChange={(e) => setAssignedClassId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">Bukan Wali Kelas</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                No. HP / WhatsApp
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email (Opsional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guru@alittihad.sch.id"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Status Guru
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as Teacher['status'])}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="aktif">Aktif</option>
                <option value="nonaktif">Nonaktif</option>
                <option value="pindah">Pindah Tugas</option>
                <option value="pensiun">Pensiun</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Hak Akses Admin (ACC Super Admin)</span>
              </label>
              <select
                value={adminApprovalStatus}
                onChange={(e) =>
                  setAdminApprovalStatus(
                    e.target.value as 'none' | 'pending' | 'approved' | 'rejected'
                  )
                }
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="none">Guru Biasa (Belum Admin)</option>
                <option value="approved">Disetujui Jadi Admin (ACC Aktif)</option>
                <option value="pending">Menunggu ACC Super Admin</option>
                <option value="rejected">Ditolak Sebagai Admin</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Alamat (Opsional)
            </label>
            <textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Alamat tempat tinggal..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-700/20 transition cursor-pointer"
            >
              {teacher ? 'Simpan Perubahan' : 'Simpan Data Guru'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
