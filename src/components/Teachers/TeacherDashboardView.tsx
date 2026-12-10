import React, { useMemo, useState, useEffect } from 'react';
import {
  AttendanceRecord,
  Teacher,
  TeacherAccountRecord,
  TeacherEditableField,
  TeacherPortalConfig,
  User,
} from '../../types';
import { hashPassword } from '../../services/crypto';
import { hasUploadedPhoto } from '../../utils/imageUtils';
import { QrCodeView } from '../common/QrCodeView';
import { BarcodeView } from '../common/BarcodeView';
import { ProfilePhotoControl } from '../common/ProfilePhotoControl';
import {
  Briefcase,
  BookMarked,
  Table2,
  ShieldCheck,
  Key,
  Save,
  CheckCircle,
  AlertCircle,
  Lock,
  UserCog,
  Clock,
  Sparkles,
  LayoutDashboard,
  Camera,
} from 'lucide-react';

interface TeacherDashboardViewProps {
  currentUser: User;
  teacher: Teacher | null;
  teacherAccount?: TeacherAccountRecord;
  portalConfig: TeacherPortalConfig;
  subjectRecords: AttendanceRecord[];
  onChangePassword: (teacherId: string, newPasswordHash: string) => Promise<void>;
  onUpdateOwnProfile: (teacherId: string, updates: Partial<Teacher>) => Promise<void>;
  onRequestAdminAccess: (teacherId: string) => Promise<void>;
  onOpenPresensiMapel?: () => void;
  onOpenRekapMapel?: () => void;
  onOpenAdminDashboard?: () => void;
  assignedSubjects?: string[];
}

const FIELD_LABELS: Record<TeacherEditableField, string> = {
  name: 'Nama Lengkap',
  nip: 'NIP / NIY',
  gender: 'Jenis Kelamin (L/P)',
  subjects: 'Mata Pelajaran Diampu',
  position: 'Jabatan / Tugas',
  phone: 'No. HP / WhatsApp',
  email: 'Email',
  address: 'Alamat Rumah',
  photoUrl: 'Foto Profil',
};

export function TeacherDashboardView({
  currentUser,
  teacher,
  teacherAccount,
  portalConfig,
  subjectRecords,
  onChangePassword,
  onUpdateOwnProfile,
  onRequestAdminAccess,
  onOpenPresensiMapel,
  onOpenRekapMapel,
  onOpenAdminDashboard,
  assignedSubjects,
}: TeacherDashboardViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSavingPw, setIsSavingPw] = useState(false);

  const [formName, setFormName] = useState(teacher?.name || currentUser.name || '');
  const [formNip, setFormNip] = useState(teacher?.nip || '');
  const [formGender, setFormGender] = useState<'L' | 'P'>(teacher?.gender || 'L');
  const [formSubjectsText, setFormSubjectsText] = useState(
    (teacher?.subjects || []).join(', ')
  );
  const [formPosition, setFormPosition] = useState(teacher?.position || '');
  const [formPhone, setFormPhone] = useState(teacher?.phone || '');
  const [formEmail, setFormEmail] = useState(teacher?.email || '');
  const [formAddress, setFormAddress] = useState(teacher?.address || '');
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [photoMsg, setPhotoMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isRequestingAdmin, setIsRequestingAdmin] = useState(false);

  useEffect(() => {
    if (!teacher) return;
    setFormName(teacher.name || '');
    setFormNip(teacher.nip || '');
    setFormGender(teacher.gender || 'L');
    setFormSubjectsText((teacher.subjects || []).join(', '));
    setFormPosition(teacher.position || '');
    setFormPhone(teacher.phone || '');
    setFormEmail(teacher.email || '');
    setFormAddress(teacher.address || '');
  }, [teacher]);

  const editableSet = useMemo(
    () => new Set<TeacherEditableField>(portalConfig.editableFields || []),
    [portalConfig.editableFields]
  );
  const editableTextFields = useMemo(
    () => Array.from(editableSet).filter((f) => f !== 'photoUrl'),
    [editableSet]
  );

  const isApprovedAdmin =
    Boolean(teacher?.isAdmin || currentUser.isAdmin) &&
    (teacher?.adminApprovalStatus ?? currentUser.approvalStatus) !== 'pending' &&
    (teacher?.adminApprovalStatus ?? currentUser.approvalStatus) !== 'rejected';
  const isPendingAdmin =
    (teacher?.adminApprovalStatus ?? currentUser.approvalStatus) === 'pending';

  const mySubjects = useMemo(
    () => (assignedSubjects !== undefined ? assignedSubjects : teacher?.subjects || []),
    [assignedSubjects, teacher?.subjects]
  );

  const mySubjectRecordsCount = useMemo(() => {
    if (mySubjects.length === 0) return 0;
    const normSet = new Set(mySubjects.map((s) => s.trim().toLowerCase()));
    return subjectRecords.filter((r) =>
      normSet.has((r.categoryName || '').trim().toLowerCase())
    ).length;
  }, [subjectRecords, mySubjects]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacher) return;
    setPwMsg(null);

    if (!currentPassword || !newPassword) {
      setPwMsg({ type: 'err', text: 'Masukkan kata sandi lama dan kata sandi baru.' });
      return;
    }
    if (newPassword.trim().length < 4) {
      setPwMsg({ type: 'err', text: 'Kata sandi baru minimal 4 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }

    setIsSavingPw(true);
    try {
      if (teacherAccount?.isCustomPassword && teacherAccount.passwordHash) {
        const currentHash = await hashPassword(currentPassword);
        if (currentHash !== teacherAccount.passwordHash) {
          setPwMsg({ type: 'err', text: 'Kata sandi saat ini tidak sesuai.' });
          return;
        }
      } else if (currentPassword.trim() !== teacher.badgeNumber.trim()) {
        setPwMsg({
          type: 'err',
          text: `Kata sandi awal harus sama dengan No Badge (${teacher.badgeNumber}).`,
        });
        return;
      }

      const nextHash = await hashPassword(newPassword.trim());
      await onChangePassword(teacher.id, nextHash);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ type: 'ok', text: 'Kata sandi baru berhasil disimpan.' });
    } finally {
      setIsSavingPw(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacher || editableTextFields.length === 0) return;
    setProfileMsg(null);
    setIsSavingProfile(true);
    try {
      const updates: Partial<Teacher> = {};
      if (editableSet.has('name') && formName.trim()) updates.name = formName.trim();
      if (editableSet.has('nip')) updates.nip = formNip.trim();
      if (editableSet.has('gender')) updates.gender = formGender;
      if (editableSet.has('subjects')) {
        updates.subjects = formSubjectsText
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (editableSet.has('position')) updates.position = formPosition.trim();
      if (editableSet.has('phone')) updates.phone = formPhone.trim();
      if (editableSet.has('email')) updates.email = formEmail.trim();
      if (editableSet.has('address')) updates.address = formAddress.trim();

      await onUpdateOwnProfile(teacher.id, updates);
      setProfileMsg({ type: 'ok', text: 'Perubahan biodata guru berhasil disimpan.' });
    } catch {
      setProfileMsg({ type: 'err', text: 'Gagal menyimpan pembaruan biodata.' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  if (!teacher) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
        <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Data Guru Tidak Ditemukan</h2>
        <p className="text-xs text-slate-500">
          Akun Anda tidak terhubung ke master data guru. Hubungi Super Admin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-950 text-white p-6 rounded-3xl shadow-lg border border-emerald-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div
            className={`w-16 h-16 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 mt-0.5 ${
              hasUploadedPhoto(teacher.photoUrl)
                ? 'bg-white/15 border border-white/25'
                : 'bg-white/10 border border-dashed border-white/30'
            }`}
          >
            {hasUploadedPhoto(teacher.photoUrl) ? (
              <img
                src={teacher.photoUrl}
                alt={teacher.name}
                className="w-full h-full object-cover"
              />
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-amber-300">
              <Briefcase className="w-3.5 h-3.5" />
              <span>Portal Guru Terpadu · Login No Badge</span>
            </div>
            <h2 className="text-2xl font-black tracking-tight">{teacher.name}</h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-100">
            <span className="font-mono bg-white/15 px-2.5 py-0.5 rounded-md font-bold">
              No Badge: {teacher.badgeNumber}
            </span>
            {teacher.nip && (
              <span className="font-mono bg-white/10 px-2.5 py-0.5 rounded-md">
                NIP: {teacher.nip}
              </span>
            )}
            <span className="bg-white/10 px-2.5 py-0.5 rounded-md">
              {teacher.position || 'Guru Mapel'}
            </span>
            {teacher.assignedClassId && (
              <span className="bg-amber-400/20 border border-amber-300/40 text-amber-200 px-2.5 py-0.5 rounded-md font-bold">
                Wali Kelas {teacher.assignedClassId}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-emerald-200 font-semibold mr-1">
              Mapel Pilihan Admin:
            </span>
            {mySubjects.length > 0 ? (
              mySubjects.map((sub) => (
                <span
                  key={sub}
                  className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[11px] font-bold"
                >
                  {sub}
                </span>
              ))
            ) : (
              <span className="text-[11px] italic text-amber-200">
                Belum ditetapkan oleh Admin
              </span>
            )}
          </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPresensiMapel && (
            <button
              type="button"
              onClick={onOpenPresensiMapel}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-sm cursor-pointer transition"
            >
              <BookMarked className="w-4 h-4" />
              <span>Presensi Mapel</span>
            </button>
          )}
          {onOpenRekapMapel && (
            <button
              type="button"
              onClick={onOpenRekapMapel}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs cursor-pointer transition"
            >
              <Table2 className="w-4 h-4 text-amber-300" />
              <span>Rekap Mapel</span>
            </button>
          )}
          {isApprovedAdmin && onOpenAdminDashboard && (
            <button
              type="button"
              onClick={onOpenAdminDashboard}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs shadow-sm cursor-pointer transition"
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Buka Menu Admin</span>
            </button>
          )}
        </div>
      </div>

      {/* Unified Account + Badge QR/Barcode + Subject Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Kartu Digital No Badge (QR + Barcode) */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col items-center text-center space-y-3">
          <div className="w-full flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
              Kartu No Badge Guru
            </span>
            <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
              {teacher.badgeNumber}
            </span>
          </div>
          <QrCodeView value={teacher.badgeNumber} size={135} />
          <div className="w-full pt-1">
            <BarcodeView value={teacher.badgeNumber} height={36} barWidth={1.3} displayValue />
          </div>
          <p className="text-[11px] text-slate-500">
            Gunakan <b>{teacher.badgeNumber}</b> sebagai ID login portal guru &amp; admin terpadu.
          </p>
        </div>

        {/* Card 2: Status Akun Terpadu Guru <-> Admin */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <div
              className={`p-2 rounded-xl text-white ${
                isApprovedAdmin
                  ? 'bg-indigo-700'
                  : isPendingAdmin
                  ? 'bg-amber-500'
                  : 'bg-emerald-700'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Status Akun Terpadu (Guru &amp; Admin)
              </h3>
              <p className="text-[11px] text-slate-500">
                Satu akun No Badge dengan menu Guru &amp; Admin terpisah
              </p>
            </div>
          </div>

          {isApprovedAdmin ? (
            <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2">
              <p className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-indigo-600" />
                <span>Status Admin Disetujui (ACC Super Admin)</span>
              </p>
              <p className="text-[11px] text-indigo-800 leading-relaxed">
                Akun No Badge Anda memiliki akses <b>Menu Guru</b> (Presensi &amp; Rekap Mapel) sekaligus <b>Menu Admin</b> yang dapat dialihkan kapan saja di sidebar kiri.
              </p>
            </div>
          ) : isPendingAdmin ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-600" />
                <span>Pengajuan Admin Menunggu ACC Super Admin</span>
              </p>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Sambil menunggu persetujuan Super Admin, seluruh fitur <b>Menu Guru</b> tetap dapat digunakan secara normal.
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <p className="text-xs font-semibold text-slate-700 leading-relaxed">
                Saat ini akun Anda aktif pada <b>Menu Guru</b>. Jika Anda bertugas sebagai pengelola sekolah/Wali Kelas, ajukan aktivasi Menu Admin pada akun yang sama.
              </p>
              <button
                type="button"
                disabled={isRequestingAdmin}
                onClick={async () => {
                  setIsRequestingAdmin(true);
                  try {
                    await onRequestAdminAccess(teacher.id);
                  } finally {
                    setIsRequestingAdmin(false);
                  }
                }}
                className="w-full py-2 px-3 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer transition flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {isRequestingAdmin ? 'Mengirim Pengajuan...' : 'Ajukan Menjadi Admin'}
                </span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Mapel Diampu</p>
              <p className="text-xl font-black text-emerald-950 mt-0.5">{mySubjects.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <p className="text-[10px] font-bold text-amber-700 uppercase">Rekam Presensi</p>
              <p className="text-xl font-black text-amber-950 mt-0.5">{mySubjectRecordsCount}</p>
            </div>
          </div>
        </div>

        {/* Card 3: Ganti Kata Sandi */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-slate-900 text-amber-300">
              <Key className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Keamanan Kata Sandi</h3>
              <p className="text-[11px] text-slate-500">
                {teacherAccount?.isCustomPassword
                  ? 'Menggunakan kata sandi kustom'
                  : `Sandi bawaan = No Badge (${teacher.badgeNumber})`}
              </p>
            </div>
          </div>

          {pwMsg && (
            <div
              className={`p-2.5 rounded-xl text-xs font-semibold flex items-start gap-1.5 ${
                pwMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {pwMsg.type === 'ok' ? (
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{pwMsg.text}</span>
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} className="space-y-2.5 text-xs">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Kata sandi saat ini..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kata sandi baru (min. 4 karakter)..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ulangi kata sandi baru..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono"
            />
            <button
              type="submit"
              disabled={isSavingPw}
              className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold rounded-xl cursor-pointer transition"
            >
              {isSavingPw ? 'Menyimpan...' : 'Perbarui Kata Sandi'}
            </button>
          </form>
        </div>
      </div>

      {/* Foto Profil Guru (Sesuai Izin Admin) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-extrabold text-slate-900">Foto Profil Guru</h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            {!editableSet.has('photoUrl') && <Lock className="w-3 h-3 text-amber-600" />}
            {editableSet.has('photoUrl')
              ? hasUploadedPhoto(teacher.photoUrl)
                ? 'Foto terpasang (Upload diizinkan)'
                : 'Belum ada foto (Upload diizinkan)'
              : 'Upload foto dikunci Admin'}
          </span>
        </div>

        {photoMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              photoMsg.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{photoMsg.text}</span>
          </div>
        )}

        {editableSet.has('photoUrl') ? (
          <ProfilePhotoControl
            photoUrl={teacher.photoUrl}
            alt={teacher.name}
            helperText="Unggah atau ganti foto profil Anda sendiri (JPG/PNG/WEBP). Jika belum diunggah, tampilan foto dibiarkan kosong."
            onChangePhoto={async (nextPhotoUrl) => {
              setPhotoMsg(null);
              try {
                await onUpdateOwnProfile(teacher.id, { photoUrl: nextPhotoUrl });
                setPhotoMsg({
                  type: 'ok',
                  text: nextPhotoUrl
                    ? 'Foto profil guru berhasil disimpan.'
                    : 'Foto profil guru berhasil dihapus.',
                });
              } catch (err) {
                setPhotoMsg({
                  type: 'err',
                  text: err instanceof Error ? err.message : 'Gagal memperbarui foto profil guru.',
                });
              }
            }}
          />
        ) : (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-slate-200/70 border border-slate-300 flex items-center justify-center shrink-0">
              {hasUploadedPhoto(teacher.photoUrl) ? (
                <img
                  src={teacher.photoUrl}
                  alt={teacher.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Camera className="w-6 h-6 text-slate-400" />
              )}
            </div>
            <div className="space-y-1 text-xs">
              <p className="font-bold text-slate-800 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Upload Foto Profil Belum Diizinkan Admin</span>
              </p>
              <p className="text-[11px] text-slate-500">
                Saat ini guru belum diizinkan mengunggah atau mengubah foto profil sendiri. Hubungi Super Admin untuk mengaktifkan izin &ldquo;Upload Foto Profil&rdquo; di menu Data Guru.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Biodata Pribadi Guru */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-emerald-700" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Biodata Guru &amp; Penugasan
              </h3>
              <p className="text-[11px] text-slate-500">
                {editableTextFields.length > 0
                  ? `Kolom yang diizinkan diubah: ${editableTextFields
                      .map((f) => FIELD_LABELS[f])
                      .join(', ')}`
                  : 'Pengubahan biodata dikunci oleh Super Admin. Hubungi admin untuk perubahan data.'}
              </p>
            </div>
          </div>
          {editableTextFields.length === 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold">
              <Lock className="w-3.5 h-3.5" />
              Terkunci Admin
            </span>
          )}
        </div>

        {profileMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              profileMsg.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{profileMsg.text}</span>
          </div>
        )}

        <form onSubmit={handleProfileSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-600 mb-1">No Badge (Terkunci)</label>
            <input
              type="text"
              disabled
              value={teacher.badgeNumber}
              className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl font-mono text-slate-500"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Nama Lengkap</label>
            <input
              type="text"
              disabled={!editableSet.has('name')}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl font-semibold text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">NIP / NIY</label>
            <input
              type="text"
              disabled={!editableSet.has('nip')}
              value={formNip}
              onChange={(e) => setFormNip(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl font-mono text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Jenis Kelamin</label>
            <select
              disabled={!editableSet.has('gender')}
              value={formGender}
              onChange={(e) => setFormGender(e.target.value as 'L' | 'P')}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl font-semibold text-slate-800"
            >
              <option value="L">Laki-laki (Ustadz)</option>
              <option value="P">Perempuan (Ustadzah)</option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">
              Mata Pelajaran Diampu
            </label>
            <input
              type="text"
              disabled={!editableSet.has('subjects')}
              value={formSubjectsText}
              onChange={(e) => setFormSubjectsText(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl font-semibold text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Jabatan / Tugas</label>
            <input
              type="text"
              disabled={!editableSet.has('position')}
              value={formPosition}
              onChange={(e) => setFormPosition(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">No. HP / WhatsApp</label>
            <input
              type="text"
              disabled={!editableSet.has('phone')}
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl font-mono text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Email</label>
            <input
              type="email"
              disabled={!editableSet.has('email')}
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl text-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Alamat Rumah</label>
            <input
              type="text"
              disabled={!editableSet.has('address')}
              value={formAddress}
              onChange={(e) => setFormAddress(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 disabled:bg-slate-100 border border-slate-200 rounded-xl text-slate-800"
            />
          </div>

          {editableTextFields.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-1">
              <button
                type="submit"
                disabled={isSavingProfile}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold rounded-xl cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingProfile ? 'Menyimpan...' : 'Simpan Perubahan Biodata'}</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
