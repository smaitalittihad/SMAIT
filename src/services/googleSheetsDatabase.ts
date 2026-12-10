import {
  AttendanceCategory,
  AttendanceRecord,
  ExamAttempt,
  ExamConfig,
  ExamQuestion,
  ExamSubject,
  LetterheadConfig,
  MenuOrderConfig,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  SemesterRankRecord,
  SharedAnnouncement,
  SharedUploadBatch,
  Student,
  StudentAccountRecord,
  StudentOrganization,
  StudentPersonalAnnouncement,
  StudentPortalConfig,
  Teacher,
  TeacherAccountRecord,
  TeacherPortalConfig,
  User,
} from '../types';
import {
  DatabaseBackupPayload,
  ensureSheetTabsExist,
  escapeSheetName,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  SHEETS_API_BASE,
  sheetsFetch,
} from './googleSheetsService';

export const DB_SHEET_TABS = {
  STUDENTS: 'DB_Siswa',
  TEACHERS: 'DB_Guru',
  CLASSES: 'DB_Kelas',
  CATEGORIES: 'DB_Kategori_Presensi',
  ATTENDANCE: 'DB_Presensi',
  EXAM_SUBJECTS: 'DB_Mapel_Ujian',
  EXAM_QUESTIONS: 'DB_Bank_Soal',
  EXAMS: 'DB_Jadwal_Ujian',
  EXAM_ATTEMPTS: 'DB_Nilai_Ujian',
  REMEDIAL: 'DB_Remedial',
  SEMESTER_RANKS: 'DB_Peringkat_Semester',
  ANNOUNCEMENTS: 'DB_Pengumuman',
  PERSONAL_ANNOUNCEMENTS: 'DB_Pengumuman_Siswa',
  ORGANIZATIONS: 'DB_Organisasi',
  ADMIN_USERS: 'DB_Akun_Admin',
  PORTAL_ACCOUNTS: 'DB_Akun_Portal',
  UPLOADS: 'DB_Catatan_Upload',
  CONFIG: 'DB_Konfigurasi',
} as const;

export type DbSheetTabKey = keyof typeof DB_SHEET_TABS;

export interface SheetsDbTabSpec {
  key: DbSheetTabKey;
  tabName: string;
  label: string;
  description: string;
}

export const DB_SHEET_SPECS: SheetsDbTabSpec[] = [
  { key: 'STUDENTS', tabName: DB_SHEET_TABS.STUDENTS, label: 'Data Siswa', description: 'NIS, NISN, nama, kelas, wali, alamat, status' },
  { key: 'TEACHERS', tabName: DB_SHEET_TABS.TEACHERS, label: 'Data Guru', description: 'Badge, NIP, nama, mapel, wali kelas, HP, email' },
  { key: 'CLASSES', tabName: DB_SHEET_TABS.CLASSES, label: 'Daftar Kelas', description: 'Rombel, tingkat, tahun ajaran, wali kelas' },
  { key: 'CATEGORIES', tabName: DB_SHEET_TABS.CATEGORIES, label: 'Kategori Presensi', description: 'Jadwal sesi pagi, sholat, tahfidz, ekskul' },
  { key: 'ATTENDANCE', tabName: DB_SHEET_TABS.ATTENDANCE, label: 'Log Presensi', description: 'Semua riwayat presensi akademik, ibadah, mapel & OSIS' },
  { key: 'EXAM_SUBJECTS', tabName: DB_SHEET_TABS.EXAM_SUBJECTS, label: 'Mapel Ujian', description: 'Pengampu mapel & target kelas ujian' },
  { key: 'EXAM_QUESTIONS', tabName: DB_SHEET_TABS.EXAM_QUESTIONS, label: 'Bank Soal (Teks)', description: 'Butir soal, rumus, opsi A-E, kunci, pembahasan' },
  { key: 'EXAMS', tabName: DB_SHEET_TABS.EXAMS, label: 'Jadwal Ujian', description: 'Konfigurasi jadwal, token, durasi, daftar soal' },
  { key: 'EXAM_ATTEMPTS', tabName: DB_SHEET_TABS.EXAM_ATTEMPTS, label: 'Nilai & Jawaban Ujian', description: 'Skor, nilai akhir, jawaban teks & log pelanggaran' },
  { key: 'REMEDIAL', tabName: DB_SHEET_TABS.REMEDIAL, label: 'Nilai Remedial', description: 'Nilai remedial, pelanggaran & catatan per mapel' },
  { key: 'SEMESTER_RANKS', tabName: DB_SHEET_TABS.SEMESTER_RANKS, label: 'Peringkat Semester', description: 'Ranking kelas & angkatan per semester' },
  { key: 'ANNOUNCEMENTS', tabName: DB_SHEET_TABS.ANNOUNCEMENTS, label: 'Pengumuman Sekolah', description: 'Berita, catatan piket, evaluasi & jadwal' },
  { key: 'PERSONAL_ANNOUNCEMENTS', tabName: DB_SHEET_TABS.PERSONAL_ANNOUNCEMENTS, label: 'Pesan Personal Siswa', description: 'Catatan khusus wali kelas/admin per siswa' },
  { key: 'ORGANIZATIONS', tabName: DB_SHEET_TABS.ORGANIZATIONS, label: 'Organisasi & OSIS', description: 'Anggota organisasi & agenda pertemuan' },
  { key: 'ADMIN_USERS', tabName: DB_SHEET_TABS.ADMIN_USERS, label: 'Akun Admin & Operator', description: 'Daftar admin, operator TU, hak akses menu' },
  { key: 'PORTAL_ACCOUNTS', tabName: DB_SHEET_TABS.PORTAL_ACCOUNTS, label: 'Akun Portal Siswa/Guru', description: 'Kredensial hash & izin menu portal siswa/guru' },
  { key: 'UPLOADS', tabName: DB_SHEET_TABS.UPLOADS, label: 'Catatan Upload Bersama', description: 'Log impor Excel & catatan bersama admin' },
  { key: 'CONFIG', tabName: DB_SHEET_TABS.CONFIG, label: 'Konfigurasi Sekolah', description: 'Kop surat (teks), KKM remedial, izin edit profil & urutan menu' },
];

const MAX_CELL_CHARS = 45_000;

function stripHeavyDataImage(url?: string): string {
  if (!url) return '';
  if (url.startsWith('data:image')) return '';
  return url;
}

function safeStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return str.length > MAX_CELL_CHARS ? str.slice(0, MAX_CELL_CHARS) : str;
}

function safeJson(val: unknown): string {
  if (val === null || val === undefined) return '';
  try {
    const str = JSON.stringify(val);
    return str.length > MAX_CELL_CHARS ? '' : str;
  } catch {
    return '';
  }
}

function safeArrayJsonTrimmed<T>(arr: T[] | undefined, maxItems = 120): string {
  if (!Array.isArray(arr) || arr.length === 0) return '[]';
  let sliceCount = Math.min(arr.length, maxItems);
  while (sliceCount > 0) {
    const subset = arr.slice(-sliceCount);
    const json = JSON.stringify(subset);
    if (json.length <= MAX_CELL_CHARS) return json;
    sliceCount = Math.floor(sliceCount / 2);
  }
  return '[]';
}

function toBoolStr(val: boolean | undefined): string {
  return val ? 'YA' : 'TIDAK';
}

function parseBoolCell(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toUpperCase();
  if (!s) return fallback;
  return s === 'YA' || s === 'TRUE' || s === '1' || s === 'YES' || s === 'AKTIF';
}

function parseNumCell(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const raw = String(val ?? '').trim().replace(',', '.');
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function parseOptionalNumCell(val: unknown): number | undefined {
  const raw = String(val ?? '').trim().replace(',', '.');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseJsonCell<T>(val: unknown, fallback: T): T {
  const raw = String(val ?? '').trim();
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseStringListCell(val: unknown): string[] {
  const raw = String(val ?? '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    const parsed = parseJsonCell<unknown[]>(raw, []);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)).filter(Boolean) : [];
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

type CellVal = string | number;
type SheetRows = CellVal[][];

function buildAllTabPayloads(
  data: DatabaseBackupPayload['data'],
  options: { schoolName: string; syncedBy: string }
): Array<{ tabName: string; label: string; rows: SheetRows; recordCount: number }> {
  const nowIso = new Date().toISOString();

  // 1. DB_Siswa
  const studentRows: SheetRows = [
    [
      'ID', 'NIS', 'NISN', 'Nama_Lengkap', 'JK', 'Kelas', 'Nama_Orang_Tua', 'No_HP_Ortu',
      'Alamat', 'URL_Foto_Eksternal', 'QR_Code', 'Status', 'Tahun_Lulus', 'Catatan_Lulus',
      'Tanggal_Dibuat', 'Batch_Upload_ID',
    ],
    ...data.students.map((s) => [
      safeStr(s.id),
      safeStr(s.nis),
      safeStr(s.nisn),
      safeStr(s.name),
      safeStr(s.gender),
      safeStr(s.classId),
      safeStr(s.parentName),
      safeStr(s.parentPhone),
      safeStr(s.address),
      safeStr(stripHeavyDataImage(s.photoUrl)),
      safeStr(s.qrCodeData),
      safeStr(s.status),
      safeStr(s.graduationYear),
      safeStr(s.graduationNote),
      safeStr(s.createdDate),
      safeStr(s.uploadBatchId),
    ]),
  ];

  // 2. DB_Guru
  const teacherRows: SheetRows = [
    [
      'ID', 'No_Badge', 'NIP', 'Nama_Guru', 'JK', 'Mata_Pelajaran_JSON', 'Jabatan',
      'Kelas_Wali', 'No_HP', 'Email', 'Alamat', 'URL_Foto_Eksternal', 'QR_Code',
      'Status', 'Is_Admin', 'Status_Approval_Admin', 'Tanggal_Dibuat', 'Batch_Upload_ID',
    ],
    ...data.teachers.map((t) => [
      safeStr(t.id),
      safeStr(t.badgeNumber),
      safeStr(t.nip),
      safeStr(t.name),
      safeStr(t.gender),
      safeJson(t.subjects || []),
      safeStr(t.position),
      safeStr(t.assignedClassId),
      safeStr(t.phone),
      safeStr(t.email),
      safeStr(t.address),
      safeStr(stripHeavyDataImage(t.photoUrl)),
      safeStr(t.qrCodeData),
      safeStr(t.status),
      toBoolStr(t.isAdmin),
      safeStr(t.adminApprovalStatus || 'none'),
      safeStr(t.createdDate),
      safeStr(t.uploadBatchId),
    ]),
  ];

  // 3. DB_Kelas
  const classRows: SheetRows = [
    ['ID', 'Nama_Kelas', 'Tingkat', 'Tahun_Ajaran', 'ID_Wali_Kelas', 'Nama_Wali_Kelas', 'Catatan', 'Dibuat', 'Diperbarui'],
    ...data.schoolClasses.map((c) => [
      safeStr(c.id),
      safeStr(c.name),
      safeStr(c.level),
      safeStr(c.academicYear),
      safeStr(c.walasUserId),
      safeStr(c.walasName),
      safeStr(c.notes),
      safeStr(c.createdAt),
      safeStr(c.updatedAt),
    ]),
  ];

  // 4. DB_Kategori_Presensi
  const categoryRows: SheetRows = [
    ['ID', 'Nama_Kategori', 'Kode', 'Jam_Mulai', 'Jam_Selesai', 'Toleransi_Menit', 'Hari_Aktif_JSON', 'Wajib', 'Tipe', 'Deskripsi', 'Aktif'],
    ...data.categories.map((c) => [
      safeStr(c.id),
      safeStr(c.name),
      safeStr(c.code),
      safeStr(c.startTime),
      safeStr(c.endTime),
      c.lateToleranceMinutes ?? 0,
      safeJson(c.activeDays || []),
      toBoolStr(c.isRequired),
      safeStr(c.type),
      safeStr(c.description),
      toBoolStr(c.isActive),
    ]),
  ];

  // 5. DB_Presensi
  const attendanceRows: SheetRows = [
    [
      'ID', 'Tanggal', 'Waktu', 'ID_Siswa', 'NIS', 'Nama_Siswa', 'Kelas',
      'ID_Kategori', 'Kategori', 'ID_Pertemuan', 'Judul_Pertemuan', 'Status',
      'Catatan', 'Metode', 'Dicatat_Oleh', 'Ortu_Dinotifikasi', 'Waktu_Notif', 'Batch_Upload_ID',
    ],
    ...data.attendanceRecords.map((r) => [
      safeStr(r.id),
      safeStr(r.date),
      safeStr(r.time),
      safeStr(r.studentId),
      safeStr(r.studentNis),
      safeStr(r.studentName),
      safeStr(r.classId),
      safeStr(r.categoryId),
      safeStr(r.categoryName),
      safeStr(r.meetingId),
      safeStr(r.meetingTitle),
      safeStr(r.status),
      safeStr(r.notes),
      safeStr(r.method),
      safeStr(r.verifiedBy),
      toBoolStr(r.notifiedParent),
      safeStr(r.parentNotifiedAt),
      safeStr(r.uploadBatchId),
    ]),
  ];

  // 6. DB_Mapel_Ujian
  const subjectRows: SheetRows = [
    [
      'ID', 'Kode', 'Nama_Mapel', 'Deskripsi', 'ID_Guru_Pengampu_JSON',
      'Cakupan_Target', 'Tingkat_JSON', 'Daftar_Kelas_JSON', 'Izinkan_Lihat_Nilai',
      'Dibuat', 'Diperbarui',
    ],
    ...data.examSubjects.map((sub) => [
      safeStr(sub.id),
      safeStr(sub.code),
      safeStr(sub.name),
      safeStr(sub.description),
      safeJson(sub.teacherUserIds || []),
      safeStr(sub.targetScope || 'kelas'),
      safeJson(sub.gradeLevels || []),
      safeJson(sub.classIds || []),
      toBoolStr(sub.allowStudentSeeScore),
      safeStr(sub.createdAt),
      safeStr(sub.updatedAt),
    ]),
  ];

  // 7. DB_Bank_Soal
  const questionRows: SheetRows = [
    [
      'ID', 'Mata_Pelajaran', 'Kategori_Soal', 'Target_Kelas_JSON', 'Topik',
      'Kesulitan', 'Tipe_Soal', 'Pertanyaan', 'Rumus', 'URL_Gambar_Eksternal',
      'Opsi_Jawaban_JSON', 'Kunci_Jawaban', 'Poin', 'Pembahasan', 'Pembuat',
      'Dibuat', 'Diperbarui',
    ],
    ...data.examQuestions.map((q) => [
      safeStr(q.id),
      safeStr(q.subject),
      safeStr(q.questionCategory || 'reguler'),
      safeJson(q.targetClassIds || []),
      safeStr(q.topic),
      safeStr(q.difficulty),
      safeStr(q.type),
      safeStr(q.prompt),
      safeStr(q.formulaNote),
      safeStr(stripHeavyDataImage(q.imageUrl)),
      safeJson(q.options || []),
      safeStr(q.correctAnswer),
      q.points ?? 10,
      safeStr(q.explanation),
      safeStr(q.createdBy),
      safeStr(q.createdAt),
      safeStr(q.updatedAt),
    ]),
  ];

  // 8. DB_Jadwal_Ujian
  const examRows: SheetRows = [
    [
      'ID', 'Judul_Ujian', 'Mata_Pelajaran', 'Kategori', 'Auto_Sync_Soal',
      'Jadwal_Fleksibel', 'Tanpa_Batas_Waktu', 'Siswa_Eligible_JSON', 'KKM_Remedial',
      'Deskripsi', 'Instruksi', 'Tingkat_Target_JSON', 'Kelas_Target_JSON',
      'Mulai', 'Selesai', 'Durasi_Menit', 'Token', 'Wajib_Token',
      'Acak_Soal', 'Acak_Opsi', 'Maks_Pelanggaran', 'Aksi_Otomatis',
      'Wajib_Fullscreen', 'Wajib_Webcam', 'Tampil_Hasil', 'ID_Soal_JSON',
      'Status', 'ID_Pembuat', 'Nama_Pembuat', 'Dibuat', 'Diperbarui',
    ],
    ...data.exams.map((ex) => [
      safeStr(ex.id),
      safeStr(ex.title),
      safeStr(ex.subject),
      safeStr(ex.examCategory || 'reguler'),
      toBoolStr(ex.autoSyncSubjectQuestions),
      toBoolStr(ex.isFlexibleSchedule),
      toBoolStr(ex.isUntimedDuration),
      safeJson(ex.eligibleStudentIds || []),
      ex.remedialPassingGrade ?? '',
      safeStr(ex.description),
      safeStr(ex.instructions),
      safeJson(ex.targetGradeLevels || []),
      safeJson(ex.targetClassIds || []),
      safeStr(ex.scheduledStart),
      safeStr(ex.scheduledEnd),
      ex.durationMinutes ?? 60,
      safeStr(ex.token),
      toBoolStr(ex.requireToken),
      toBoolStr(ex.shuffleQuestions),
      toBoolStr(ex.shuffleOptions),
      ex.maxViolations ?? 3,
      safeStr(ex.violationAutoAction),
      toBoolStr(ex.requireFullscreen),
      toBoolStr(ex.enableWebcamSnapshot),
      toBoolStr(ex.showResultToStudent),
      safeJson(ex.questionIds || []),
      safeStr(ex.status),
      safeStr(ex.createdBy),
      safeStr(ex.createdByName),
      safeStr(ex.createdAt),
      safeStr(ex.updatedAt),
    ]),
  ];

  // 9. DB_Nilai_Ujian (text answers, scores & logs only — never base64 webcam snapshots)
  const attemptRows: SheetRows = [
    [
      'ID', 'ID_Ujian', 'ID_Siswa', 'NIS', 'Nama_Siswa', 'Kelas', 'Status',
      'Perangkat', 'Mulai', 'Selesai', 'Ekstra_Menit', 'Skor_Otomatis',
      'Skor_Manual', 'Total_Skor', 'Skor_Maks', 'Nilai_Akhir_Persen',
      'Jml_Pelanggaran', 'Lama_Keluar_Detik', 'Skor_Kecurigaan',
      'Jawaban_JSON', 'Skor_Manual_JSON', 'Catatan_Guru_JSON',
      'Log_Pelanggaran_JSON', 'Log_Aktivitas_JSON', 'Peringatan_Guru',
      'Alasan_Terkunci', 'Diperbarui',
    ],
    ...data.examAttempts.map((a) => [
      safeStr(a.id),
      safeStr(a.examId),
      safeStr(a.studentId),
      safeStr(a.studentNis),
      safeStr(a.studentName),
      safeStr(a.classId),
      safeStr(a.status),
      safeStr(a.deviceLabel),
      safeStr(a.startedAt),
      safeStr(a.submittedAt),
      a.extraTimeMinutes ?? 0,
      a.autoScore ?? 0,
      a.manualScore ?? 0,
      a.totalScore ?? 0,
      a.maxPossibleScore ?? 0,
      a.finalGradePercent ?? 0,
      a.violationsCount ?? 0,
      a.totalAwaySeconds ?? 0,
      a.suspicionScore ?? 0,
      safeJson(a.answers || {}),
      safeJson(a.manualScores || {}),
      safeJson(a.teacherNotes || {}),
      safeArrayJsonTrimmed(a.violations, 60),
      safeArrayJsonTrimmed(a.activityLogs, 60),
      safeStr(a.teacherWarningMessage),
      safeStr(a.lockedReason),
      safeStr(a.updatedAt),
    ]),
  ];

  // 10. DB_Remedial
  const remedialRows: SheetRows = [
    [
      'ID', 'No', 'ID_Siswa', 'NIS', 'Nama_Siswa', 'Kelas', 'Mata_Pelajaran',
      'Nilai', 'Pelanggaran', 'Catatan', 'Metode_Input', 'Diinput_Oleh',
      'ID_Pembuat', 'Dibuat', 'Diperbarui',
    ],
    ...data.remedialRecords.map((r) => [
      safeStr(r.id),
      safeStr(r.no ?? ''),
      safeStr(r.studentId),
      safeStr(r.studentNis),
      safeStr(r.studentName),
      safeStr(r.classId),
      safeStr(r.subject),
      r.score ?? 0,
      safeStr(r.violation || '-'),
      safeStr(r.notes),
      safeStr(r.inputMethod),
      safeStr(r.createdBy),
      safeStr(r.createdByUserId),
      safeStr(r.createdAt),
      safeStr(r.updatedAt),
    ]),
  ];

  // 11. DB_Peringkat_Semester
  const rankRows: SheetRows = [
    [
      'ID', 'Period_Key', 'Tahun_Ajaran', 'Semester', 'ID_Siswa', 'NIS',
      'Nama_Siswa', 'Kelas', 'Tingkat', 'Peringkat_Kelas', 'Peringkat_Angkatan',
      'Catatan', 'Diperbarui', 'Diperbarui_Oleh', 'Peran_Pengubah',
    ],
    ...data.semesterRanks.map((r) => [
      safeStr(r.id),
      safeStr(r.periodKey),
      safeStr(r.academicYear),
      safeStr(r.semester),
      safeStr(r.studentId),
      safeStr(r.studentNis),
      safeStr(r.studentName),
      safeStr(r.classId),
      safeStr(r.gradeLevel),
      r.rankKelas ?? '',
      r.rankAngkatan ?? '',
      safeStr(r.notes),
      safeStr(r.updatedAt),
      safeStr(r.updatedBy),
      safeStr(r.updatedByRole),
    ]),
  ];

  // 12. DB_Pengumuman
  const announcementRows: SheetRows = [
    [
      'ID', 'Judul', 'Isi_Pengumuman', 'Kategori', 'Prioritas', 'Target_Kelas',
      'Disematkan', 'Username_Penulis', 'Nama_Penulis', 'Peran_Penulis', 'Dibuat', 'Diperbarui',
    ],
    ...data.announcements.map((a) => [
      safeStr(a.id),
      safeStr(a.title),
      safeStr(a.content),
      safeStr(a.category),
      safeStr(a.priority),
      safeStr(a.targetClassId),
      toBoolStr(a.isPinned),
      safeStr(a.authorUsername),
      safeStr(a.authorName),
      safeStr(a.authorRole),
      safeStr(a.createdAt),
      safeStr(a.updatedAt),
    ]),
  ];

  // 13. DB_Pengumuman_Siswa
  const personalAnnList = Object.values(data.studentPersonalAnnouncements || {});
  const personalAnnRows: SheetRows = [
    ['ID_Siswa', 'NIS', 'Nama_Siswa', 'Kelas', 'Judul', 'Isi_Pesan', 'Diperbarui', 'Diperbarui_Oleh'],
    ...personalAnnList.map((p) => [
      safeStr(p.studentId),
      safeStr(p.studentNis),
      safeStr(p.studentName),
      safeStr(p.classId),
      safeStr(p.title),
      safeStr(p.content),
      safeStr(p.updatedAt),
      safeStr(p.updatedBy),
    ]),
  ];

  // 14. DB_Organisasi
  const orgRows: SheetRows = [
    ['ID', 'Nama_Organisasi', 'Deskripsi', 'Daftar_ID_Anggota_JSON', 'Pertemuan_JSON', 'Dibuat'],
    ...data.organizations.map((o) => [
      safeStr(o.id),
      safeStr(o.name),
      safeStr(o.description),
      safeJson(o.memberStudentIds || []),
      safeArrayJsonTrimmed(o.meetings || [], 200),
      safeStr(o.createdAt),
    ]),
  ];

  // 15. DB_Akun_Admin
  const adminUsers = data.users || [];
  const adminUserRows: SheetRows = [
    [
      'ID', 'Username', 'Nama', 'Peran', 'Is_Admin', 'Status_Approval',
      'Menu_Diizinkan_JSON', 'Password_Hash', 'Email', 'Kelas_Wali', 'Dibuat',
    ],
    ...adminUsers.map((u) => [
      safeStr(u.id),
      safeStr(u.username),
      safeStr(u.name),
      safeStr(u.role),
      toBoolStr(u.isAdmin),
      safeStr(u.approvalStatus || ''),
      safeJson(u.allowedMenus || []),
      safeStr(u.passwordHash),
      safeStr(u.email),
      safeStr(u.assignedClassId),
      safeStr(u.createdAt),
    ]),
  ];

  // 16. DB_Akun_Portal
  const stuAccList = Object.values(data.studentAccounts || {});
  const tchAccList = Object.values(data.teacherAccounts || {});
  const portalAccRows: SheetRows = [
    [
      'Tipe_Akun', 'ID_Pemilik', 'Password_Hash', 'Custom_Password',
      'Menu_Diizinkan_JSON', 'Login_Terakhir', 'Aktif_Terakhir', 'Diperbarui',
    ],
    ...stuAccList.map((acc) => [
      'siswa',
      safeStr(acc.studentId || acc.id),
      safeStr(acc.passwordHash),
      toBoolStr(acc.isCustomPassword),
      safeJson(acc.allowedMenus || []),
      safeStr(acc.lastLoginAt),
      safeStr(acc.lastSeenAt),
      safeStr(acc.updatedAt),
    ]),
    ...tchAccList.map((acc) => [
      'guru',
      safeStr(acc.teacherId || acc.id),
      safeStr(acc.passwordHash),
      toBoolStr(acc.isCustomPassword),
      safeJson(acc.allowedMenus || []),
      safeStr(acc.lastLoginAt),
      safeStr(acc.lastSeenAt),
      safeStr(acc.updatedAt),
    ]),
  ];

  // 17. DB_Catatan_Upload
  const uploadList = data.uploads || [];
  const uploadRows: SheetRows = [
    [
      'ID', 'Judul', 'Nama_File', 'Tipe_Data', 'Jumlah_Data',
      'Target_IDs_JSON', 'Pengunggah', 'Nama_Pengunggah', 'Waktu_Upload', 'Catatan', 'Ringkasan',
    ],
    ...uploadList.map((u) => [
      safeStr(u.id),
      safeStr(u.title),
      safeStr(u.fileName),
      safeStr(u.dataType),
      u.recordCount ?? 0,
      safeArrayJsonTrimmed(u.targetIds || [], 500),
      safeStr(u.uploadedBy),
      safeStr(u.uploadedByName),
      safeStr(u.uploadedAt),
      safeStr(u.notes),
      safeStr(u.summaryPreview),
    ]),
  ];

  // 18. DB_Konfigurasi
  const cleanLetterhead: LetterheadConfig = {
    ...data.letterhead,
    customLogoUrl: stripHeavyDataImage(data.letterhead.customLogoUrl),
  };
  const configRows: SheetRows = [
    ['Kunci_Konfigurasi', 'Nilai_JSON', 'Keterangan', 'Diperbarui'],
    ['letterhead', safeJson(cleanLetterhead), 'Kop surat & identitas sekolah (tanpa base64 logo)', nowIso],
    ['remedialConfig', safeJson(data.remedialConfig), 'KKM default & KKM per mata pelajaran remedial', nowIso],
    ['studentPortalConfig', safeJson(data.studentPortalConfig), 'Izin edit profil siswa, menu siswa & pengumuman global', nowIso],
    ['teacherPortalConfig', safeJson(data.teacherPortalConfig), 'Izin edit profil guru & menu portal guru', nowIso],
    ['menuOrderConfig', safeJson(data.menuOrderConfig || { menuOrder: [] }), 'Urutan menu sidebar admin', nowIso],
    [
      'db_sync_meta',
      safeJson({
        schoolName: options.schoolName,
        syncedBy: options.syncedBy,
        syncedAt: nowIso,
        schemaVersion: '1.0-sheets-db',
      }),
      'Metadata sinkronisasi database Google Sheets',
      nowIso,
    ],
  ];

  return [
    { tabName: DB_SHEET_TABS.STUDENTS, label: 'Data Siswa', rows: studentRows, recordCount: data.students.length },
    { tabName: DB_SHEET_TABS.TEACHERS, label: 'Data Guru', rows: teacherRows, recordCount: data.teachers.length },
    { tabName: DB_SHEET_TABS.CLASSES, label: 'Daftar Kelas', rows: classRows, recordCount: data.schoolClasses.length },
    { tabName: DB_SHEET_TABS.CATEGORIES, label: 'Kategori Presensi', rows: categoryRows, recordCount: data.categories.length },
    { tabName: DB_SHEET_TABS.ATTENDANCE, label: 'Log Presensi', rows: attendanceRows, recordCount: data.attendanceRecords.length },
    { tabName: DB_SHEET_TABS.EXAM_SUBJECTS, label: 'Mapel Ujian', rows: subjectRows, recordCount: data.examSubjects.length },
    { tabName: DB_SHEET_TABS.EXAM_QUESTIONS, label: 'Bank Soal (Teks)', rows: questionRows, recordCount: data.examQuestions.length },
    { tabName: DB_SHEET_TABS.EXAMS, label: 'Jadwal Ujian', rows: examRows, recordCount: data.exams.length },
    { tabName: DB_SHEET_TABS.EXAM_ATTEMPTS, label: 'Nilai & Jawaban Ujian', rows: attemptRows, recordCount: data.examAttempts.length },
    { tabName: DB_SHEET_TABS.REMEDIAL, label: 'Nilai Remedial', rows: remedialRows, recordCount: data.remedialRecords.length },
    { tabName: DB_SHEET_TABS.SEMESTER_RANKS, label: 'Peringkat Semester', rows: rankRows, recordCount: data.semesterRanks.length },
    { tabName: DB_SHEET_TABS.ANNOUNCEMENTS, label: 'Pengumuman Sekolah', rows: announcementRows, recordCount: data.announcements.length },
    { tabName: DB_SHEET_TABS.PERSONAL_ANNOUNCEMENTS, label: 'Pesan Personal Siswa', rows: personalAnnRows, recordCount: personalAnnList.length },
    { tabName: DB_SHEET_TABS.ORGANIZATIONS, label: 'Organisasi & OSIS', rows: orgRows, recordCount: data.organizations.length },
    { tabName: DB_SHEET_TABS.ADMIN_USERS, label: 'Akun Admin & Operator', rows: adminUserRows, recordCount: adminUsers.length },
    { tabName: DB_SHEET_TABS.PORTAL_ACCOUNTS, label: 'Akun Portal Siswa/Guru', rows: portalAccRows, recordCount: stuAccList.length + tchAccList.length },
    { tabName: DB_SHEET_TABS.UPLOADS, label: 'Catatan Upload Bersama', rows: uploadRows, recordCount: uploadList.length },
    { tabName: DB_SHEET_TABS.CONFIG, label: 'Konfigurasi Sekolah', rows: configRows, recordCount: configRows.length - 1 },
  ];
}

export interface SheetsDbPushResult {
  syncedTabs: number;
  totalRows: number;
  tabCounts: Record<string, number>;
  syncedAt: string;
}

/**
 * Push ALL text/written data into 18 structured human-readable tabs in Google Sheets.
 * Heavy binary images (base64 data:image) are excluded so cells remain clean and fast.
 */
export async function pushAllTextTablesToGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  data: DatabaseBackupPayload['data'],
  options: { schoolName: string; syncedBy: string }
): Promise<SheetsDbPushResult> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const tabPayloads = buildAllTabPayloads(data, options);
  const allTabNames = tabPayloads.map((t) => t.tabName);

  await ensureSheetTabsExist(accessToken, cleanId, allTabNames);

  // Clear all DB_* tabs in a single batchClear call
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: allTabNames.map((t) => `${escapeSheetName(t)}!A:AZ`),
      }),
    }
  );

  // Batch-write rows in safe payload chunks (max ~2500 rows or ~2MB per request)
  let pendingData: Array<{ range: string; values: SheetRows }> = [];
  let pendingRowCount = 0;

  const flushBatch = async () => {
    if (pendingData.length === 0) return;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: pendingData,
        }),
      }
    );
    pendingData = [];
    pendingRowCount = 0;
  };

  for (const tab of tabPayloads) {
    const CHUNK_ROWS = 2000;
    if (tab.rows.length <= CHUNK_ROWS) {
      if (pendingRowCount + tab.rows.length > 3500 && pendingData.length > 0) {
        await flushBatch();
      }
      pendingData.push({
        range: `${escapeSheetName(tab.tabName)}!A1`,
        values: tab.rows,
      });
      pendingRowCount += tab.rows.length;
    } else {
      await flushBatch();
      for (let start = 0; start < tab.rows.length; start += CHUNK_ROWS) {
        const slice = tab.rows.slice(start, start + CHUNK_ROWS);
        await sheetsFetch(
          `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'RAW',
              data: [
                {
                  range: `${escapeSheetName(tab.tabName)}!A${start + 1}`,
                  values: slice,
                },
              ],
            }),
          }
        );
      }
    }
  }
  await flushBatch();

  const tabCounts: Record<string, number> = {};
  let totalRows = 0;
  for (const tab of tabPayloads) {
    tabCounts[tab.tabName] = tab.recordCount;
    totalRows += tab.recordCount;
  }

  return {
    syncedTabs: tabPayloads.length,
    totalRows,
    tabCounts,
    syncedAt: new Date().toISOString(),
  };
}

export interface SheetsDbTabInspection {
  tabName: string;
  label: string;
  exists: boolean;
  rowCount: number;
}

export interface SheetsDbInspectionResult {
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  existingDbTabsCount: number;
  totalRows: number;
  tabs: SheetsDbTabInspection[];
  checkedAt: string;
}

/**
 * Read-only inspection of all DB_* tabs currently stored in Google Sheets.
 */
export async function inspectSheetsDatabase(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetsDbInspectionResult> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const meta = await getSpreadsheetMetadata(accessToken, cleanId);
  const existingSet = new Set(meta.sheetTitles);
  const presentSpecs = DB_SHEET_SPECS.filter((s) => existingSet.has(s.tabName));

  const countsMap = new Map<string, number>();
  if (presentSpecs.length > 0) {
    const queryRanges = presentSpecs
      .map((s) => `ranges=${encodeURIComponent(`${escapeSheetName(s.tabName)}!A:A`)}`)
      .join('&');
    const resp = await sheetsFetch<{
      valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
    }>(
      `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchGet?${queryRanges}`,
      accessToken
    );
    (resp.valueRanges || []).forEach((vr, idx) => {
      const spec = presentSpecs[idx];
      if (!spec) return;
      const rows = vr.values || [];
      const dataRows = rows.length > 1 ? rows.slice(1).filter((r) => r && String(r[0] ?? '').trim() !== '').length : 0;
      countsMap.set(spec.tabName, dataRows);
    });
  }

  let totalRows = 0;
  const tabs: SheetsDbTabInspection[] = DB_SHEET_SPECS.map((spec) => {
    const exists = existingSet.has(spec.tabName);
    const rowCount = countsMap.get(spec.tabName) ?? 0;
    totalRows += rowCount;
    return {
      tabName: spec.tabName,
      label: spec.label,
      exists,
      rowCount,
    };
  });

  return {
    spreadsheetTitle: meta.title,
    spreadsheetUrl: meta.spreadsheetUrl,
    existingDbTabsCount: presentSpecs.length,
    totalRows,
    tabs,
    checkedAt: new Date().toISOString(),
  };
}

function mapRowsByHeader(rows: unknown[][] | undefined): Array<Record<string, string>> {
  if (!rows || rows.length <= 1) return [];
  const headers = (rows[0] || []).map((h) => String(h ?? '').trim());
  const out: Array<Record<string, string>> = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((cell) => String(cell ?? '').trim() === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key) {
        obj[key] = row[c] === undefined || row[c] === null ? '' : String(row[c]);
      }
    }
    out.push(obj);
  }
  return out;
}

export interface SheetsDbPullPreview {
  payload: DatabaseBackupPayload;
  tabCounts: Record<string, number>;
  totalRows: number;
  pulledTabsCount: number;
  spreadsheetTitle: string;
}

/**
 * Read ALL structured DB_* text tabs from Google Sheets and convert them back
 * into a complete typed DatabaseBackupPayload, preserving existing local/Firestore
 * base64 photos/logos where the spreadsheet stores text-only records.
 */
export async function pullAllTextTablesFromGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  fallbackData: DatabaseBackupPayload['data'],
  options: { schoolName: string; pulledBy: string }
): Promise<SheetsDbPullPreview> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const meta = await getSpreadsheetMetadata(accessToken, cleanId);
  const existingSet = new Set(meta.sheetTitles);
  const presentSpecs = DB_SHEET_SPECS.filter((s) => existingSet.has(s.tabName));

  if (presentSpecs.length === 0) {
    throw new Error(
      'Spreadsheet belum memiliki tabel database (tab DB_Siswa, DB_Presensi, dll). Silakan klik "Simpan Semua Data Tulisan ke Google Sheets" terlebih dahulu.'
    );
  }

  const queryRanges = presentSpecs
    .map((s) => `ranges=${encodeURIComponent(`${escapeSheetName(s.tabName)}!A1:AZ`)}`)
    .join('&');
  const resp = await sheetsFetch<{
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchGet?${queryRanges}`,
    accessToken
  );

  const tabRowsMap = new Map<string, Array<Record<string, string>>>();
  (resp.valueRanges || []).forEach((vr, idx) => {
    const spec = presentSpecs[idx];
    if (!spec) return;
    tabRowsMap.set(spec.tabName, mapRowsByHeader(vr.values));
  });

  // Preserve existing heavy base64 media so text-only sync never deletes uploaded photos/logos
  const existingStudentPhotoById = new Map(
    fallbackData.students.filter((s) => s.photoUrl).map((s) => [s.id, s.photoUrl!])
  );
  const existingTeacherPhotoById = new Map(
    fallbackData.teachers.filter((t) => t.photoUrl).map((t) => [t.id, t.photoUrl!])
  );
  const existingQuestionImgById = new Map(
    fallbackData.examQuestions.filter((q) => q.imageUrl).map((q) => [q.id, q.imageUrl!])
  );
  const existingAttemptSnapById = new Map(
    fallbackData.examAttempts
      .filter((a) => a.lastWebcamSnapshotDataUrl)
      .map((a) => [a.id, a.lastWebcamSnapshotDataUrl!])
  );

  const hasTab = (name: string) => existingSet.has(name);
  const getRows = (name: string) => tabRowsMap.get(name) || [];

  const students: Student[] = hasTab(DB_SHEET_TABS.STUDENTS)
    ? getRows(DB_SHEET_TABS.STUDENTS)
        .filter((r) => r.ID || r.NIS || r.Nama_Lengkap)
        .map((r) => {
          const id = r.ID || `std-${r.NIS || Math.random().toString(36).slice(2, 8)}`;
          const rawUrl = r.URL_Foto_Eksternal?.trim();
          const photoUrl = rawUrl || existingStudentPhotoById.get(id);
          const statusVal = (r.Status || 'aktif') as Student['status'];
          return {
            id,
            nis: r.NIS || '',
            nisn: r.NISN || '',
            name: r.Nama_Lengkap || '',
            gender: r.JK === 'P' ? 'P' : 'L',
            classId: r.Kelas || '',
            parentName: r.Nama_Orang_Tua || '',
            parentPhone: r.No_HP_Ortu || '',
            address: r.Alamat || undefined,
            photoUrl: photoUrl || undefined,
            qrCodeData: r.QR_Code || r.NIS || id,
            status: ['aktif', 'nonaktif', 'mutasi', 'lulus'].includes(statusVal) ? statusVal : 'aktif',
            graduationYear: r.Tahun_Lulus || undefined,
            graduationNote: r.Catatan_Lulus || undefined,
            createdDate: r.Tanggal_Dibuat || new Date().toISOString().split('T')[0],
            uploadBatchId: r.Batch_Upload_ID || undefined,
          };
        })
    : fallbackData.students;

  const teachers: Teacher[] = hasTab(DB_SHEET_TABS.TEACHERS)
    ? getRows(DB_SHEET_TABS.TEACHERS)
        .filter((r) => r.ID || r.No_Badge || r.Nama_Guru)
        .map((r) => {
          const id = r.ID || `tch-${r.No_Badge || Math.random().toString(36).slice(2, 8)}`;
          const rawUrl = r.URL_Foto_Eksternal?.trim();
          const photoUrl = rawUrl || existingTeacherPhotoById.get(id);
          const statusVal = (r.Status || 'aktif') as Teacher['status'];
          return {
            id,
            badgeNumber: r.No_Badge || '',
            nip: r.NIP || undefined,
            name: r.Nama_Guru || '',
            gender: r.JK === 'P' ? 'P' : 'L',
            subjects: parseStringListCell(r.Mata_Pelajaran_JSON),
            position: r.Jabatan || undefined,
            assignedClassId: r.Kelas_Wali || undefined,
            phone: r.No_HP || '',
            email: r.Email || undefined,
            address: r.Alamat || undefined,
            photoUrl: photoUrl || undefined,
            qrCodeData: r.QR_Code || r.No_Badge || id,
            status: ['aktif', 'nonaktif', 'pindah', 'pensiun'].includes(statusVal) ? statusVal : 'aktif',
            isAdmin: parseBoolCell(r.Is_Admin, false),
            adminApprovalStatus: (r.Status_Approval_Admin || 'none') as Teacher['adminApprovalStatus'],
            createdDate: r.Tanggal_Dibuat || new Date().toISOString().split('T')[0],
            uploadBatchId: r.Batch_Upload_ID || undefined,
          };
        })
    : fallbackData.teachers;

  const schoolClasses: SchoolClass[] = hasTab(DB_SHEET_TABS.CLASSES)
    ? getRows(DB_SHEET_TABS.CLASSES)
        .filter((r) => r.ID || r.Nama_Kelas)
        .map((r) => ({
          id: r.ID || `cls-${r.Nama_Kelas}`,
          name: r.Nama_Kelas || r.ID || '',
          level: r.Tingkat || undefined,
          academicYear: r.Tahun_Ajaran || undefined,
          walasUserId: r.ID_Wali_Kelas || undefined,
          walasName: r.Nama_Wali_Kelas || undefined,
          notes: r.Catatan || undefined,
          createdAt: r.Dibuat || new Date().toISOString(),
          updatedAt: r.Diperbarui || undefined,
        }))
    : fallbackData.schoolClasses;

  const categories: AttendanceCategory[] = hasTab(DB_SHEET_TABS.CATEGORIES)
    ? getRows(DB_SHEET_TABS.CATEGORIES)
        .filter((r) => r.ID || r.Nama_Kategori)
        .map((r) => ({
          id: r.ID || `cat-${r.Kode || Math.random().toString(36).slice(2, 6)}`,
          name: r.Nama_Kategori || '',
          code: r.Kode || '',
          startTime: r.Jam_Mulai || '07:00',
          endTime: r.Jam_Selesai || '08:00',
          lateToleranceMinutes: parseNumCell(r.Toleransi_Menit, 0),
          activeDays: parseJsonCell<number[]>(r.Hari_Aktif_JSON, [1, 2, 3, 4, 5]),
          isRequired: parseBoolCell(r.Wajib, true),
          type: (['akademik', 'ibadah', 'ekstrakurikuler'].includes(r.Tipe)
            ? r.Tipe
            : 'akademik') as AttendanceCategory['type'],
          description: r.Deskripsi || undefined,
          isActive: parseBoolCell(r.Aktif, true),
        }))
    : fallbackData.categories;

  const attendanceRecords: AttendanceRecord[] = hasTab(DB_SHEET_TABS.ATTENDANCE)
    ? getRows(DB_SHEET_TABS.ATTENDANCE)
        .filter((r) => r.ID || (r.Tanggal && r.NIS))
        .map((r) => ({
          id: r.ID || `att-${r.Tanggal}-${r.NIS}-${r.ID_Kategori || 'cat'}`,
          studentId: r.ID_Siswa || '',
          studentNis: r.NIS || '',
          studentName: r.Nama_Siswa || '',
          classId: r.Kelas || '',
          categoryId: r.ID_Kategori || '',
          categoryName: r.Kategori || '',
          meetingId: r.ID_Pertemuan || undefined,
          meetingTitle: r.Judul_Pertemuan || undefined,
          date: r.Tanggal || '',
          time: r.Waktu || '07:00:00',
          status: (['hadir', 'terlambat', 'izin', 'sakit', 'alpa'].includes(r.Status)
            ? r.Status
            : 'hadir') as AttendanceRecord['status'],
          notes: r.Catatan || undefined,
          method: (['qr_scan', 'manual', 'rfid', 'api_sync'].includes(r.Metode)
            ? r.Metode
            : 'manual') as AttendanceRecord['method'],
          verifiedBy: r.Dicatat_Oleh || 'admin',
          notifiedParent: parseBoolCell(r.Ortu_Dinotifikasi, false),
          parentNotifiedAt: r.Waktu_Notif || undefined,
          uploadBatchId: r.Batch_Upload_ID || undefined,
        }))
    : fallbackData.attendanceRecords;

  const examSubjects: ExamSubject[] = hasTab(DB_SHEET_TABS.EXAM_SUBJECTS)
    ? getRows(DB_SHEET_TABS.EXAM_SUBJECTS)
        .filter((r) => r.ID || r.Nama_Mapel)
        .map((r) => ({
          id: r.ID || `sub-${r.Kode || r.Nama_Mapel}`,
          code: r.Kode || '',
          name: r.Nama_Mapel || '',
          description: r.Deskripsi || undefined,
          teacherUserIds: parseStringListCell(r.ID_Guru_Pengampu_JSON),
          targetScope: (['semua', 'angkatan', 'kelas'].includes(r.Cakupan_Target)
            ? r.Cakupan_Target
            : 'kelas') as ExamSubject['targetScope'],
          gradeLevels: parseStringListCell(r.Tingkat_JSON),
          classIds: parseStringListCell(r.Daftar_Kelas_JSON),
          allowStudentSeeScore: parseBoolCell(r.Izinkan_Lihat_Nilai, false),
          createdAt: r.Dibuat || new Date().toISOString(),
          updatedAt: r.Diperbarui || undefined,
        }))
    : fallbackData.examSubjects;

  const examQuestions: ExamQuestion[] = hasTab(DB_SHEET_TABS.EXAM_QUESTIONS)
    ? getRows(DB_SHEET_TABS.EXAM_QUESTIONS)
        .filter((r) => r.ID || r.Pertanyaan)
        .map((r) => {
          const id = r.ID || `exq-${Math.random().toString(36).slice(2, 9)}`;
          const rawImg = r.URL_Gambar_Eksternal?.trim();
          const imageUrl = rawImg || existingQuestionImgById.get(id);
          return {
            id,
            subject: r.Mata_Pelajaran || '',
            questionCategory: (r.Kategori_Soal === 'remedial' ? 'remedial' : 'reguler') as ExamQuestion['questionCategory'],
            targetClassIds: parseStringListCell(r.Target_Kelas_JSON),
            topic: r.Topik || undefined,
            difficulty: (['mudah', 'sedang', 'sulit'].includes(r.Kesulitan)
              ? r.Kesulitan
              : 'sedang') as ExamQuestion['difficulty'],
            type: (['pg', 'benar_salah', 'isian', 'esai'].includes(r.Tipe_Soal)
              ? r.Tipe_Soal
              : 'pg') as ExamQuestion['type'],
            prompt: r.Pertanyaan || '',
            formulaNote: r.Rumus || undefined,
            imageUrl: imageUrl || undefined,
            options: parseJsonCell<string[]>(r.Opsi_Jawaban_JSON, []),
            correctAnswer: r.Kunci_Jawaban || undefined,
            points: parseNumCell(r.Poin, 10),
            explanation: r.Pembahasan || undefined,
            createdBy: r.Pembuat || 'admin',
            createdAt: r.Dibuat || new Date().toISOString(),
            updatedAt: r.Diperbarui || undefined,
          };
        })
    : fallbackData.examQuestions;

  const exams: ExamConfig[] = hasTab(DB_SHEET_TABS.EXAMS)
    ? getRows(DB_SHEET_TABS.EXAMS)
        .filter((r) => r.ID || r.Judul_Ujian)
        .map((r) => ({
          id: r.ID || `exm-${Math.random().toString(36).slice(2, 9)}`,
          title: r.Judul_Ujian || '',
          subject: r.Mata_Pelajaran || '',
          examCategory: (r.Kategori === 'remedial' ? 'remedial' : 'reguler') as ExamConfig['examCategory'],
          autoSyncSubjectQuestions: parseBoolCell(r.Auto_Sync_Soal, false),
          isFlexibleSchedule: parseBoolCell(r.Jadwal_Fleksibel, false),
          isUntimedDuration: parseBoolCell(r.Tanpa_Batas_Waktu, false),
          eligibleStudentIds: parseStringListCell(r.Siswa_Eligible_JSON),
          remedialPassingGrade: parseOptionalNumCell(r.KKM_Remedial),
          description: r.Deskripsi || undefined,
          instructions: r.Instruksi || undefined,
          targetGradeLevels: parseStringListCell(r.Tingkat_Target_JSON),
          targetClassIds: parseStringListCell(r.Kelas_Target_JSON),
          scheduledStart: r.Mulai || '',
          scheduledEnd: r.Selesai || '',
          durationMinutes: parseNumCell(r.Durasi_Menit, 60),
          token: r.Token || '',
          requireToken: parseBoolCell(r.Wajib_Token, false),
          shuffleQuestions: parseBoolCell(r.Acak_Soal, false),
          shuffleOptions: parseBoolCell(r.Acak_Opsi, false),
          maxViolations: parseNumCell(r.Maks_Pelanggaran, 3),
          violationAutoAction: (r.Aksi_Otomatis === 'auto_submit' ? 'auto_submit' : 'lock') as ExamConfig['violationAutoAction'],
          requireFullscreen: parseBoolCell(r.Wajib_Fullscreen, true),
          enableWebcamSnapshot: parseBoolCell(r.Wajib_Webcam, false),
          showResultToStudent: parseBoolCell(r.Tampil_Hasil, true),
          questionIds: parseStringListCell(r.ID_Soal_JSON),
          status: (['draft', 'aktif', 'selesai'].includes(r.Status) ? r.Status : 'draft') as ExamConfig['status'],
          createdBy: r.ID_Pembuat || '',
          createdByName: r.Nama_Pembuat || 'Admin',
          createdAt: r.Dibuat || new Date().toISOString(),
          updatedAt: r.Diperbarui || undefined,
        }))
    : fallbackData.exams;

  const examAttempts: ExamAttempt[] = hasTab(DB_SHEET_TABS.EXAM_ATTEMPTS)
    ? getRows(DB_SHEET_TABS.EXAM_ATTEMPTS)
        .filter((r) => r.ID || (r.ID_Ujian && r.ID_Siswa))
        .map((r) => {
          const id = r.ID || `exa-${r.ID_Ujian}__${r.ID_Siswa}`;
          return {
            id,
            examId: r.ID_Ujian || '',
            studentId: r.ID_Siswa || '',
            studentNis: r.NIS || '',
            studentName: r.Nama_Siswa || '',
            classId: r.Kelas || '',
            status: (['belum_login', 'online', 'sedang_mengerjakan', 'selesai', 'terkunci', 'offline'].includes(r.Status)
              ? r.Status
              : 'selesai') as ExamAttempt['status'],
            deviceLabel: r.Perangkat || undefined,
            startedAt: r.Mulai || undefined,
            submittedAt: r.Selesai || undefined,
            extraTimeMinutes: parseNumCell(r.Ekstra_Menit, 0),
            answers: parseJsonCell<Record<string, string>>(r.Jawaban_JSON, {}),
            flaggedQuestionIds: [],
            manualScores: parseJsonCell<Record<string, number>>(r.Skor_Manual_JSON, {}),
            teacherNotes: parseJsonCell<Record<string, string>>(r.Catatan_Guru_JSON, {}),
            autoScore: parseNumCell(r.Skor_Otomatis, 0),
            manualScore: parseNumCell(r.Skor_Manual, 0),
            totalScore: parseNumCell(r.Total_Skor, 0),
            maxPossibleScore: parseNumCell(r.Skor_Maks, 0),
            finalGradePercent: parseNumCell(r.Nilai_Akhir_Persen, 0),
            violationsCount: parseNumCell(r.Jml_Pelanggaran, 0),
            totalAwaySeconds: parseNumCell(r.Lama_Keluar_Detik, 0),
            suspicionScore: parseNumCell(r.Skor_Kecurigaan, 0),
            violations: parseJsonCell(r.Log_Pelanggaran_JSON, []),
            activityLogs: parseJsonCell(r.Log_Aktivitas_JSON, []),
            teacherWarningMessage: r.Peringatan_Guru || undefined,
            lockedReason: r.Alasan_Terkunci || undefined,
            lastWebcamSnapshotDataUrl: existingAttemptSnapById.get(id),
            updatedAt: r.Diperbarui || new Date().toISOString(),
          };
        })
    : fallbackData.examAttempts;

  const remedialRecords: RemedialRecord[] = hasTab(DB_SHEET_TABS.REMEDIAL)
    ? getRows(DB_SHEET_TABS.REMEDIAL)
        .filter((r) => r.ID || (r.Nama_Siswa && r.Mata_Pelajaran))
        .map((r) => ({
          id: r.ID || `rem-${Math.random().toString(36).slice(2, 10)}`,
          no: r.No || undefined,
          studentId: r.ID_Siswa || undefined,
          studentNis: r.NIS || undefined,
          studentName: r.Nama_Siswa || '',
          classId: r.Kelas || undefined,
          subject: r.Mata_Pelajaran || '',
          score: parseNumCell(r.Nilai, 0),
          violation: r.Pelanggaran || '-',
          notes: r.Catatan || undefined,
          inputMethod: (['manual', 'excel', 'json'].includes(r.Metode_Input)
            ? r.Metode_Input
            : 'manual') as RemedialRecord['inputMethod'],
          createdBy: r.Diinput_Oleh || 'Admin',
          createdByUserId: r.ID_Pembuat || undefined,
          createdAt: r.Dibuat || new Date().toISOString(),
          updatedAt: r.Diperbarui || undefined,
        }))
    : fallbackData.remedialRecords;

  const semesterRanks: SemesterRankRecord[] = hasTab(DB_SHEET_TABS.SEMESTER_RANKS)
    ? getRows(DB_SHEET_TABS.SEMESTER_RANKS)
        .filter((r) => r.ID || (r.Period_Key && r.ID_Siswa))
        .map((r) => ({
          id: r.ID || `${r.Period_Key}__${r.ID_Siswa}`,
          periodKey: r.Period_Key || '',
          academicYear: r.Tahun_Ajaran || '',
          semester: r.Semester === 'Genap' ? 'Genap' : 'Ganjil',
          studentId: r.ID_Siswa || '',
          studentNis: r.NIS || '',
          studentName: r.Nama_Siswa || '',
          classId: r.Kelas || '',
          gradeLevel: r.Tingkat || '',
          rankKelas: parseOptionalNumCell(r.Peringkat_Kelas) ?? null,
          rankAngkatan: parseOptionalNumCell(r.Peringkat_Angkatan) ?? null,
          notes: r.Catatan || undefined,
          updatedAt: r.Diperbarui || new Date().toISOString(),
          updatedBy: r.Diperbarui_Oleh || 'Admin',
          updatedByRole: (r.Peran_Pengubah || undefined) as SemesterRankRecord['updatedByRole'],
        }))
    : fallbackData.semesterRanks;

  const announcements: SharedAnnouncement[] = hasTab(DB_SHEET_TABS.ANNOUNCEMENTS)
    ? getRows(DB_SHEET_TABS.ANNOUNCEMENTS)
        .filter((r) => r.ID || r.Judul)
        .map((r) => ({
          id: r.ID || `ann-${Math.random().toString(36).slice(2, 8)}`,
          title: r.Judul || '',
          content: r.Isi_Pengumuman || '',
          category: (['pengumuman', 'catatan_piket', 'evaluasi', 'jadwal'].includes(r.Kategori)
            ? r.Kategori
            : 'pengumuman') as SharedAnnouncement['category'],
          priority: (['normal', 'penting', 'mendesak'].includes(r.Prioritas)
            ? r.Prioritas
            : 'normal') as SharedAnnouncement['priority'],
          targetClassId: r.Target_Kelas || undefined,
          isPinned: parseBoolCell(r.Disematkan, false),
          authorUsername: r.Username_Penulis || 'admin',
          authorName: r.Nama_Penulis || 'Admin',
          authorRole: (r.Peran_Penulis || 'super_admin') as SharedAnnouncement['authorRole'],
          createdAt: r.Dibuat || new Date().toISOString(),
          updatedAt: r.Diperbarui || undefined,
        }))
    : fallbackData.announcements;

  const studentPersonalAnnouncements: Record<string, StudentPersonalAnnouncement> = hasTab(
    DB_SHEET_TABS.PERSONAL_ANNOUNCEMENTS
  )
    ? Object.fromEntries(
        getRows(DB_SHEET_TABS.PERSONAL_ANNOUNCEMENTS)
          .filter((r) => r.ID_Siswa)
          .map((r) => [
            r.ID_Siswa,
            {
              id: r.ID_Siswa,
              studentId: r.ID_Siswa,
              studentNis: r.NIS || '',
              studentName: r.Nama_Siswa || '',
              classId: r.Kelas || '',
              title: r.Judul || '',
              content: r.Isi_Pesan || '',
              updatedAt: r.Diperbarui || new Date().toISOString(),
              updatedBy: r.Diperbarui_Oleh || 'Admin',
            } satisfies StudentPersonalAnnouncement,
          ])
      )
    : fallbackData.studentPersonalAnnouncements || {};

  const organizations: StudentOrganization[] = hasTab(DB_SHEET_TABS.ORGANIZATIONS)
    ? getRows(DB_SHEET_TABS.ORGANIZATIONS)
        .filter((r) => r.ID || r.Nama_Organisasi)
        .map((r) => ({
          id: r.ID || `org-${Math.random().toString(36).slice(2, 8)}`,
          name: r.Nama_Organisasi || '',
          description: r.Deskripsi || undefined,
          memberStudentIds: parseStringListCell(r.Daftar_ID_Anggota_JSON),
          meetings: parseJsonCell(r.Pertemuan_JSON, []),
          createdAt: r.Dibuat || new Date().toISOString().split('T')[0],
        }))
    : fallbackData.organizations;

  const existingAvatarByUserId = new Map(
    (fallbackData.users || []).filter((u) => u.avatar).map((u) => [u.id, u.avatar!])
  );
  const users: User[] = hasTab(DB_SHEET_TABS.ADMIN_USERS)
    ? getRows(DB_SHEET_TABS.ADMIN_USERS)
        .filter((r) => r.ID || r.Username)
        .map((r) => {
          const id = r.ID || `usr-${r.Username}`;
          return {
            id,
            username: r.Username || '',
            name: r.Nama || '',
            role: (r.Peran || 'guru') as User['role'],
            isAdmin: parseBoolCell(r.Is_Admin, false),
            approvalStatus: (r.Status_Approval || undefined) as User['approvalStatus'],
            allowedMenus: parseStringListCell(r.Menu_Diizinkan_JSON),
            passwordHash: r.Password_Hash || undefined,
            email: r.Email || undefined,
            assignedClassId: r.Kelas_Wali || undefined,
            avatar: existingAvatarByUserId.get(id),
            createdAt: r.Dibuat || undefined,
          };
        })
    : fallbackData.users || [];

  let studentAccounts = fallbackData.studentAccounts;
  let teacherAccounts = fallbackData.teacherAccounts;
  if (hasTab(DB_SHEET_TABS.PORTAL_ACCOUNTS)) {
    const nextStu: Record<string, StudentAccountRecord> = {};
    const nextTch: Record<string, TeacherAccountRecord> = {};
    getRows(DB_SHEET_TABS.PORTAL_ACCOUNTS)
      .filter((r) => r.ID_Pemilik)
      .forEach((r) => {
        if (r.Tipe_Akun === 'guru') {
          const prev = fallbackData.teacherAccounts[r.ID_Pemilik];
          nextTch[r.ID_Pemilik] = {
            ...(prev || {}),
            id: r.ID_Pemilik,
            teacherId: r.ID_Pemilik,
            passwordHash: r.Password_Hash || undefined,
            isCustomPassword: parseBoolCell(r.Custom_Password, false),
            allowedMenus: parseStringListCell(r.Menu_Diizinkan_JSON),
            lastLoginAt: r.Login_Terakhir || undefined,
            lastSeenAt: r.Aktif_Terakhir || undefined,
            updatedAt: r.Diperbarui || undefined,
          };
        } else {
          const prev = fallbackData.studentAccounts[r.ID_Pemilik];
          nextStu[r.ID_Pemilik] = {
            ...(prev || {}),
            id: r.ID_Pemilik,
            studentId: r.ID_Pemilik,
            passwordHash: r.Password_Hash || undefined,
            isCustomPassword: parseBoolCell(r.Custom_Password, false),
            allowedMenus: parseStringListCell(r.Menu_Diizinkan_JSON),
            lastLoginAt: r.Login_Terakhir || undefined,
            lastSeenAt: r.Aktif_Terakhir || undefined,
            updatedAt: r.Diperbarui || undefined,
          };
        }
      });
    studentAccounts = nextStu;
    teacherAccounts = nextTch;
  }

  const uploads: SharedUploadBatch[] = hasTab(DB_SHEET_TABS.UPLOADS)
    ? getRows(DB_SHEET_TABS.UPLOADS)
        .filter((r) => r.ID || r.Judul)
        .map((r) => ({
          id: r.ID || `upl-${Math.random().toString(36).slice(2, 8)}`,
          title: r.Judul || '',
          fileName: r.Nama_File || '',
          dataType: (['students', 'attendance', 'document'].includes(r.Tipe_Data)
            ? r.Tipe_Data
            : 'document') as SharedUploadBatch['dataType'],
          recordCount: parseNumCell(r.Jumlah_Data, 0),
          targetIds: parseStringListCell(r.Target_IDs_JSON),
          uploadedBy: r.Pengunggah || 'admin',
          uploadedByName: r.Nama_Pengunggah || 'Admin',
          uploadedAt: r.Waktu_Upload || new Date().toISOString(),
          notes: r.Catatan || undefined,
          summaryPreview: r.Ringkasan || undefined,
        }))
    : fallbackData.uploads || [];

  let letterhead = fallbackData.letterhead;
  let remedialConfig = fallbackData.remedialConfig;
  let studentPortalConfig = fallbackData.studentPortalConfig;
  let teacherPortalConfig = fallbackData.teacherPortalConfig;
  let menuOrderConfig = fallbackData.menuOrderConfig;

  if (hasTab(DB_SHEET_TABS.CONFIG)) {
    for (const row of getRows(DB_SHEET_TABS.CONFIG)) {
      const key = row.Kunci_Konfigurasi;
      if (key === 'letterhead') {
        const parsedLh = parseJsonCell<Partial<LetterheadConfig>>(row.Nilai_JSON, {});
        if (parsedLh.schoolName) {
          letterhead = {
            ...fallbackData.letterhead,
            ...parsedLh,
            customLogoUrl:
              parsedLh.customLogoUrl || fallbackData.letterhead.customLogoUrl || '',
          };
        }
      } else if (key === 'remedialConfig') {
        remedialConfig = parseJsonCell<RemedialConfig>(row.Nilai_JSON, fallbackData.remedialConfig);
      } else if (key === 'studentPortalConfig') {
        studentPortalConfig = parseJsonCell<StudentPortalConfig>(
          row.Nilai_JSON,
          fallbackData.studentPortalConfig
        );
      } else if (key === 'teacherPortalConfig') {
        teacherPortalConfig = parseJsonCell<TeacherPortalConfig>(
          row.Nilai_JSON,
          fallbackData.teacherPortalConfig
        );
      } else if (key === 'menuOrderConfig') {
        menuOrderConfig = parseJsonCell<MenuOrderConfig | undefined>(
          row.Nilai_JSON,
          fallbackData.menuOrderConfig
        );
      }
    }
  }

  const tabCounts: Record<string, number> = {};
  let totalRows = 0;
  for (const spec of presentSpecs) {
    const count = getRows(spec.tabName).length;
    tabCounts[spec.tabName] = count;
    totalRows += count;
  }

  const payload: DatabaseBackupPayload = {
    schemaVersion: '1.0-sheets-db',
    backupId: `sheets_pull_${Date.now()}`,
    schoolName: letterhead.schoolName || options.schoolName || 'SMA IT AL ITTIHAD',
    exportedAt: new Date().toISOString(),
    exportedBy: options.pulledBy,
    mode: 'compact_no_images',
    counts: {
      students: students.length,
      attendanceRecords: attendanceRecords.length,
      teachers: teachers.length,
      examQuestions: examQuestions.length,
      exams: exams.length,
      examAttempts: examAttempts.length,
      remedialRecords: remedialRecords.length,
    },
    data: {
      students,
      attendanceRecords,
      categories,
      teachers,
      schoolClasses,
      examSubjects,
      examQuestions,
      exams,
      examAttempts,
      remedialRecords,
      remedialConfig,
      announcements,
      organizations,
      letterhead,
      semesterRanks,
      studentAccounts,
      teacherAccounts,
      studentPortalConfig,
      teacherPortalConfig,
      users,
      uploads,
      studentPersonalAnnouncements,
      menuOrderConfig,
    },
  };

  return {
    payload,
    tabCounts,
    totalRows,
    pulledTabsCount: presentSpecs.length,
    spreadsheetTitle: meta.title,
  };
}
