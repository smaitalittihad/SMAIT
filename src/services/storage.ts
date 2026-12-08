import {
  AttendanceCategory,
  AttendanceRecord,
  Student,
  User,
  Teacher,
  ApiSyncConfig,
  SyncLog,
  NotificationLog,
  LetterheadConfig,
} from '../types';

const STORAGE_KEYS = {
  USERS: 'alittihad_users',
  STUDENTS: 'alittihad_students_v2',
  TEACHERS: 'alittihad_teachers_v1',
  CATEGORIES: 'alittihad_categories_v2',
  ATTENDANCE: 'alittihad_attendance_v2',
  API_CONFIG: 'alittihad_api_config',
  SYNC_LOGS: 'alittihad_sync_logs',
  NOTIFICATIONS: 'alittihad_notifications',
  LETTERHEAD: 'alittihad_letterhead_config',
};

function safeGetItem(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or security restrictions
  }
}

function safeClearStorage(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  } catch {
    // Ignore storage errors
  }
}

// Default Kop Surat & Logo Config
export const DEFAULT_LETTERHEAD: LetterheadConfig = {
  yayasanName: 'YAYASAN KESATUAN PENDIDIKAN ISLAM AL ITTIHAD',
  schoolName: 'SMA IT AL ITTIHAD',
  motto: 'Alquran Akhlak Prestasi',
  npsn: '10404435',
  nss: '304096008035',
  accreditation: 'A (Unggul)',
  address: 'Kompleks Chevron Rumbai, Lembah Damai, Rumbai Pesisir, Pekanbaru, Riau 28265',
  phone: '(0761) 51522',
  email: 'info@alittihad.sch.id',
  website: 'www.smaitalittihad.sch.id',
  headmasterName: 'Alkis Saputra, S.Pd., M.Kom.',
  headmasterNip: 'NIP. 19880530 201101 1 008',
  counselorName: 'Ustadz Ahmad Fauzi, Lc.',
  counselorNiy: 'NIY. 201208 1 042',
  customLogoUrl: '',
};

const PRIMARY_ADMIN_PASSWORD_HASH = '1485345f298cbc9e7381a18f4d08710fd30e67da5f0613d713ad97d87d2a1f46';
const DEFAULT_ADMIN_PASSWORD_HASH = 'db98f7846a09347ab0d42fa211d80c6afb925b74b25914a6473c15923b57d00d';

// Initial default user accounts (only admin-enabled accounts may sign into the portal)
export const DEFAULT_USERS: User[] = [
  {
    id: 'user-alkis',
    username: 'alkis',
    name: 'Alkis Saputra, S.Pd., M.Kom.',
    role: 'super_admin',
    isAdmin: true,
    passwordHash: PRIMARY_ADMIN_PASSWORD_HASH,
    email: 'alkis.saputra48@guru.sma.belajar.id',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    createdAt: '2024-07-15',
  },
  {
    id: 'user-guru1',
    username: 'ustadz_fauzi',
    name: 'Ustadz Ahmad Fauzi, Lc.',
    role: 'guru',
    isAdmin: false,
    passwordHash: DEFAULT_ADMIN_PASSWORD_HASH,
    email: 'ahmad.fauzi@alittihad.sch.id',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    createdAt: '2024-07-15',
  },
  {
    id: 'user-tu1',
    username: 'bu_marwah',
    name: 'Siti Marwah, S.E. (Tata Usaha)',
    role: 'staf_tu',
    isAdmin: false,
    passwordHash: DEFAULT_ADMIN_PASSWORD_HASH,
    email: 'tatausaha@alittihad.sch.id',
    avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80',
    createdAt: '2024-07-15',
  },
];

// Initial Attendance Categories for SMA IT AL ITTIHAD
export const DEFAULT_CATEGORIES: AttendanceCategory[] = [
  {
    id: 'cat-pagi',
    name: 'Presensi Pagi (Masuk Sekolah)',
    code: 'PAGI',
    startTime: '06:45',
    endTime: '07:30',
    lateToleranceMinutes: 0,
    activeDays: [1, 2, 3, 4, 5],
    isRequired: true,
    type: 'akademik',
    description: 'Penyambutan siswa 5S dan pembacaan Al-Ma’tsurat pagi.',
    isActive: true,
  },
  {
    id: 'cat-dzuhur',
    name: 'Sholat Dzuhur Berjamaah',
    code: 'DZUHUR',
    startTime: '11:45',
    endTime: '12:45',
    lateToleranceMinutes: 0,
    activeDays: [1, 2, 3, 4, 5],
    isRequired: true,
    type: 'ibadah',
    description: 'Sholat fardhu berjamaah di Masjid Al Ittihad dan kultum adab.',
    isActive: true,
  },
  {
    id: 'cat-ashar',
    name: 'Sholat Ashar Berjamaah',
    code: 'ASHAR',
    startTime: '15:15',
    endTime: '15:45',
    lateToleranceMinutes: 0,
    activeDays: [1, 2, 3, 4, 5],
    isRequired: true,
    type: 'ibadah',
    description: 'Sholat Ashar berjamaah sebelum kepulangan atau ekstrakurikuler.',
    isActive: true,
  },
  {
    id: 'cat-tahfidz',
    name: 'Halaqah Tahfidzul Qur’an',
    code: 'TAHFIDZ',
    startTime: '07:30',
    endTime: '08:30',
    lateToleranceMinutes: 0,
    activeDays: [1, 2, 3, 4],
    isRequired: true,
    type: 'akademik',
    description: 'Setoran hafalan ziyadah dan muraja’ah juz Al-Qur’an pilihan.',
    isActive: true,
  },
  {
    id: 'cat-pulang',
    name: 'Presensi Kepulangan Santri',
    code: 'PULANG',
    startTime: '15:45',
    endTime: '17:00',
    lateToleranceMinutes: 0,
    activeDays: [1, 2, 3, 4, 5],
    isRequired: false,
    type: 'akademik',
    description: 'Tap out siswa saat dijemput orang tua / boarding check-in.',
    isActive: true,
  },
  {
    id: 'cat-ekskul',
    name: 'Ekstrakurikuler (SIT / Robotik / Futsal / Panahan)',
    code: 'EKSKUL',
    startTime: '16:00',
    endTime: '17:30',
    lateToleranceMinutes: 0,
    activeDays: [3, 5],
    isRequired: false,
    type: 'ekstrakurikuler',
    description: 'Pramuka Sekolah Islam Terpadu, Robotik, Panahan, dan English Club.',
    isActive: true,
  },
];

// Exact list of 29 students for Kelas XII 1 requested by user
const RAW_XII_1_DATA = [
  { name: "ABID SYAF'IUL HIDAYAT", nis: '242510002' },
  { name: 'ABIYYU RACHMAN FACHSAN', nis: '242510003' },
  { name: 'ADIB ZADA', nis: '242510005' },
  { name: 'AHZA WIZARSYA PRIYAMA', nis: '242510008' },
  { name: 'AKHYAR RASYID WIBOWO', nis: '242510009' },
  { name: 'ALIF ZHAFRAN FARID', nis: '242510012' },
  { name: 'ASYROF ALHATIM', nis: '242510021' },
  { name: 'DAFFA ARKANA IBNI', nis: '242510029' },
  { name: "DHIYA' ABD. RAHMAN EL FAIZ", nis: '242510031' },
  { name: 'ERLAND ARYASATYA RACHMAN HARAHAP', nis: '242510035' },
  { name: 'FADHIL AL ANSORI', nis: '242510037' },
  { name: 'FARRAS AHMAD FAIZ', nis: '242510043' },
  { name: 'HANIF ABDURRAHMAN', nis: '242510051' },
  { name: 'HELMI MUSTAFA ALI', nis: '242510052' },
  { name: 'KEANDRE NAUFAL ADIWITYA', nis: '242510054' },
  { name: 'M. FATHI ALVARO', nis: '242510061' },
  { name: 'MOHAMMAD ROFIQ AL QOWIYY', nis: '242510066' },
  { name: 'MUHAMMAD ANAS FIHIFDZILLAH', nis: '242510069' },
  { name: 'MUHAMMAD RAYYAN ATHAILLAH', nis: '242510073' },
  { name: 'MUHAMMAD SETYA ADINATA', nis: '242510074' },
  { name: 'MUHAMMAD ZUHDI FAYYADH', nis: '242510075' },
  { name: 'NAWABIL ALNAZURA', nis: '242510083' },
  { name: 'RANU HANDIKA', nis: '242510091' },
  { name: 'RAZIB ARYAFITRAH', nis: '242510093' },
  { name: 'RAZIN ZHAFRAN KHAIRY', nis: '242510094' },
  { name: 'SYATHIR ATHALLAH ALVIS', nis: '242510102' },
  { name: 'THAQIF ALIY SULTHAN NANOS', nis: '242510107' },
  { name: 'M. RAFA GHAISAN PRAYOGA', nis: '242510113' },
  { name: 'FADHLI AKBAR CHANDRA', nis: '242510118' },
];

export const STUDENTS_XII_1: Student[] = RAW_XII_1_DATA.map((item, idx) => {
  const padNis = item.nis;
  const nisn = `007${padNis.slice(2)}`;
  return {
    id: `std-xii1-${padNis}`,
    nis: padNis,
    nisn,
    name: item.name,
    gender: 'L',
    classId: 'XII 1',
    parentName: `Wali dari ${item.name.split(' ')[0]}`,
    parentPhone: `0812${String(70000000 + idx * 11111).slice(0, 8)}`,
    address: 'Pekanbaru, Riau',
    qrCodeData: padNis,
    status: 'aktif',
    createdDate: '2024-07-15',
  };
});

export const StorageService = {
  getUsers(): User[] {
    const saved = safeGetItem(STORAGE_KEYS.USERS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((u: User) =>
            (u.id === 'user-alkis' ||
              u.email?.toLowerCase() === 'alkis.saputra48@guru.sma.belajar.id') &&
            u.passwordHash === DEFAULT_ADMIN_PASSWORD_HASH
              ? { ...u, passwordHash: PRIMARY_ADMIN_PASSWORD_HASH }
              : u
          );
        }
      } catch {
        // fallback
      }
    }
    safeSetItem(STORAGE_KEYS.USERS, JSON.stringify(DEFAULT_USERS));
    return DEFAULT_USERS;
  },

  saveUsers(users: User[]) {
    safeSetItem(STORAGE_KEYS.USERS, JSON.stringify(users));
  },

  getCategories(): AttendanceCategory[] {
    const saved = safeGetItem(STORAGE_KEYS.CATEGORIES);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    safeSetItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(DEFAULT_CATEGORIES));
    return DEFAULT_CATEGORIES;
  },

  saveCategories(categories: AttendanceCategory[]) {
    safeSetItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categories));
  },

  getStudents(): Student[] {
    const saved = safeGetItem(STORAGE_KEYS.STUDENTS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    safeSetItem(STORAGE_KEYS.STUDENTS, JSON.stringify(STUDENTS_XII_1));
    return STUDENTS_XII_1;
  },

  saveStudents(students: Student[]) {
    safeSetItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));
  },

  getTeachers(): Teacher[] {
    const saved = safeGetItem(STORAGE_KEYS.TEACHERS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return [];
  },

  saveTeachers(teachers: Teacher[]) {
    safeSetItem(STORAGE_KEYS.TEACHERS, JSON.stringify(teachers));
  },

  getAttendance(): AttendanceRecord[] {
    const saved = safeGetItem(STORAGE_KEYS.ATTENDANCE);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return [];
  },

  saveAttendance(attendance: AttendanceRecord[]) {
    safeSetItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(attendance));
  },

  getLetterhead(): LetterheadConfig {
    const saved = safeGetItem(STORAGE_KEYS.LETTERHEAD);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && typeof parsed.schoolName === 'string') {
          return parsed;
        }
      } catch {
        // fallback
      }
    }
    safeSetItem(STORAGE_KEYS.LETTERHEAD, JSON.stringify(DEFAULT_LETTERHEAD));
    return DEFAULT_LETTERHEAD;
  },

  saveLetterhead(letterhead: LetterheadConfig) {
    safeSetItem(STORAGE_KEYS.LETTERHEAD, JSON.stringify(letterhead));
  },

  getApiConfig(): ApiSyncConfig {
    const saved = safeGetItem(STORAGE_KEYS.API_CONFIG);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && typeof parsed.apiUrl === 'string') {
          return parsed;
        }
      } catch {
        // fallback
      }
    }
    const defaultConfig: ApiSyncConfig = {
      apiUrl: 'https://api-pusat.alittihad.sch.id/v2/presensi/sync',
      apiKey: '',
      schoolCode: 'SMAIT-PKU-01',
      autoSyncEnabled: true,
      syncIntervalMinutes: 30,
      lastSyncTime: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      syncStatus: 'idle',
      lastSyncMessage: 'Tersambung dengan Server Pusat Yayasan Kesatuan Pendidikan Islam Al Ittihad',
    };
    safeSetItem(STORAGE_KEYS.API_CONFIG, JSON.stringify(defaultConfig));
    return defaultConfig;
  },

  saveApiConfig(config: ApiSyncConfig) {
    safeSetItem(STORAGE_KEYS.API_CONFIG, JSON.stringify(config));
  },

  getSyncLogs(): SyncLog[] {
    const saved = safeGetItem(STORAGE_KEYS.SYNC_LOGS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return [];
  },

  saveSyncLogs(logs: SyncLog[]) {
    safeSetItem(STORAGE_KEYS.SYNC_LOGS, JSON.stringify(logs));
  },

  getNotifications(): NotificationLog[] {
    const saved = safeGetItem(STORAGE_KEYS.NOTIFICATIONS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return [];
  },

  saveNotifications(logs: NotificationLog[]) {
    safeSetItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(logs));
  },

  resetToDefault() {
    safeClearStorage();
    const emptyAttendance: AttendanceRecord[] = [];
    safeSetItem(STORAGE_KEYS.USERS, JSON.stringify(DEFAULT_USERS));
    safeSetItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(DEFAULT_CATEGORIES));
    safeSetItem(STORAGE_KEYS.STUDENTS, JSON.stringify(STUDENTS_XII_1));
    safeSetItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(emptyAttendance));
    safeSetItem(STORAGE_KEYS.LETTERHEAD, JSON.stringify(DEFAULT_LETTERHEAD));
    return {
      users: DEFAULT_USERS,
      categories: DEFAULT_CATEGORIES,
      students: STUDENTS_XII_1,
      attendance: emptyAttendance,
      letterhead: DEFAULT_LETTERHEAD,
    };
  },
};
