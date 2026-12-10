import {
  StudentAccountRecord,
  StudentPortalConfig,
  TeacherAccountRecord,
  TeacherPortalConfig,
  User,
} from '../types';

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
  {
    id: 'rekap_mapel',
    label: 'Rekap Presensi Mapel (Pribadi)',
    description:
      'Syarat centang Super Admin: siswa hanya melihat rekap individu setelah menekan nama mapel.',
  },
  {
    id: 'profil_siswa',
    label: 'Edit Profil & Password Siswa',
    description: 'Edit biodata pribadi siswa (sesuai izin Super Admin) dan ubah password akun.',
  },
  {
    id: 'remedial',
    label: 'Data Remedial & Pelanggaran (Per Mapel)',
    description: 'Lihat nilai remedial, batas nilai lulus, status, dan pelanggaran pribadi per mata pelajaran.',
  },
  {
    id: 'ujian_remedial',
    label: 'Ujian Remedial Siswa',
    description: 'Mengerjakan ujian remedial online (hanya aktif jika diaktifkan oleh Admin).',
  },
];

export const DEFAULT_STUDENT_MENUS: string[] = [
  'dashboard_siswa',
  'ujian',
  'ranking_semester',
  'profil_siswa',
  'remedial',
];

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
    id: 'mata_pelajaran',
    label: 'Kelola Mata Pelajaran',
    description: 'Tambah/edit mata pelajaran, pilih guru pengampu, dan tentukan kelas peserta mapel.',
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
    id: 'ujian_remedial',
    label: 'Ujian Remedial (Kelola, Auto-Soal & Pantau)',
    description: 'Kelola ujian remedial, sinkronkan soal otomatis dari mapel, aktifkan akses siswa, dan pantau hasil.',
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
  'ujian_remedial',
];

export const DEFAULT_WALAS_MENUS: string[] = [
  'walas',
  'ranking_semester',
  'dashboard',
  'rekap',
  'ujian_soal',
  'ujian_pantau',
  'ujian_remedial',
];

export const SUPER_ADMIN_ONLY_MENUS = new Set<string>([
  'siswa',
  'guru',
  'sync',
  'akses',
  'pengaturan_ujian',
]);

export const GURU_MENU_IDS = new Set<string>([
  'dashboard_guru',
  'presensi_mapel',
  'rekap_mapel',
  'remedial',
]);

export const GURU_MENU_OPTIONS: AdminMenuOption[] = [
  {
    id: 'dashboard_guru',
    label: 'Dashboard Guru (Profil & Badge)',
    description: 'Biodata pribadi guru, No Badge QR/Barcode, ubah password & ajukan status admin.',
  },
  {
    id: 'presensi_mapel',
    label: 'Presensi Mata Pelajaran',
    description: 'Scan QR/Barcode & input kehadiran siswa per mata pelajaran yang dipilihkan admin.',
  },
  {
    id: 'rekap_mapel',
    label: 'Rekap Presensi Mapel (PDF/XLS)',
    description: 'Rekapan lengkap bulanan 1-31, per-siswa & semester khusus mapel pilihan admin.',
  },
  {
    id: 'remedial',
    label: 'Data Remedial & Pelanggaran',
    description: 'Input nilai remedial & pelanggaran siswa per mapel (tulis langsung, Excel, atau JSON).',
  },
];

export const TEACHER_PORTAL_MENU_OPTIONS: AdminMenuOption[] = [
  ...GURU_MENU_OPTIONS,
  ...TOGGLEABLE_ADMIN_MENUS,
];

export const DEFAULT_TEACHER_GURU_MENUS: string[] = [
  'dashboard_guru',
  'presensi_mapel',
  'rekap_mapel',
  'remedial',
];

export const DEFAULT_TEACHER_PORTAL_MENUS: string[] = [
  ...DEFAULT_TEACHER_GURU_MENUS,
  'dashboard',
  'scanner',
  'presensi',
  'rekap',
  'pengumuman',
  'ujian_soal',
  'ujian_pantau',
  'ujian_remedial',
];

export function getUserAllowedMenus(
  user: User | null | undefined,
  studentPortalConfig?: StudentPortalConfig | null,
  studentAccount?: StudentAccountRecord | null,
  teacherPortalConfig?: TeacherPortalConfig | null,
  teacherAccount?: TeacherAccountRecord | null
): Set<string> {
  if (!user) return new Set();

  if (user.role === 'siswa') {
    const allowedSet = new Set(STUDENT_MENU_OPTIONS.map((m) => m.id));
    if (Array.isArray(studentAccount?.allowedMenus)) {
      const sSet = new Set(studentAccount.allowedMenus.filter((id) => allowedSet.has(id)));
      if (studentPortalConfig?.remedialMenuConfigured !== true) {
        sSet.add('remedial');
      }
      return sSet;
    }
    if (Array.isArray(studentPortalConfig?.allowedStudentMenus)) {
      const gSet = new Set(
        studentPortalConfig.allowedStudentMenus.filter((id) => allowedSet.has(id))
      );
      if (studentPortalConfig.remedialMenuConfigured !== true) {
        gSet.add('remedial');
      }
      return gSet;
    }
    return new Set(DEFAULT_STUDENT_MENUS);
  }

  if (user.role === 'super_admin') {
    return new Set([
      ...TOGGLEABLE_ADMIN_MENUS.map((m) => m.id),
      'presensi_mapel',
      'rekap_mapel',
      'remedial',
      'pengaturan_ujian',
      'siswa',
      'guru',
      'sync',
      'akses',
    ]);
  }

  // Unified Teacher + Admin account logged in via No Badge
  if (user.teacherId) {
    const isApprovedAdmin =
      user.isAdmin === true &&
      user.approvalStatus !== 'pending' &&
      user.approvalStatus !== 'rejected';

    // Always resolve teacher's dedicated Guru menus (configurable if explicitly restricted)
    const configuredPool = Array.isArray(teacherAccount?.allowedMenus)
      ? teacherAccount.allowedMenus
      : Array.isArray(teacherPortalConfig?.allowedTeacherMenus)
      ? teacherPortalConfig.allowedTeacherMenus
      : DEFAULT_TEACHER_PORTAL_MENUS;

    if (!isApprovedAdmin) {
      if (Array.isArray(teacherAccount?.allowedMenus)) {
        const guruMenus = teacherAccount.allowedMenus.filter(
          (id) => GURU_MENU_IDS.has(id) || id === 'ujian_soal' || id === 'ujian_remedial'
        );
        return new Set(
          guruMenus.length > 0
            ? guruMenus
            : [...DEFAULT_TEACHER_GURU_MENUS, 'ujian_soal', 'ujian_remedial']
        );
      }
      return new Set([...DEFAULT_TEACHER_GURU_MENUS, 'ujian_soal', 'ujian_remedial']);
    }

    const filtered = configuredPool.filter(
      (id) => !SUPER_ADMIN_ONLY_MENUS.has(id) && id !== 'dashboard_siswa'
    );
    const result = new Set(filtered);
    // Guarantee Guru menus remain accessible on the unified account unless removed explicitly in per-teacher config
    if (!Array.isArray(teacherAccount?.allowedMenus)) {
      DEFAULT_TEACHER_GURU_MENUS.forEach((gid) => result.add(gid));
      if (user.assignedClassId) {
        result.add('walas');
        result.add('ranking_semester');
      }
    }
    return result;
  }

  const defaultForRole =
    user.role === 'walas'
      ? DEFAULT_WALAS_MENUS
      : user.role === 'guru'
      ? [...DEFAULT_REGULAR_ADMIN_MENUS, 'remedial']
      : DEFAULT_REGULAR_ADMIN_MENUS;

  if (Array.isArray(user.allowedMenus)) {
    const configured = user.allowedMenus.filter(
      (id) => !SUPER_ADMIN_ONLY_MENUS.has(id) && id !== 'dashboard_siswa'
    );
    return new Set(configured);
  }

  return new Set(defaultForRole);
}

export interface SidebarMenuMeta {
  id: string;
  label: string;
  group: 'Guru' | 'Admin' | 'Super Admin' | 'Siswa';
}

export const ALL_SIDEBAR_MENU_META: SidebarMenuMeta[] = [
  { id: 'dashboard_siswa', label: 'Dashboard Siswa', group: 'Siswa' },
  { id: 'profil_siswa', label: 'Edit Profil Siswa', group: 'Siswa' },
  { id: 'dashboard_guru', label: 'Dashboard Guru', group: 'Guru' },
  { id: 'presensi_mapel', label: 'Presensi Mata Pelajaran', group: 'Guru' },
  { id: 'rekap_mapel', label: 'Rekap Presensi Mapel', group: 'Guru' },
  { id: 'remedial', label: 'Remedial & Pelanggaran', group: 'Guru' },
  { id: 'dashboard', label: 'Dashboard & Monitoring', group: 'Admin' },
  { id: 'walas', label: 'Menu Wali Kelas (Walas)', group: 'Admin' },
  { id: 'scanner', label: 'Pindai QR Code', group: 'Admin' },
  { id: 'presensi', label: 'Presensi Harian', group: 'Admin' },
  { id: 'organisasi', label: 'Absensi Organisasi (OSIS)', group: 'Admin' },
  { id: 'izin_sakit_alpa', label: 'Input Izin / Sakit / Alpa', group: 'Admin' },
  { id: 'rekap', label: 'Rekap Bulanan (PDF/XLS)', group: 'Admin' },
  { id: 'pengumuman', label: 'Pengumuman & Catatan', group: 'Admin' },
  { id: 'database', label: 'Database & Upload Bersama', group: 'Admin' },
  { id: 'siswa', label: 'Pengelolaan Siswa', group: 'Super Admin' },
  { id: 'guru', label: 'Kelola Guru', group: 'Super Admin' },
  { id: 'kelas', label: 'Kelola Kelas & Walas', group: 'Admin' },
  { id: 'mata_pelajaran', label: 'Mata Pelajaran', group: 'Admin' },
  { id: 'kategori', label: 'Kategori & Jadwal Sesi', group: 'Admin' },
  { id: 'notifikasi', label: 'Notifikasi Orang Tua', group: 'Admin' },
  { id: 'pengaturan_ujian', label: 'Pengaturan Ujian', group: 'Super Admin' },
  { id: 'ujian', label: 'Ujian & Pengawasan', group: 'Admin' },
  { id: 'ujian_soal', label: 'Guru & Bank Soal', group: 'Admin' },
  { id: 'ujian_pantau', label: 'Pemantauan Ujian', group: 'Admin' },
  { id: 'ujian_rekap', label: 'Rekap Hasil Jawaban', group: 'Admin' },
  { id: 'ujian_remedial', label: 'Ujian Remedial', group: 'Admin' },
  { id: 'ranking_semester', label: 'Cek & Input Ranking Semester', group: 'Admin' },
  { id: 'sync', label: 'Sinkronisasi API Pusat', group: 'Super Admin' },
  { id: 'student_admin', label: 'Pengaturan Akun Siswa', group: 'Admin' },
  { id: 'student_announcements', label: 'Pengumuman Siswa', group: 'Admin' },
  { id: 'akses', label: 'Kontrol & Kelola Admin', group: 'Super Admin' },
];

export const DEFAULT_SIDEBAR_MENU_ORDER: string[] = ALL_SIDEBAR_MENU_META.map((m) => m.id);

export function mergeWithDefaultMenuOrder(customOrder?: string[] | null): string[] {
  const validSet = new Set(DEFAULT_SIDEBAR_MENU_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(customOrder)) {
    for (const id of customOrder) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }

  for (const id of DEFAULT_SIDEBAR_MENU_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }

  return result;
}

export function sortMenuItemsByOrder<T extends { id: string }>(
  items: T[],
  customOrder?: string[] | null
): T[] {
  const mergedOrder = mergeWithDefaultMenuOrder(customOrder);
  const rank = new Map<string, number>();
  mergedOrder.forEach((id, idx) => rank.set(id, idx));

  return [...items].sort((a, b) => {
    const ra = rank.has(a.id) ? (rank.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? (rank.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}

