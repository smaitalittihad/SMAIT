import { StudentAccountRecord, StudentPortalConfig, User } from '../types';

export interface AdminMenuOption {
  id: string;
  label: string;
  description: string;
}

export const STUDENT_MENU_OPTIONS: AdminMenuOption[] = [
  {
    id: 'dashboard_siswa',
    label: 'Dashboard Siswa',
    description: 'Ringkasan kehadiran pribadi, biodata, ganti password, dan pengumuman.',
  },
  {
    id: 'ujian',
    label: 'Ujian Online Siswa',
    description: 'Akses daftar ujian, token ujian, pengerjaan soal, dan hasil ujian.',
  },
  {
    id: 'ranking_semester',
    label: 'Cek Ranking Semester',
    description: 'Lihat peringkat kelas dan peringkat angkatan Ujian Semester.',
  },
];

export const DEFAULT_STUDENT_MENUS: string[] = STUDENT_MENU_OPTIONS.map((m) => m.id);

/**
 * Menu yang dapat diceklis/diubah kapanpun oleh Super Admin untuk Admin Biasa (Guru / Staf TU / Walas).
 * Menu Pengelolaan Siswa ('siswa'), Sinkronisasi API Pusat ('sync'), dan Pengaturan & Kelola Admin ('akses')
 * selalu dikunci khusus untuk Super Admin.
 */
export const TOGGLEABLE_ADMIN_MENUS: AdminMenuOption[] = [
  {
    id: 'walas',
    label: 'Menu Wali Kelas (Walas)',
    description: 'Pantau & kelola presensi khusus kelas binaan wali kelas.',
  },
  {
    id: 'dashboard',
    label: 'Dashboard & Monitoring',
    description: 'Pantau ringkasan kehadiran harian dan monitoring rombel.',
  },
  {
    id: 'scanner',
    label: 'Pindai QR Code',
    description: 'Scan kartu QR siswa per sesi.',
  },
  {
    id: 'presensi',
    label: 'Presensi Harian',
    description: 'Lihat tabel daftar kehadiran harian.',
  },
  {
    id: 'rekap',
    label: 'Rekap Bulanan (PDF/XLS)',
    description: 'Lihat & unduh laporan rekap bulanan.',
  },
  {
    id: 'organisasi',
    label: 'Absensi Organisasi (OSIS)',
    description: 'Kelola anggota pilihan & absensi organisasi sekolah.',
  },
  {
    id: 'izin_sakit_alpa',
    label: 'Input Izin / Sakit / Alpa',
    description: 'Catat siswa berhalangan hadir per kelas.',
  },
  {
    id: 'notifikasi',
    label: 'Notifikasi Orang Tua',
    description: 'Kirim pemberitahuan WhatsApp kepada wali siswa.',
  },
  {
    id: 'drive',
    label: 'Arsip Google Drive',
    description: 'Simpan laporan presensi ke Google Drive.',
  },
  {
    id: 'kategori',
    label: 'Kategori & Jadwal Sesi',
    description: 'Lihat & kelola jadwal sesi presensi.',
  },
  {
    id: 'pengumuman',
    label: 'Pengumuman & Catatan Bersama',
    description: 'Buat, sematkan, dan pantau pengumuman serta catatan piket bersama.',
  },
  {
    id: 'student_admin',
    label: 'Pengaturan Akun Siswa',
    description: 'Pantau siswa online, ubah password siswa, dan atur akses & menu siswa.',
  },
  {
    id: 'student_announcements',
    label: 'Pengumuman Dashboard Siswa',
    description: 'Atur pengumuman umum & nilai/pesan pribadi per siswa (termasuk import Excel).',
  },
  {
    id: 'kelas',
    label: 'Kelola Kelas & Wali Kelas',
    description: 'Tambah, edit kelas, serta atur atau ubah wali kelas binaan.',
  },
  {
    id: 'ujian',
    label: 'Daftar Jadwal Ujian (Lihat & Token)',
    description: 'Lihat daftar ujian mapel ampu & kontrol token (tambah/edit/hapus ujian khusus Super Admin).',
  },
  {
    id: 'ujian_soal',
    label: 'Guru & Bank Soal (Mapel)',
    description: 'Tambah soal (PG/BS/Isian/Esai) per mapel ampu sesuai penugasan Super Admin.',
  },
  {
    id: 'ujian_pantau',
    label: 'Pemantauan Ujian & Rekap Hasil Jawaban',
    description:
      'Pantau siswa login, kecurangan real-time, skor langsung, serta rekap hasil jawaban sesuai mapel yang diampu.',
  },
  {
    id: 'ranking_semester',
    label: 'Cek & Input Ranking Semester',
    description: 'Lihat dan input peringkat kelas serta peringkat angkatan Ujian Semester.',
  },
  {
    id: 'database',
    label: 'Database & Upload Bersama',
    description: 'Akses upload bersama & cadangan Excel.',
  },
];

export const DEFAULT_REGULAR_ADMIN_MENUS: string[] = [
  'dashboard',
  'scanner',
  'presensi',
  'rekap',
  'ujian_soal',
  'ujian_pantau',
];

export const DEFAULT_WALAS_MENUS: string[] = [
  'walas',
  'ranking_semester',
  'dashboard',
  'rekap',
  'ujian_soal',
  'ujian_pantau',
];

export const SUPER_ADMIN_ONLY_MENUS = new Set<string>([
  'siswa',
  'sync',
  'akses',
  'pengaturan_ujian',
]);

export function getUserAllowedMenus(
  user: User | null | undefined,
  studentPortalConfig?: StudentPortalConfig | null,
  studentAccount?: StudentAccountRecord | null
): Set<string> {
  if (!user) return new Set();

  if (user.role === 'siswa') {
    const allowedSet = new Set(DEFAULT_STUDENT_MENUS);
    if (Array.isArray(studentAccount?.allowedMenus)) {
      return new Set(studentAccount.allowedMenus.filter((id) => allowedSet.has(id)));
    }
    if (Array.isArray(studentPortalConfig?.allowedStudentMenus)) {
      return new Set(
        studentPortalConfig.allowedStudentMenus.filter((id) => allowedSet.has(id))
      );
    }
    return new Set(DEFAULT_STUDENT_MENUS);
  }

  if (user.role === 'super_admin') {
    return new Set([
      ...TOGGLEABLE_ADMIN_MENUS.map((m) => m.id),
      'pengaturan_ujian',
      'siswa',
      'sync',
      'akses',
    ]);
  }

  const defaultForRole =
    user.role === 'walas' ? DEFAULT_WALAS_MENUS : DEFAULT_REGULAR_ADMIN_MENUS;

  if (Array.isArray(user.allowedMenus)) {
    const configured = user.allowedMenus.filter(
      (id) => !SUPER_ADMIN_ONLY_MENUS.has(id) && id !== 'dashboard_siswa'
    );
    return new Set(configured);
  }

  return new Set(defaultForRole);
}
