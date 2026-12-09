import React, { useState, useEffect, useMemo } from 'react';
import { Student } from '../../types';
import { ProfilePhotoControl } from '../common/ProfilePhotoControl';
import { X, UserPlus, Save, GraduationCap } from 'lucide-react';

interface StudentFormModalProps {
  student?: Student | null;
  classes: string[];
  onSave: (data: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'> & { id?: string }) => void;
  onClose: () => void;
}

export function StudentFormModal({ student, classes, onSave, onClose }: StudentFormModalProps) {
  const [formData, setFormData] = useState({
    nis: student?.nis || '',
    nisn: student?.nisn || '',
    name: student?.name || '',
    gender: (student?.gender || 'L') as 'L' | 'P',
    classId: student?.classId || classes[0] || 'X 1',
    parentName: student?.parentName || '',
    parentPhone: student?.parentPhone || '',
    address: student?.address || '',
    photoUrl: student?.photoUrl || '',
    status: (student?.status || 'aktif') as Student['status'],
    graduationYear: student?.graduationYear || String(new Date().getFullYear()),
    graduationNote: student?.graduationNote || '',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (student) {
      setFormData({
        nis: student.nis,
        nisn: student.nisn,
        name: student.name,
        gender: student.gender,
        classId: student.classId,
        parentName: student.parentName,
        parentPhone: student.parentPhone,
        address: student.address || '',
        photoUrl: student.photoUrl || '',
        status: student.status,
        graduationYear: student.graduationYear || String(new Date().getFullYear()),
        graduationNote: student.graduationNote || '',
      });
    }
  }, [student]);

  const classOptions = useMemo(() => {
    const set = new Set(classes.filter(Boolean));
    if (formData.classId) set.add(formData.classId);
    if (set.size === 0) set.add('XII 1');
    return Array.from(set).sort();
  }, [classes, formData.classId]);

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.nis.trim()) newErrors.nis = 'NIS wajib diisi';
    if (!formData.nisn.trim()) newErrors.nisn = 'NISN wajib diisi';
    if (!formData.name.trim()) newErrors.name = 'Nama lengkap siswa wajib diisi';
    if (!formData.parentPhone.trim()) newErrors.parentPhone = 'Nomor WhatsApp wali wajib diisi';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const isLulus = formData.status === 'lulus';
    onSave({
      ...(student ? { id: student.id } : {}),
      nis: formData.nis.trim(),
      nisn: formData.nisn.trim(),
      name: formData.name.trim(),
      gender: formData.gender,
      classId: formData.classId,
      parentName: formData.parentName.trim(),
      parentPhone: formData.parentPhone.trim(),
      address: formData.address.trim(),
      photoUrl: formData.photoUrl,
      status: formData.status,
      graduationYear: isLulus
        ? formData.graduationYear.trim() || String(new Date().getFullYear())
        : undefined,
      graduationNote: isLulus
        ? formData.graduationNote.trim() ||
          `Lulus Tahun ${formData.graduationYear.trim() || new Date().getFullYear()}`
        : undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-800 text-lg">
              {student ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Foto Profil Siswa (Opsional)
            </label>
            <ProfilePhotoControl
              compact
              photoUrl={formData.photoUrl}
              alt={formData.name || 'Foto Siswa'}
              helperText="Kosongkan jika belum ada foto. Bisa diisi atau diubah oleh siswa maupun admin."
              onChangePhoto={(nextUrl) =>
                setFormData((prev) => ({ ...prev, photoUrl: nextUrl }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NIS (Nomor Induk Siswa) *
              </label>
              <input
                type="text"
                value={formData.nis}
                onChange={(e) => setFormData({ ...formData, nis: e.target.value })}
                placeholder="Contoh: 20241015"
                className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  errors.nis ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {errors.nis && <p className="text-[11px] text-rose-500 mt-1">{errors.nis}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NISN Nasional *
              </label>
              <input
                type="text"
                value={formData.nisn}
                onChange={(e) => setFormData({ ...formData, nisn: e.target.value })}
                placeholder="Contoh: 0081234580"
                className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  errors.nisn ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {errors.nisn && <p className="text-[11px] text-rose-500 mt-1">{errors.nisn}</p>}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Lengkap Siswa *
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Contoh: Muhammad Ihsan Pratama"
              className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                errors.name ? 'border-rose-400' : 'border-slate-200'
              }`}
            />
            {errors.name && <p className="text-[11px] text-rose-500 mt-1">{errors.name}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Rombongan Belajar (Kelas) *
              </label>
              <select
                value={formData.classId}
                onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis Kelamin *
              </label>
              <div className="flex gap-4 pt-1">
                <label className="flex items-center gap-1.5 text-xs text-slate-700 font-medium cursor-pointer">
                  <input
                    type="radio"
                    name="gender"
                    checked={formData.gender === 'L'}
                    onChange={() => setFormData({ ...formData, gender: 'L' })}
                    className="accent-emerald-600"
                  />
                  <span>Laki-laki (Ikhwan)</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 font-medium cursor-pointer">
                  <input
                    type="radio"
                    name="gender"
                    checked={formData.gender === 'P'}
                    onChange={() => setFormData({ ...formData, gender: 'P' })}
                    className="accent-emerald-600"
                  />
                  <span>Perempuan (Akhwat)</span>
                </label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Orang Tua / Wali
              </label>
              <input
                type="text"
                value={formData.parentName}
                onChange={(e) => setFormData({ ...formData, parentName: e.target.value })}
                placeholder="Contoh: H. Bambang S."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                No. WhatsApp Wali (Notifikasi) *
              </label>
              <input
                type="text"
                value={formData.parentPhone}
                onChange={(e) => setFormData({ ...formData, parentPhone: e.target.value })}
                placeholder="081234567890"
                className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  errors.parentPhone ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {errors.parentPhone && (
                <p className="text-[11px] text-rose-500 mt-1">{errors.parentPhone}</p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Alamat Domisili Siswa
            </label>
            <textarea
              rows={2}
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              placeholder="Contoh: Jl. Riau No. 45 Pekanbaru"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Status Siswa
            </label>
            <select
              value={formData.status}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  status: e.target.value as Student['status'],
                })
              }
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="aktif">Aktif Belajar</option>
              <option value="lulus">Lulus / Alumni</option>
              <option value="nonaktif">Non-aktif / Cuti</option>
              <option value="mutasi">Mutasi / Pindah Sekolah</option>
            </select>
          </div>

          {formData.status === 'lulus' && (
            <div className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-3">
              <div className="flex items-center gap-2 text-indigo-900 font-bold text-xs">
                <GraduationCap className="w-4 h-4 text-indigo-700" />
                <span>Keterangan Kelulusan Siswa</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                    Tahun / Angkatan Lulus
                  </label>
                  <input
                    type="text"
                    value={formData.graduationYear}
                    onChange={(e) =>
                      setFormData({ ...formData, graduationYear: e.target.value })
                    }
                    placeholder="Contoh: 2026"
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                    Keterangan Lulus
                  </label>
                  <input
                    type="text"
                    value={formData.graduationNote}
                    onChange={(e) =>
                      setFormData({ ...formData, graduationNote: e.target.value })
                    }
                    placeholder="Contoh: Lulus Angkatan 2026"
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-sm font-medium transition"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-95"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Data Siswa</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

