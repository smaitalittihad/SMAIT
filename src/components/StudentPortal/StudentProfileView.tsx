import React, { useState, useMemo, useEffect } from 'react';
import {
  Student,
  StudentAccountRecord,
  StudentEditableField,
  StudentPortalConfig,
} from '../../types';
import { hashPassword } from '../../services/crypto';
import { hasUploadedPhoto } from '../../utils/imageUtils';
import { ProfilePhotoControl } from '../common/ProfilePhotoControl';
import {
  UserCog,
  Key,
  Lock,
  Save,
  CheckCircle,
  AlertCircle,
  Clock,
  Camera,
} from 'lucide-react';

interface StudentProfileViewProps {
  student: Student | null;
  studentAccount?: StudentAccountRecord;
  portalConfig: StudentPortalConfig;
  availableClasses?: string[];
  onChangePassword: (studentId: string, newPasswordHash: string) => Promise<void>;
  onUpdateOwnProfile: (studentId: string, updates: Partial<Student>) => Promise<void>;
}

const EDITABLE_FIELD_LABELS: Record<StudentEditableField, string> = {
  name: 'Nama Lengkap',
  nis: 'NIS (Username Login)',
  classId: 'Kelas',
  nisn: 'NISN',
  gender: 'Jenis Kelamin (L/P)',
  parentName: 'Nama Orang Tua / Wali',
  parentPhone: 'No. WhatsApp Wali',
  address: 'Alamat Rumah',
  photoUrl: 'Foto Profil',
};

export function StudentProfileView({
  student,
  studentAccount,
  portalConfig,
  availableClasses = [],
  onChangePassword,
  onUpdateOwnProfile,
}: StudentProfileViewProps) {
  // Password form
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwFeedback, setPwFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSavingPw, setIsSavingPw] = useState(false);

  // Editable profile state (strictly limited to admin-enabled fields)
  const allowedFields = useMemo(
    () => new Set<StudentEditableField>(portalConfig.editableFields || []),
    [portalConfig.editableFields]
  );
  const allowedTextFieldsCount = useMemo(
    () => Array.from(allowedFields).filter((f) => f !== 'photoUrl').length,
    [allowedFields]
  );

  const classOptions = useMemo(() => {
    const set = new Set<string>(availableClasses.filter(Boolean));
    if (student?.classId) set.add(student.classId);
    return Array.from(set).sort();
  }, [availableClasses, student?.classId]);

  const [profileForm, setProfileForm] = useState({
    name: student?.name || '',
    nis: student?.nis || '',
    classId: student?.classId || '',
    nisn: student?.nisn || '',
    gender: (student?.gender || 'L') as 'L' | 'P',
    parentName: student?.parentName || '',
    parentPhone: student?.parentPhone || '',
    address: student?.address || '',
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [photoFeedback, setPhotoFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (student) {
      setProfileForm({
        name: student.name || '',
        nis: student.nis || '',
        classId: student.classId || '',
        nisn: student.nisn || '',
        gender: student.gender || 'L',
        parentName: student.parentName || '',
        parentPhone: student.parentPhone || '',
        address: student.address || '',
      });
    }
  }, [student]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    setPwFeedback(null);

    if (!newPassword.trim() || newPassword.trim().length < 4) {
      setPwFeedback({ type: 'err', text: 'Kata sandi baru minimal 4 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ type: 'err', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }

    setIsSavingPw(true);
    try {
      const hasCustom = Boolean(studentAccount?.isCustomPassword && studentAccount?.passwordHash);
      if (hasCustom) {
        const enteredOldHash = await hashPassword(oldPassword);
        if (enteredOldHash !== studentAccount?.passwordHash) {
          setPwFeedback({ type: 'err', text: 'Kata sandi lama tidak sesuai.' });
          setIsSavingPw(false);
          return;
        }
      } else if (oldPassword.trim() !== student.nis.trim()) {
        setPwFeedback({
          type: 'err',
          text: 'Kata sandi awal default adalah NIS Anda.',
        });
        setIsSavingPw(false);
        return;
      }

      const nextHash = await hashPassword(newPassword.trim());
      await onChangePassword(student.id, nextHash);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwFeedback({
        type: 'ok',
        text: 'Password berhasil diperbarui. Gunakan password baru pada login berikutnya.',
      });
    } catch {
      setPwFeedback({ type: 'err', text: 'Gagal menyimpan password baru.' });
    } finally {
      setIsSavingPw(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student || allowedTextFieldsCount === 0) return;
    setProfileFeedback(null);
    setIsSavingProfile(true);

    try {
      const updates: Partial<Student> = {};
      if (allowedFields.has('name')) {
        const trimmedName = profileForm.name.trim();
        if (!trimmedName) {
          setProfileFeedback({ type: 'err', text: 'Nama lengkap tidak boleh kosong.' });
          setIsSavingProfile(false);
          return;
        }
        updates.name = trimmedName;
      }
      if (allowedFields.has('nis')) {
        const trimmedNis = profileForm.nis.trim();
        if (!trimmedNis) {
          setProfileFeedback({ type: 'err', text: 'NIS tidak boleh kosong.' });
          setIsSavingProfile(false);
          return;
        }
        updates.nis = trimmedNis;
      }
      if (allowedFields.has('classId')) {
        const trimmedClass = profileForm.classId.trim();
        if (!trimmedClass) {
          setProfileFeedback({ type: 'err', text: 'Kelas tidak boleh kosong.' });
          setIsSavingProfile(false);
          return;
        }
        updates.classId = trimmedClass;
      }
      if (allowedFields.has('nisn')) updates.nisn = profileForm.nisn.trim();
      if (allowedFields.has('gender')) updates.gender = profileForm.gender;
      if (allowedFields.has('parentName')) updates.parentName = profileForm.parentName.trim();
      if (allowedFields.has('parentPhone')) updates.parentPhone = profileForm.parentPhone.trim();
      if (allowedFields.has('address')) updates.address = profileForm.address.trim();

      await onUpdateOwnProfile(student.id, updates);
      setProfileFeedback({
        type: 'ok',
        text: 'Perubahan data profil Anda berhasil disimpan.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan perubahan data.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  if (!student) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
        <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Data Siswa Tidak Ditemukan</h2>
        <p className="text-xs text-slate-500">
          Akun Anda belum terhubung ke data siswa aktif.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950 text-white p-5 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className={`w-14 h-14 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 ${
              hasUploadedPhoto(student.photoUrl)
                ? 'bg-white/15 border border-white/25'
                : 'bg-white/10 border border-dashed border-white/30'
            }`}
          >
            {hasUploadedPhoto(student.photoUrl) ? (
              <img
                src={student.photoUrl}
                alt={student.name}
                className="w-full h-full object-cover"
              />
            ) : null}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
                Profil &amp; Akun Siswa
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/15 text-emerald-100 text-[11px] font-bold">
                Kelas {student.classId}
              </span>
            </div>
            <h2 className="text-xl font-black mt-1">{student.name}</h2>
            <p className="text-xs text-emerald-200 font-mono">
              NIS: {student.nis} · NISN: {student.nisn || '-'}
            </p>
          </div>
        </div>

        <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-2.5 text-xs flex items-center gap-2 shrink-0">
          <Lock className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-emerald-100 font-semibold">
            {allowedFields.size > 0
              ? `${allowedFields.size} kolom profil diizinkan diubah`
              : 'Kolom profil dikunci Admin'}
          </span>
        </div>
      </div>

      {/* Photo Upload Card (controlled by Admin permission) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">Foto Profil Siswa</h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            {!allowedFields.has('photoUrl') && <Lock className="w-3 h-3 text-amber-600" />}
            {allowedFields.has('photoUrl')
              ? hasUploadedPhoto(student.photoUrl)
                ? 'Foto terpasang (Upload diizinkan)'
                : 'Belum ada foto (Upload diizinkan)'
              : 'Upload foto dikunci Admin'}
          </span>
        </div>

        {photoFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              photoFeedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{photoFeedback.text}</span>
          </div>
        )}

        {allowedFields.has('photoUrl') ? (
          <ProfilePhotoControl
            photoUrl={student.photoUrl}
            alt={student.name}
            helperText="Unggah foto profil Anda sendiri (JPG/PNG/WEBP). Jika belum diunggah, tampilan foto dibiarkan kosong."
            onChangePhoto={async (nextPhotoUrl) => {
              setPhotoFeedback(null);
              try {
                await onUpdateOwnProfile(student.id, { photoUrl: nextPhotoUrl });
                setPhotoFeedback({
                  type: 'ok',
                  text: nextPhotoUrl
                    ? 'Foto profil Anda berhasil disimpan.'
                    : 'Foto profil Anda berhasil dihapus.',
                });
              } catch (err) {
                setPhotoFeedback({
                  type: 'err',
                  text: err instanceof Error ? err.message : 'Gagal memperbarui foto profil.',
                });
              }
            }}
          />
        ) : (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-slate-200/70 border border-slate-300 flex items-center justify-center shrink-0">
              {hasUploadedPhoto(student.photoUrl) ? (
                <img
                  src={student.photoUrl}
                  alt={student.name}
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
                Saat ini siswa tidak dapat mengunggah atau mengubah foto profil sendiri. Hubungi Admin untuk mengaktifkan izin &ldquo;Upload Foto Profil&rdquo; pada pengaturan Akun Siswa.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Main Grid: Edit Profile + Change Password */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Editable Profile Card */}
        <form
          onSubmit={handleProfileSave}
          className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCog className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-slate-900">Edit Data Profil Siswa</h3>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Lock className="w-3 h-3" />
              {allowedTextFieldsCount > 0
                ? `${allowedTextFieldsCount} kolom aktif`
                : 'Terkunci oleh Admin'}
            </span>
          </div>

          {profileFeedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                profileFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{profileFeedback.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.nis}
                {!allowedFields.has('nis') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.nis}
                disabled={!allowedFields.has('nis')}
                onChange={(e) => setProfileForm({ ...profileForm, nis: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl font-mono ${
                  allowedFields.has('nis')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.classId}
                {!allowedFields.has('classId') && ' (Terkunci)'}
              </label>
              {allowedFields.has('classId') && classOptions.length > 0 ? (
                <select
                  value={profileForm.classId}
                  onChange={(e) => setProfileForm({ ...profileForm, classId: e.target.value })}
                  className="w-full px-3 py-2 border rounded-xl font-bold bg-white border-emerald-300 text-slate-900"
                >
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={profileForm.classId}
                  disabled={!allowedFields.has('classId')}
                  onChange={(e) => setProfileForm({ ...profileForm, classId: e.target.value })}
                  className={`w-full px-3 py-2 border rounded-xl font-bold ${
                    allowedFields.has('classId')
                      ? 'bg-white border-emerald-300 text-slate-900'
                      : 'bg-slate-100 border-slate-200 text-slate-500'
                  }`}
                />
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.name}
                {!allowedFields.has('name') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.name}
                disabled={!allowedFields.has('name')}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl ${
                  allowedFields.has('name')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.nisn}
                {!allowedFields.has('nisn') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.nisn}
                disabled={!allowedFields.has('nisn')}
                onChange={(e) => setProfileForm({ ...profileForm, nisn: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl font-mono ${
                  allowedFields.has('nisn')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.gender}
                {!allowedFields.has('gender') && ' (Terkunci)'}
              </label>
              <select
                value={profileForm.gender}
                disabled={!allowedFields.has('gender')}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, gender: e.target.value as 'L' | 'P' })
                }
                className={`w-full px-3 py-2 border rounded-xl ${
                  allowedFields.has('gender')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              >
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.parentName}
                {!allowedFields.has('parentName') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.parentName}
                disabled={!allowedFields.has('parentName')}
                onChange={(e) => setProfileForm({ ...profileForm, parentName: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl ${
                  allowedFields.has('parentName')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.parentPhone}
                {!allowedFields.has('parentPhone') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.parentPhone}
                disabled={!allowedFields.has('parentPhone')}
                onChange={(e) => setProfileForm({ ...profileForm, parentPhone: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl font-mono ${
                  allowedFields.has('parentPhone')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {EDITABLE_FIELD_LABELS.address}
                {!allowedFields.has('address') && ' (Terkunci)'}
              </label>
              <input
                type="text"
                value={profileForm.address}
                disabled={!allowedFields.has('address')}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className={`w-full px-3 py-2 border rounded-xl ${
                  allowedFields.has('address')
                    ? 'bg-white border-emerald-300 text-slate-900'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              />
            </div>
          </div>

          {allowedTextFieldsCount > 0 && (
            <button
              type="submit"
              disabled={isSavingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingProfile ? 'Menyimpan...' : 'Simpan Perubahan Profil'}</span>
            </button>
          )}
        </form>

        {/* Change Password Card */}
        <form
          onSubmit={handlePasswordSubmit}
          className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-slate-900">Ubah Password Akun Siswa</h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {studentAccount?.isCustomPassword ? 'Password Kustom Aktif' : 'Password Awal: NIS'}
            </span>
          </div>

          {pwFeedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                pwFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{pwFeedback.text}</span>
            </div>
          )}

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Password Saat Ini {!studentAccount?.isCustomPassword && '(Default = NIS Anda)'}
              </label>
              <input
                type="password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder={studentAccount?.isCustomPassword ? 'Masukkan password lama' : student.nis}
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Password Baru</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 4 karakter..."
                minLength={4}
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Ulangi Password Baru</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ketik ulang password baru..."
                minLength={4}
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingPw}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            <Key className="w-3.5 h-3.5 text-amber-400" />
            <span>{isSavingPw ? 'Menyimpan...' : 'Simpan Password Baru'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
