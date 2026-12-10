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

export const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const CONFIG_STORAGE_KEY = 'alittihad_gsheets_backup_cfg_v1';
const CHUNK_SIZE = 40_000; // Well below Google Sheets 50,000 char/cell limit

export const SHEET_TABS = {
  BACKUP_JSON: 'Backup_JSON',
  REKAP_PRESENSI: 'Rekap_Presensi',
  NILAI_UJIAN: 'Nilai_Ujian',
  DATA_REMEDIAL: 'Data_Remedial',
  MASTER_SISWA: 'Master_Siswa',
  MASTER_GURU: 'Master_Guru',
} as const;

export interface GoogleSheetsSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  autoBackupEnabled: boolean;
  autoBackupIntervalMinutes: number;
  excludeHeavyImagesInBackup: boolean;
  autoSheetsDbSyncEnabled?: boolean;
  autoSheetsDbSyncIntervalMinutes?: number;
  lastBackupAt?: string;
  lastBackupSummary?: string;
  lastReportExportAt?: string;
  lastSheetsDbPushAt?: string;
  lastSheetsDbPushSummary?: string;
  lastSheetsDbPullAt?: string;
}

export const PRIMARY_GOOGLE_SHEET_ID = '1Z3Nc21LTm3H90e8kpmnTcG2uGnzGbfXORMxdlwuGwPs';
export const PRIMARY_GOOGLE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1Z3Nc21LTm3H90e8kpmnTcG2uGnzGbfXORMxdlwuGwPs/edit?gid=0#gid=0';

export const DEFAULT_GSHEETS_CONFIG: GoogleSheetsSyncConfig = {
  spreadsheetId: PRIMARY_GOOGLE_SHEET_ID,
  spreadsheetTitle: 'Database Utama SMA IT AL ITTIHAD',
  spreadsheetUrl: PRIMARY_GOOGLE_SHEET_URL,
  autoBackupEnabled: false,
  autoBackupIntervalMinutes: 60,
  excludeHeavyImagesInBackup: true,
  autoSheetsDbSyncEnabled: false,
  autoSheetsDbSyncIntervalMinutes: 30,
};

export function loadGoogleSheetsConfig(): GoogleSheetsSyncConfig {
  try {
    const raw = window.localStorage?.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_GSHEETS_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GoogleSheetsSyncConfig>;
    const hasCustomSheet = Boolean(parsed.spreadsheetId && parsed.spreadsheetId.trim());
    return {
      ...DEFAULT_GSHEETS_CONFIG,
      ...parsed,
      spreadsheetId: hasCustomSheet
        ? parsed.spreadsheetId!.trim()
        : PRIMARY_GOOGLE_SHEET_ID,
      spreadsheetTitle: hasCustomSheet
        ? parsed.spreadsheetTitle || DEFAULT_GSHEETS_CONFIG.spreadsheetTitle
        : DEFAULT_GSHEETS_CONFIG.spreadsheetTitle,
      spreadsheetUrl: hasCustomSheet
        ? parsed.spreadsheetUrl ||
          `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId!.trim()}/edit`
        : PRIMARY_GOOGLE_SHEET_URL,
    };
  } catch {
    return DEFAULT_GSHEETS_CONFIG;
  }
}

export function saveGoogleSheetsConfig(cfg: GoogleSheetsSyncConfig): void {
  try {
    window.localStorage?.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore localStorage failures
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return trimmed;
}

export interface DatabaseBackupPayload {
  schemaVersion: string;
  backupId: string;
  schoolName: string;
  exportedAt: string;
  exportedBy: string;
  mode: 'full' | 'compact_no_images';
  counts: {
    students: number;
    attendanceRecords: number;
    teachers: number;
    examQuestions: number;
    exams: number;
    examAttempts: number;
    remedialRecords: number;
  };
  data: {
    students: Student[];
    attendanceRecords: AttendanceRecord[];
    categories: AttendanceCategory[];
    teachers: Teacher[];
    schoolClasses: SchoolClass[];
    examSubjects: ExamSubject[];
    examQuestions: ExamQuestion[];
    exams: ExamConfig[];
    examAttempts: ExamAttempt[];
    remedialRecords: RemedialRecord[];
    remedialConfig: RemedialConfig;
    announcements: SharedAnnouncement[];
    organizations: StudentOrganization[];
    letterhead: LetterheadConfig;
    semesterRanks: SemesterRankRecord[];
    studentAccounts: Record<string, StudentAccountRecord>;
    teacherAccounts: Record<string, TeacherAccountRecord>;
    studentPortalConfig: StudentPortalConfig;
    teacherPortalConfig: TeacherPortalConfig;
    users?: User[];
    uploads?: SharedUploadBatch[];
    studentPersonalAnnouncements?: Record<string, StudentPersonalAnnouncement>;
    menuOrderConfig?: MenuOrderConfig;
  };
}

export interface SheetBackupEntry {
  rowNumber: number;
  backupId: string;
  exportedAt: string;
  exportedBy: string;
  mode: string;
  studentsCount: number;
  attendanceCount: number;
  teachersCount: number;
  examsCount: number;
  remedialCount: number;
  sizeKb: number;
  chunks: string[];
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

export interface ReportExportSelection {
  presensi: boolean;
  ujian: boolean;
  remedial: boolean;
  siswa: boolean;
  guru: boolean;
}

export interface PayloadFootprintItem {
  key: string;
  label: string;
  count: number;
  totalKb: number;
  heavyImagesCount: number;
  heavyImagesKb: number;
}

export interface PayloadFootprintSummary {
  totalKb: number;
  totalHeavyImagesKb: number;
  items: PayloadFootprintItem[];
}

function byteSizeKb(value: unknown): number {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    return Math.round((new Blob([str]).size / 1024) * 10) / 10;
  } catch {
    return 0;
  }
}

export function auditPayloadFootprint(data: DatabaseBackupPayload['data']): PayloadFootprintSummary {
  const studentImgs = data.students.filter(
    (s) => s.photoUrl && s.photoUrl.startsWith('data:image')
  );
  const teacherImgs = data.teachers.filter(
    (t) => t.photoUrl && t.photoUrl.startsWith('data:image')
  );
  const questionImgs = data.examQuestions.filter(
    (q) => q.imageUrl && q.imageUrl.startsWith('data:image')
  );
  const attemptSnapshots = data.examAttempts.filter(
    (a) => a.lastWebcamSnapshotDataUrl && a.lastWebcamSnapshotDataUrl.startsWith('data:image')
  );
  const letterheadHasLogo = Boolean(
    data.letterhead.customLogoUrl && data.letterhead.customLogoUrl.startsWith('data:image')
  );

  const items: PayloadFootprintItem[] = [
    {
      key: 'students',
      label: 'Data Siswa & Foto',
      count: data.students.length,
      totalKb: byteSizeKb(data.students),
      heavyImagesCount: studentImgs.length,
      heavyImagesKb: byteSizeKb(studentImgs.map((s) => s.photoUrl || '')),
    },
    {
      key: 'teachers',
      label: 'Data Guru & Foto',
      count: data.teachers.length,
      totalKb: byteSizeKb(data.teachers),
      heavyImagesCount: teacherImgs.length,
      heavyImagesKb: byteSizeKb(teacherImgs.map((t) => t.photoUrl || '')),
    },
    {
      key: 'examQuestions',
      label: 'Bank Soal & Gambar Soal',
      count: data.examQuestions.length,
      totalKb: byteSizeKb(data.examQuestions),
      heavyImagesCount: questionImgs.length,
      heavyImagesKb: byteSizeKb(questionImgs.map((q) => q.imageUrl || '')),
    },
    {
      key: 'examAttempts',
      label: 'Riwayat & Snapshot Pengawasan Ujian',
      count: data.examAttempts.length,
      totalKb: byteSizeKb(data.examAttempts),
      heavyImagesCount: attemptSnapshots.length,
      heavyImagesKb: byteSizeKb(attemptSnapshots.map((a) => a.lastWebcamSnapshotDataUrl || '')),
    },
    {
      key: 'attendanceRecords',
      label: 'Catatan Presensi',
      count: data.attendanceRecords.length,
      totalKb: byteSizeKb(data.attendanceRecords),
      heavyImagesCount: 0,
      heavyImagesKb: 0,
    },
    {
      key: 'remedialRecords',
      label: 'Data Nilai Remedial',
      count: data.remedialRecords.length,
      totalKb: byteSizeKb(data.remedialRecords),
      heavyImagesCount: 0,
      heavyImagesKb: 0,
    },
    {
      key: 'letterhead',
      label: 'Kop Surat Sekolah',
      count: 1,
      totalKb: byteSizeKb(data.letterhead),
      heavyImagesCount: letterheadHasLogo ? 1 : 0,
      heavyImagesKb: letterheadHasLogo ? byteSizeKb(data.letterhead.customLogoUrl || '') : 0,
    },
    {
      key: 'masterOthers',
      label: 'Kelas, Mapel, Jadwal Ujian, Pengumuman & Peringkat',
      count:
        data.schoolClasses.length +
        data.examSubjects.length +
        data.exams.length +
        data.announcements.length +
        data.organizations.length +
        data.semesterRanks.length,
      totalKb: byteSizeKb({
        schoolClasses: data.schoolClasses,
        examSubjects: data.examSubjects,
        exams: data.exams,
        remedialConfig: data.remedialConfig,
        announcements: data.announcements,
        organizations: data.organizations,
        semesterRanks: data.semesterRanks,
        categories: data.categories,
      }),
      heavyImagesCount: 0,
      heavyImagesKb: 0,
    },
  ];

  return {
    totalKb: Math.round(items.reduce((acc, i) => acc + i.totalKb, 0) * 10) / 10,
    totalHeavyImagesKb:
      Math.round(items.reduce((acc, i) => acc + i.heavyImagesKb, 0) * 10) / 10,
    items,
  };
}

export function buildBackupPayload(
  rawData: DatabaseBackupPayload['data'],
  options: {
    exportedBy: string;
    schoolName: string;
    compactNoImages: boolean;
  }
): DatabaseBackupPayload {
  const sanitizedData: DatabaseBackupPayload['data'] = options.compactNoImages
    ? {
        ...rawData,
        students: rawData.students.map((s) =>
          s.photoUrl?.startsWith('data:image') ? { ...s, photoUrl: undefined } : s
        ),
        teachers: rawData.teachers.map((t) =>
          t.photoUrl?.startsWith('data:image') ? { ...t, photoUrl: undefined } : t
        ),
        examAttempts: rawData.examAttempts.map((a) =>
          a.lastWebcamSnapshotDataUrl ? { ...a, lastWebcamSnapshotDataUrl: undefined } : a
        ),
      }
    : rawData;

  return {
    schemaVersion: '3.0-gsheets',
    backupId: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    schoolName: options.schoolName || 'SMA IT AL ITTIHAD',
    exportedAt: new Date().toISOString(),
    exportedBy: options.exportedBy,
    mode: options.compactNoImages ? 'compact_no_images' : 'full',
    counts: {
      students: sanitizedData.students.length,
      attendanceRecords: sanitizedData.attendanceRecords.length,
      teachers: sanitizedData.teachers.length,
      examQuestions: sanitizedData.examQuestions.length,
      exams: sanitizedData.exams.length,
      examAttempts: sanitizedData.examAttempts.length,
      remedialRecords: sanitizedData.remedialRecords.length,
    },
    data: sanitizedData,
  };
}

export async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let errDetail = `${res.status} ${res.statusText}`;
    try {
      const errBody = (await res.json()) as { error?: { message?: string; status?: string } };
      if (errBody?.error?.message) {
        errDetail = errBody.error.message;
      }
    } catch {
      // Ignore json parse errors
    }
    if (res.status === 401) {
      throw new Error(`AUTH_EXPIRED: Sesi akses Google Sheets berakhir (${errDetail}). Silakan hubungkan ulang akun Google.`);
    }
    throw new Error(errDetail);
  }
  return (await res.json()) as T;
}

export function escapeSheetName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet Sekolah',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };
}

export async function createArchiveSpreadsheet(
  accessToken: string,
  title: string
): Promise<SpreadsheetMetadata> {
  const body = {
    properties: {
      title: title.trim() || `Arsip & Backup Sekolah - ${new Date().toISOString().split('T')[0]}`,
    },
    sheets: Object.values(SHEET_TABS).map((tabTitle) => ({
      properties: { title: tabTitle },
    })),
  };

  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };
}

export async function ensureSheetTabsExist(
  accessToken: string,
  spreadsheetId: string,
  requiredTabs: string[]
): Promise<SpreadsheetMetadata> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existing = new Set(meta.sheetTitles);
  const missing = requiredTabs.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(meta.spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missing.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      }
    );
    return {
      ...meta,
      sheetTitles: [...meta.sheetTitles, ...missing],
    };
  }
  return meta;
}

const BACKUP_HEADER = [
  'Backup_ID',
  'Waktu_Backup',
  'Dibuat_Oleh',
  'Mode',
  'Jml_Siswa',
  'Jml_Presensi',
  'Jml_Guru',
  'Jml_Ujian',
  'Jml_Remedial',
  'Ukuran_KB',
  'Total_Chunks',
  'Payload_Chunk_1',
];

export async function appendBackupToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  payload: DatabaseBackupPayload
): Promise<{ backupId: string; sizeKb: number; chunksCount: number }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  await ensureSheetTabsExist(accessToken, cleanId, [SHEET_TABS.BACKUP_JSON]);

  const jsonStr = JSON.stringify(payload);
  const sizeKb = byteSizeKb(jsonStr);
  const chunks: string[] = [];
  for (let i = 0; i < jsonStr.length; i += CHUNK_SIZE) {
    chunks.push(jsonStr.slice(i, i + CHUNK_SIZE));
  }

  // Check if header exists on row 1
  const existingHead = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(
      `${escapeSheetName(SHEET_TABS.BACKUP_JSON)}!A1:L1`
    )}`,
    accessToken
  );

  if (!existingHead.values || existingHead.values.length === 0) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(
        `${escapeSheetName(SHEET_TABS.BACKUP_JSON)}!A1`
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [BACKUP_HEADER],
        }),
      }
    );
  }

  const rowValues: (string | number)[] = [
    payload.backupId,
    payload.exportedAt,
    payload.exportedBy,
    payload.mode,
    payload.counts.students,
    payload.counts.attendanceRecords,
    payload.counts.teachers,
    payload.counts.exams,
    payload.counts.remedialRecords,
    sizeKb,
    chunks.length,
    ...chunks,
  ];

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(
      `${escapeSheetName(SHEET_TABS.BACKUP_JSON)}!A1`
    )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [rowValues],
      }),
    }
  );

  return {
    backupId: payload.backupId,
    sizeKb,
    chunksCount: chunks.length,
  };
}

export async function listBackupsFromGoogleSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetBackupEntry[]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const meta = await getSpreadsheetMetadata(accessToken, cleanId);
  if (!meta.sheetTitles.includes(SHEET_TABS.BACKUP_JSON)) {
    return [];
  }

  const resp = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(
      `${escapeSheetName(SHEET_TABS.BACKUP_JSON)}!A1:ZZ500`
    )}`,
    accessToken
  );

  const rows = resp.values || [];
  if (rows.length <= 1) return [];

  const entries: SheetBackupEntry[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r[0]) continue;
    const totalChunks = Number(r[10] || 0);
    const chunks = r.slice(11, 11 + Math.max(1, totalChunks));
    entries.push({
      rowNumber: i + 1,
      backupId: String(r[0] || ''),
      exportedAt: String(r[1] || ''),
      exportedBy: String(r[2] || ''),
      mode: String(r[3] || 'full'),
      studentsCount: Number(r[4] || 0),
      attendanceCount: Number(r[5] || 0),
      teachersCount: Number(r[6] || 0),
      examsCount: Number(r[7] || 0),
      remedialCount: Number(r[8] || 0),
      sizeKb: Number(r[9] || 0),
      chunks,
    });
  }

  return entries.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
}

export function parseBackupEntryPayload(entry: SheetBackupEntry): DatabaseBackupPayload {
  const joined = entry.chunks.join('');
  if (!joined) {
    throw new Error('Isi payload cadangan pada baris ini kosong.');
  }
  const parsed = JSON.parse(joined) as DatabaseBackupPayload;
  if (!parsed || !parsed.data || !Array.isArray(parsed.data.students)) {
    throw new Error('Format JSON cadangan tidak valid atau rusak.');
  }
  return parsed;
}

export async function exportReportsToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  selection: ReportExportSelection,
  dataset: {
    students: Student[];
    attendanceRecords: AttendanceRecord[];
    exams: ExamConfig[];
    examAttempts: ExamAttempt[];
    remedialRecords: RemedialRecord[];
    teachers: Teacher[];
    remedialDefaultKkm: number;
  }
): Promise<{ exportedTabs: string[]; totalRows: number }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const tabsToWrite: string[] = [];
  if (selection.presensi) tabsToWrite.push(SHEET_TABS.REKAP_PRESENSI);
  if (selection.ujian) tabsToWrite.push(SHEET_TABS.NILAI_UJIAN);
  if (selection.remedial) tabsToWrite.push(SHEET_TABS.DATA_REMEDIAL);
  if (selection.siswa) tabsToWrite.push(SHEET_TABS.MASTER_SISWA);
  if (selection.guru) tabsToWrite.push(SHEET_TABS.MASTER_GURU);

  if (tabsToWrite.length === 0) {
    throw new Error('Pilih minimal satu jenis laporan untuk diekspor.');
  }

  await ensureSheetTabsExist(accessToken, cleanId, tabsToWrite);

  // Clear target tabs before writing fresh data
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: tabsToWrite.map((t) => `${escapeSheetName(t)}!A:Z`),
      }),
    }
  );

  const dataBatches: Array<{ range: string; values: (string | number)[][] }> = [];
  let totalRows = 0;

  if (selection.presensi) {
    const rows: (string | number)[][] = [
      ['Tanggal', 'Waktu', 'NIS', 'Nama Siswa', 'Kelas', 'Kategori Sesi', 'Status', 'Dicatat Oleh', 'Keterangan'],
      ...dataset.attendanceRecords.map((r) => [
        r.date || '',
        r.time || '',
        r.studentNis || '',
        r.studentName || '',
        r.classId || '',
        r.categoryName || '',
        (r.status || '').toUpperCase(),
        r.verifiedBy || '',
        r.notes || '',
      ]),
    ];
    totalRows += rows.length - 1;
    dataBatches.push({
      range: `${escapeSheetName(SHEET_TABS.REKAP_PRESENSI)}!A1`,
      values: rows,
    });
  }

  if (selection.ujian) {
    const examMap = new Map(dataset.exams.map((e) => [e.id, e]));
    const rows: (string | number)[][] = [
      [
        'Judul Ujian',
        'Jenis',
        'Mata Pelajaran',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'Status',
        'Nilai Akhir (%)',
        'Skor Total',
        'Skor Maks',
        'Pelanggaran',
        'Waktu Selesai',
      ],
      ...dataset.examAttempts.map((a) => {
        const ex = examMap.get(a.examId);
        return [
          ex?.title || a.examId,
          ex?.examCategory === 'remedial' ? 'Ujian Remedial' : 'Ujian Reguler',
          ex?.subject || '-',
          a.studentNis || '',
          a.studentName || '',
          a.classId || '',
          a.status || '',
          typeof a.finalGradePercent === 'number' ? a.finalGradePercent : 0,
          typeof a.totalScore === 'number' ? a.totalScore : 0,
          typeof a.maxPossibleScore === 'number' ? a.maxPossibleScore : 0,
          a.violationsCount ?? 0,
          a.submittedAt ? new Date(a.submittedAt).toLocaleString('id-ID') : '-',
        ];
      }),
    ];
    totalRows += rows.length - 1;
    dataBatches.push({
      range: `${escapeSheetName(SHEET_TABS.NILAI_UJIAN)}!A1`,
      values: rows,
    });
  }

  if (selection.remedial) {
    const rows: (string | number)[][] = [
      [
        'Mata Pelajaran',
        'Kelas',
        'NIS',
        'Nama Siswa',
        'Nilai',
        'KKM',
        'Status',
        'Pelanggaran',
        'Diinput Oleh',
        'Catatan',
      ],
      ...dataset.remedialRecords.map((r) => {
        const kkm = dataset.remedialDefaultKkm;
        const status = r.score >= kkm ? 'LULUS' : 'PERLU REMEDIAL';
        return [
          r.subject || '',
          r.classId || '',
          r.studentNis || '',
          r.studentName || '',
          r.score ?? 0,
          kkm,
          status,
          r.violation || '-',
          r.createdBy || '',
          r.notes || '',
        ];
      }),
    ];
    totalRows += rows.length - 1;
    dataBatches.push({
      range: `${escapeSheetName(SHEET_TABS.DATA_REMEDIAL)}!A1`,
      values: rows,
    });
  }

  if (selection.siswa) {
    const rows: (string | number)[][] = [
      ['NIS', 'NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Status', 'Nama Orang Tua', 'No HP Ortu'],
      ...dataset.students.map((s) => [
        s.nis || '',
        s.nisn || '',
        s.name || '',
        s.gender || '',
        s.classId || '',
        s.status || '',
        s.parentName || '',
        s.parentPhone || '',
      ]),
    ];
    totalRows += rows.length - 1;
    dataBatches.push({
      range: `${escapeSheetName(SHEET_TABS.MASTER_SISWA)}!A1`,
      values: rows,
    });
  }

  if (selection.guru) {
    const rows: (string | number)[][] = [
      ['NIP / Kode Guru', 'Nama Guru', 'L/P', 'Jabatan / Mapel', 'Wali Kelas', 'Status', 'No HP'],
      ...dataset.teachers.map((t) => [
        t.nip || '',
        t.name || '',
        t.gender || '',
        t.position || '',
        t.assignedClassId || '-',
        t.status || '',
        t.phone || '',
      ]),
    ];
    totalRows += rows.length - 1;
    dataBatches.push({
      range: `${escapeSheetName(SHEET_TABS.MASTER_GURU)}!A1`,
      values: rows,
    });
  }

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(cleanId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataBatches,
      }),
    }
  );

  return {
    exportedTabs: tabsToWrite,
    totalRows,
  };
}
