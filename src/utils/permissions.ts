import { User } from '../types';

export interface AdminMenuOption {
  id: string;
  label: string;
  description: string;
}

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
    description: 'Pantau siswa online, ubah password siswa, dan atur kolom profil yang dapat diubah siswa.',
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
    label: 'Ujian Online & Jadwal',
    description: 'Buat jadwal ujian, atur token, dan konfigurasi aturan anti-curang.',
  },
  {
    id: 'ujian_soal',
    label: 'Guru & Bank Soal (Mapel)',
    description: 'Tambah soal (PG/BS/Isian/Esai) per mapel ampu; Super Admin kelola mapel & guru.',
  },
  {
    id: 'ujian_pantau',
    label: 'Pemantauan Ujian & Skor Live',
    description: 'Pantau siswa login, pelanggaran/kecurangan real-time, dan skor langsung per kelas/anak/mapel.',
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
  'ujian',
  'ujian_soal',
  'ujian_pantau',
];

export const DEFAULT_WALAS_MENUS: string[] = [
  'walas',
  'dashboard',
  'rekap',
  'ujian',
  'ujian_soal',
  'ujian_pantau',
];

export const SUPER_ADMIN_ONLY_MENUS = new Set<string>(['siswa', 'sync', 'akses']);

export function getUserAllowedMenus(user: User | null | undefined): Set<string> {
  if (!user) return new Set();

  if (user.role === 'siswa') {
    return new Set(['dashboard_siswa', 'ujian']);
  }

  if (user.role === 'super_admin') {
    return new Set([
      ...TOGGLEABLE_ADMIN_MENUS.map((m) => m.id),
      'siswa',
      'sync',
      'akses',
    ]);
  }

  const defaultForRole =
    user.role === 'walas' ? DEFAULT_WALAS_MENUS : DEFAULT_REGULAR_ADMIN_MENUS;

  const configured = Array.isArray(user.allowedMenus)
    ? user.allowedMenus.filter((id) => !SUPER_ADMIN_ONLY_MENUS.has(id) && id !== 'dashboard_siswa')
    : defaultForRole;

  if (configured.length === 0) {
    return new Set(defaultForRole);
  }

  return new Set(configured);
}
