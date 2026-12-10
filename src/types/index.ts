export type UserRole = 'super_admin' | 'guru' | 'staf_tu' | 'walas' | 'siswa';

export interface UserSessionInfo {
  sessionId: string;
  isActive: boolean;
  isSplitScreen: boolean;
  deviceLabel: string;
  screenInfo?: string;
  currentTab?: string;
  currentTabLabel?: string;
  currentPageDetail?: string;
  lastSeenAt: string;
}

export interface User {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  studentId?: string;
  teacherId?: string;
  assignedClassId?: string;
  isAdmin?: boolean;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  allowedMenus?: string[];
  passwordHash?: string;
  email?: string;
  avatar?: string;
  createdAt?: string;
  lastLoginAt?: string;
  isOnline?: boolean;
  isSplitScreen?: boolean;
  lastSeenAt?: string;
  activeSessionId?: string;
  currentTab?: string;
  currentTabLabel?: string;
  activeSessions?: Record<string, UserSessionInfo>;
}

export interface OrganizationMeeting {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  location?: string;
  notes?: string;
  createdAt: string;
}

export interface StudentOrganization {
  id: string;
  name: string;
  description?: string;
  memberStudentIds: string[];
  meetings?: OrganizationMeeting[];
  createdAt: string;
}

export type AttendanceStatus = 'hadir' | 'terlambat' | 'izin' | 'sakit' | 'alpa';

export interface AttendanceCategory {
  id: string;
  name: string;
  code: string; // e.g. 'PAGI', 'DZUHUR', 'ASHAR', 'PRAMUKA', 'TAHFIDZ'
  startTime: string; // "06:45"
  endTime: string;   // "07:30"
  lateToleranceMinutes: number; // e.g. 15 mins after startTime
  activeDays: number[]; // 0 = Sunday, 1 = Monday ... 6 = Saturday
  isRequired: boolean;
  type: 'akademik' | 'ibadah' | 'ekstrakurikuler';
  description?: string;
  isActive: boolean;
}

export interface Student {
  id: string;
  nis: string;
  nisn: string;
  name: string;
  gender: 'L' | 'P';
  classId: string; // e.g. 'XII 1', 'X-1', 'XI-IPA 1'
  parentName: string;
  parentPhone: string; // for WhatsApp notification
  address?: string;
  photoUrl?: string;
  qrCodeData: string; // unique token / NISN
  status: 'aktif' | 'nonaktif' | 'mutasi' | 'lulus';
  graduationYear?: string;
  graduationNote?: string;
  createdDate: string;
  uploadBatchId?: string;
}

export interface SchoolClass {
  id: string;
  name: string;
  level?: string;
  academicYear?: string;
  walasUserId?: string;
  walasName?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentNis: string;
  studentName: string;
  classId: string;
  categoryId: string; // references AttendanceCategory or org-*
  categoryName: string;
  meetingId?: string;
  meetingTitle?: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  status: AttendanceStatus;
  notes?: string;
  method: 'qr_scan' | 'manual' | 'rfid' | 'api_sync';
  verifiedBy: string; // username
  notifiedParent: boolean;
  parentNotifiedAt?: string;
  uploadBatchId?: string;
}

export interface SharedUploadBatch {
  id: string;
  title: string;
  fileName: string;
  dataType: 'students' | 'attendance' | 'document';
  recordCount: number;
  targetIds: string[]; // IDs of students or attendance records created/updated by this batch
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
  notes?: string;
  summaryPreview?: string;
}

export type AnnouncementPriority = 'normal' | 'penting' | 'mendesak';

export type AnnouncementCategory = 'pengumuman' | 'catatan_piket' | 'evaluasi' | 'jadwal';

export interface SharedAnnouncement {
  id: string;
  title: string;
  content: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  targetClassId?: string;
  isPinned: boolean;
  authorUsername: string;
  authorName: string;
  authorRole: UserRole;
  createdAt: string;
  updatedAt?: string;
}

export type AdminAlertType =
  | 'membagi_layar'
  | 'keluar_browser'
  | 'buat_tab_baru'
  | 'keluar_aplikasi'
  | 'kembali_aktif'
  | 'login_ganda'
  | 'pindah_tab'
  | 'logout';

export interface AdminPresenceAlert {
  id: string;
  userId: string;
  username?: string;
  userName: string;
  userRole: UserRole;
  assignedClassId?: string;
  type: AdminAlertType;
  message: string;
  deviceLabel?: string;
  screenInfo?: string;
  fromTab?: string;
  toTab?: string;
  sessionId?: string;
  activeSessionCount?: number;
  createdAt: string;
  isRead?: boolean;
}

export interface NotificationLog {
  id: string;
  studentId: string;
  studentName: string;
  parentPhone: string;
  parentName: string;
  type: AttendanceStatus;
  date: string;
  message: string;
  status: 'sent' | 'pending' | 'failed';
  sentAt?: string;
}

export interface ApiSyncConfig {
  apiUrl: string;
  apiKey: string;
  schoolCode: string;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  lastSyncTime?: string;
  syncStatus: 'idle' | 'syncing' | 'success' | 'error';
  lastSyncMessage?: string;
}

export interface SyncLog {
  id: string;
  timestamp: string;
  status: 'success' | 'warning' | 'error';
  recordsSent: number;
  recordsReceived: number;
  message: string;
}

export interface LetterheadConfig {
  yayasanName: string;
  schoolName: string;
  motto: string;
  npsn: string;
  nss: string;
  accreditation: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  headmasterName: string;
  headmasterNip: string;
  counselorName: string;
  counselorNiy: string;
  customLogoUrl?: string;
}

export interface ExportCustomOptions {
  includeNis: boolean;
  includeNisn: boolean;
  includeClass: boolean;
  includeHadir: boolean;
  includeTerlambat: boolean;
  includeIzin: boolean;
  includeSakit: boolean;
  includeAlpa: boolean;
  includePercentage: boolean;
  includeNotes: boolean;
  reportTitle: string;
  periodLabel: string;
}

export type StudentEditableField =
  | 'name'
  | 'nis'
  | 'classId'
  | 'nisn'
  | 'gender'
  | 'parentName'
  | 'parentPhone'
  | 'address'
  | 'photoUrl';

export interface StudentAccountRecord {
  id: string; // same as studentId
  studentId: string;
  passwordHash?: string;
  isCustomPassword?: boolean;
  allowedMenus?: string[]; // optional per-student menu overrides
  isOnline?: boolean;
  isSplitScreen?: boolean;
  currentTab?: string;
  currentTabLabel?: string;
  currentPageDetail?: string;
  lastLoginAt?: string;
  lastSeenAt?: string;
  activeSessionId?: string;
  activeSessions?: Record<string, UserSessionInfo>;
  updatedAt?: string;
}

export interface StudentPortalConfig {
  editableFields: StudentEditableField[];
  allowedStudentMenus?: string[]; // menus enabled for all siswa by admin/super_admin
  remedialMenuConfigured?: boolean;
  adminNotificationsEnabled?: boolean;
  activityRecordingEnabled?: boolean;
  studentMonitoringEnabled?: boolean;
  globalAnnouncementTitle?: string;
  globalAnnouncementContent?: string;
  globalAnnouncementUpdatedAt?: string;
  globalAnnouncementAuthor?: string;
}

export interface Teacher {
  id: string;
  badgeNumber: string; // No Badge (login username, default password & QR/Barcode)
  nip?: string; // NIP / NIY / NUPTK
  name: string;
  gender: 'L' | 'P';
  subjects: string[]; // Mata pelajaran yang diampu
  position?: string; // Jabatan / tugas tambahan (e.g. Guru Mapel, Wali Kelas, Waka)
  assignedClassId?: string; // Kelas Binaan jika merangkap Wali Kelas
  phone: string;
  email?: string;
  address?: string;
  photoUrl?: string;
  qrCodeData: string; // badgeNumber.trim()
  status: 'aktif' | 'nonaktif' | 'pindah' | 'pensiun';
  isAdmin?: boolean;
  adminApprovalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  createdDate: string;
  uploadBatchId?: string;
}

export type TeacherEditableField =
  | 'name'
  | 'nip'
  | 'gender'
  | 'subjects'
  | 'position'
  | 'phone'
  | 'email'
  | 'address'
  | 'photoUrl';

export interface TeacherAccountRecord {
  id: string; // same as teacherId
  teacherId: string;
  passwordHash?: string;
  isCustomPassword?: boolean;
  allowedMenus?: string[]; // optional per-teacher menu overrides
  isOnline?: boolean;
  isSplitScreen?: boolean;
  currentTab?: string;
  currentTabLabel?: string;
  lastLoginAt?: string;
  lastSeenAt?: string;
  activeSessionId?: string;
  activeSessions?: Record<string, UserSessionInfo>;
  updatedAt?: string;
}

export interface TeacherPortalConfig {
  editableFields: TeacherEditableField[];
  allowedTeacherMenus?: string[];
}

export interface MenuOrderConfig {
  menuOrder: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface StudentPersonalAnnouncement {
  id: string; // same as studentId
  studentId: string;
  studentNis: string;
  studentName: string;
  classId: string;
  title: string;
  content: string;
  updatedAt: string;
  updatedBy: string;
}

export type ExamQuestionType = 'pg' | 'benar_salah' | 'isian' | 'esai';

export type ExamDifficulty = 'mudah' | 'sedang' | 'sulit';

export type ExamCategory = 'reguler' | 'remedial';

export interface ExamQuestion {
  id: string;
  subject: string;
  questionCategory?: ExamCategory;
  targetClassIds?: string[];
  topic?: string;
  difficulty: ExamDifficulty;
  type: ExamQuestionType;
  prompt: string;
  formulaNote?: string;
  imageUrl?: string;
  options?: string[];
  correctAnswer?: string;
  points: number;
  explanation?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export type ExamAutoAction = 'lock' | 'auto_submit';

export type ExamStatus = 'draft' | 'aktif' | 'selesai';

export interface ExamConfig {
  id: string;
  title: string;
  subject: string;
  examCategory?: ExamCategory;
  autoSyncSubjectQuestions?: boolean;
  isFlexibleSchedule?: boolean;
  isUntimedDuration?: boolean;
  eligibleStudentIds?: string[];
  remedialPassingGrade?: number;
  description?: string;
  instructions?: string;
  targetGradeLevels?: string[];
  targetClassIds: string[];
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  token: string;
  requireToken: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  maxViolations: number;
  violationAutoAction: ExamAutoAction;
  requireFullscreen: boolean;
  enableWebcamSnapshot: boolean;
  showResultToStudent: boolean;
  questionIds: string[];
  status: ExamStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
}

export type ExamAttemptStatus =
  | 'belum_login'
  | 'online'
  | 'sedang_mengerjakan'
  | 'selesai'
  | 'terkunci'
  | 'offline';

export type ExamViolationType =
  | 'pindah_tab'
  | 'kehilangan_fokus'
  | 'keluar_fullscreen'
  | 'split_screen'
  | 'salin_tempel_klik_kanan'
  | 'shortcut_terlarang'
  | 'login_ganda'
  | 'refresh_putus_koneksi'
  | 'perubahan_layar'
  | 'webcam_tertolak';

export interface ExamViolationLog {
  id: string;
  timestamp: string;
  type: ExamViolationType;
  label: string;
  detail: string;
  durationSeconds?: number;
  severity: 'ringan' | 'sedang' | 'berat';
}

export interface ExamActivityLog {
  id: string;
  timestamp: string;
  actor: 'siswa' | 'guru' | 'sistem';
  action: string;
  detail: string;
}

export interface ExamAttempt {
  id: string; // exa-${examId}__${studentId}
  examId: string;
  studentId: string;
  studentNis: string;
  studentName: string;
  classId: string;
  status: ExamAttemptStatus;
  activeSessionId?: string;
  deviceLabel?: string;
  startedAt?: string;
  submittedAt?: string;
  lastHeartbeatAt?: string;
  extraTimeMinutes: number;
  remainingSecondsEstimate?: number;
  currentQuestionNumber?: number;
  currentQuestionId?: string;
  questionOrder?: string[];
  optionOrders?: Record<string, number[]>;
  answers: Record<string, string>;
  flaggedQuestionIds: string[];
  manualScores: Record<string, number>;
  teacherNotes?: Record<string, string>;
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxPossibleScore: number;
  finalGradePercent: number;
  violationsCount: number;
  totalAwaySeconds: number;
  suspicionScore: number;
  violations: ExamViolationLog[];
  activityLogs: ExamActivityLog[];
  teacherWarningMessage?: string;
  teacherWarningSentAt?: string;
  teacherWarningDismissedAt?: string;
  forceSubmittedBy?: string;
  lockedReason?: string;
  lastWebcamSnapshotAt?: string;
  lastWebcamSnapshotDataUrl?: string;
  updatedAt: string;
}

export type ExamSubjectTargetScope = 'semua' | 'angkatan' | 'kelas';

export interface ExamSubject {
  id: string;
  code: string;
  name: string;
  description?: string;
  teacherUserIds: string[];
  targetScope?: ExamSubjectTargetScope;
  gradeLevels?: string[];
  classIds: string[];
  allowStudentSeeScore?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface SemesterRankRecord {
  id: string; // `${periodKey}__${studentId}`
  periodKey: string; // e.g. '2025_2026_ganjil'
  academicYear: string; // e.g. '2025/2026'
  semester: 'Ganjil' | 'Genap';
  studentId: string;
  studentNis: string;
  studentName: string;
  classId: string;
  gradeLevel: string; // e.g. 'X', 'XI', 'XII'
  rankKelas?: number | null;
  rankAngkatan?: number | null;
  notes?: string;
  updatedAt: string;
  updatedBy: string;
  updatedByRole?: UserRole;
}

export type RemedialInputMethod = 'manual' | 'excel' | 'json';

export interface RemedialRecord {
  id: string;
  no?: number | string;
  studentId?: string;
  studentNis?: string;
  studentName: string;
  classId?: string;
  subject: string;
  score: number;
  violation: string;
  notes?: string;
  inputMethod: RemedialInputMethod;
  createdBy: string;
  createdByUserId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RemedialConfig {
  defaultPassingGrade: number;
  subjectPassingGrades?: Record<string, number>;
  updatedAt?: string;
  updatedBy?: string;
}

