import {
  collection,
  doc,
  setDoc as rawSetDoc,
  deleteDoc as rawDeleteDoc,
  onSnapshot,
  getDocs as rawGetDocs,
  getDoc as rawGetDoc,
  writeBatch,
  query,
  where,
  limit,
  type DocumentReference,
  type Query,
  type SetOptions,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  recordFirestoreDeleteDocs,
  recordFirestoreReadDocs,
  recordFirestoreRealtimeChanges,
  recordFirestoreWriteDocs,
} from './firestoreQuotaTracker';
import {
  DEFAULT_GSHEETS_CONFIG,
  PRIMARY_GOOGLE_SHEET_ID,
  PRIMARY_GOOGLE_SHEET_URL,
  type DatabaseBackupPayload,
  type GoogleSheetsSyncConfig,
} from './googleSheetsService';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Student,
  AttendanceRecord,
  AttendanceCategory,
  LetterheadConfig,
  User,
  UserSessionInfo,
  SharedUploadBatch,
  StudentOrganization,
  SharedAnnouncement,
  AdminPresenceAlert,
  StudentAccountRecord,
  StudentPortalConfig,
  StudentPersonalAnnouncement,
  SchoolClass,
  ExamQuestion,
  ExamConfig,
  ExamAttempt,
  ExamSubject,
  SemesterRankRecord,
  Teacher,
  TeacherAccountRecord,
  TeacherPortalConfig,
  MenuOrderConfig,
  RemedialRecord,
  RemedialConfig,
} from '../types';
import {
  STUDENTS_XII_1,
  DEFAULT_CATEGORIES,
  DEFAULT_LETTERHEAD,
  DEFAULT_USERS,
} from './storage';

const COLLECTIONS = {
  STUDENTS: 'students',
  ATTENDANCE: 'attendance',
  CATEGORIES: 'categories',
  SETTINGS: 'settings',
};

const USER_DOC_PREFIX = 'usr-';
const UPLOAD_DOC_PREFIX = 'upl-';
const ORG_DOC_PREFIX = 'org-';
const ANN_DOC_PREFIX = 'ann-';
const ALERT_DOC_PREFIX = 'alt-';
const STU_ACC_DOC_PREFIX = 'stuacc-';
const STU_ANN_DOC_PREFIX = 'stuann-';
const CLASS_DOC_PREFIX = 'cls-';
const DEV_REG_DOC_PREFIX = 'devreg-';
const EXAM_Q_DOC_PREFIX = 'exq-';
const EXAM_DOC_PREFIX = 'exm-';
const EXAM_ATTEMPT_DOC_PREFIX = 'exa-';
const EXAM_SUB_DOC_PREFIX = 'sub-';
const RANK_DOC_PREFIX = 'rnk-';
const TEACHER_DOC_PREFIX = 'tch-';
const TEACHER_ACC_DOC_PREFIX = 'tchacc-';
const REM_DOC_PREFIX = 'rem-';
const STU_PORTAL_CONFIG_DOC_ID = 'student_portal_config';
const TEACHER_PORTAL_CONFIG_DOC_ID = 'teacher_portal_config';
const MENU_ORDER_CONFIG_DOC_ID = 'menu_order_config';
const REMEDIAL_CONFIG_DOC_ID = 'remedial_config';
const GSHEETS_CONFIG_DOC_ID = 'gsheets_config';

function toUserDocId(userId: string): string {
  return userId.startsWith(USER_DOC_PREFIX) ? userId : `${USER_DOC_PREFIX}${userId}`;
}

function toUploadDocId(uploadId: string): string {
  return uploadId.startsWith(UPLOAD_DOC_PREFIX) ? uploadId : `${UPLOAD_DOC_PREFIX}${uploadId}`;
}

function toOrgDocId(orgId: string): string {
  return orgId.startsWith(ORG_DOC_PREFIX) ? orgId : `${ORG_DOC_PREFIX}${orgId}`;
}

function toAnnouncementDocId(annId: string): string {
  return annId.startsWith(ANN_DOC_PREFIX) ? annId : `${ANN_DOC_PREFIX}${annId}`;
}

function toAlertDocId(alertId: string): string {
  return alertId.startsWith(ALERT_DOC_PREFIX) ? alertId : `${ALERT_DOC_PREFIX}${alertId}`;
}

function toStudentAccountDocId(studentId: string): string {
  return studentId.startsWith(STU_ACC_DOC_PREFIX)
    ? studentId
    : `${STU_ACC_DOC_PREFIX}${studentId}`;
}

function toStudentAnnouncementDocId(studentId: string): string {
  return studentId.startsWith(STU_ANN_DOC_PREFIX)
    ? studentId
    : `${STU_ANN_DOC_PREFIX}${studentId}`;
}

function toClassDocId(classId: string): string {
  return classId.startsWith(CLASS_DOC_PREFIX) ? classId : `${CLASS_DOC_PREFIX}${classId}`;
}

function toDeviceRegDocId(deviceId: string): string {
  const clean = deviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'unknown';
  return clean.startsWith(DEV_REG_DOC_PREFIX) ? clean : `${DEV_REG_DOC_PREFIX}${clean}`;
}

function toExamQuestionDocId(id: string): string {
  return id.startsWith(EXAM_Q_DOC_PREFIX) ? id : `${EXAM_Q_DOC_PREFIX}${id}`;
}

function toExamDocId(id: string): string {
  return id.startsWith(EXAM_DOC_PREFIX) ? id : `${EXAM_DOC_PREFIX}${id}`;
}

function toExamAttemptDocId(id: string): string {
  return id.startsWith(EXAM_ATTEMPT_DOC_PREFIX) ? id : `${EXAM_ATTEMPT_DOC_PREFIX}${id}`;
}

function toExamSubjectDocId(id: string): string {
  return id.startsWith(EXAM_SUB_DOC_PREFIX) ? id : `${EXAM_SUB_DOC_PREFIX}${id}`;
}

function toSemesterRankDocId(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe.startsWith(RANK_DOC_PREFIX)
    ? safe.slice(0, 124)
    : `${RANK_DOC_PREFIX}${safe}`.slice(0, 124);
}

function toTeacherDocId(teacherId: string): string {
  const safe = teacherId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe.startsWith(TEACHER_DOC_PREFIX)
    ? safe.slice(0, 124)
    : `${TEACHER_DOC_PREFIX}${safe}`.slice(0, 124);
}

function toTeacherAccountDocId(teacherId: string): string {
  const safe = teacherId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe.startsWith(TEACHER_ACC_DOC_PREFIX)
    ? safe.slice(0, 124)
    : `${TEACHER_ACC_DOC_PREFIX}${safe}`.slice(0, 124);
}

function toRemedialDocId(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe.startsWith(REM_DOC_PREFIX)
    ? safe.slice(0, 124)
    : `${REM_DOC_PREFIX}${safe}`.slice(0, 124);
}

function stripUndefined<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefined(item)) as unknown as T;
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (value !== undefined) {
      result[key] = stripUndefined(value);
    }
  }
  return result as T;
}

async function getDoc(ref: DocumentReference) {
  const snap = await rawGetDoc(ref);
  recordFirestoreReadDocs(snap.exists() ? [snap.data()] : []);
  return snap;
}

async function getDocs(q: Query) {
  const snap = await rawGetDocs(q);
  const docsData: unknown[] = [];
  snap.forEach((d) => docsData.push(d.data()));
  recordFirestoreReadDocs(docsData);
  return snap;
}

async function setDoc(ref: DocumentReference, data: object, options?: SetOptions) {
  recordFirestoreWriteDocs([data]);
  return options
    ? rawSetDoc(ref, data as Record<string, unknown>, options)
    : rawSetDoc(ref, data as Record<string, unknown>);
}

async function deleteDoc(ref: DocumentReference) {
  recordFirestoreDeleteDocs(1);
  return rawDeleteDoc(ref);
}

async function commitBatchedWrites(
  operations: Array<{ type: 'set'; ref: ReturnType<typeof doc>; data: unknown } | { type: 'delete'; ref: ReturnType<typeof doc> }>
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    const writePayloads: unknown[] = [];
    let deleteCount = 0;
    for (const op of chunk) {
      if (op.type === 'set') {
        const cleanData = stripUndefined(op.data);
        writePayloads.push(cleanData);
        batch.set(op.ref, cleanData);
      } else {
        deleteCount += 1;
        batch.delete(op.ref);
      }
    }
    if (writePayloads.length > 0) recordFirestoreWriteDocs(writePayloads);
    if (deleteCount > 0) recordFirestoreDeleteDocs(deleteCount);
    await batch.commit();
  }
}

const FIRESTORE_DB_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-aplikasipresensi-f9fc9fe7-5669-4e48-9f16-09de6ff4e51e';

type FirestoreRestValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { nullValue: null }
  | { arrayValue: { values: FirestoreRestValue[] } }
  | { mapValue: { fields: Record<string, FirestoreRestValue> } };

function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map((v) => toFirestoreValue(v)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: toFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

function buildSettingsRestUrl(docId: string, fieldMasks?: string[]): string {
  const projectId = firebaseConfig.projectId;
  const apiKey = firebaseConfig.apiKey;
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    FIRESTORE_DB_ID
  )}/documents/settings/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  if (!fieldMasks || fieldMasks.length === 0) return base;
  const maskQuery = fieldMasks
    .map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`)
    .join('&');
  return `${base}&${maskQuery}`;
}

type SettingsDocMap = Map<string, Record<string, unknown>>;
type SettingsStreamListener = (docs: SettingsDocMap) => void;

const LIVE_SETTINGS_KINDS = [
  'user',
  'alert',
  'exam_config',
  'exam_attempt',
  'student_account',
  'teacher_account',
  'student_portal_config',
  'teacher_portal_config',
  'menu_order_config',
  'remedial_config',
  'gsheets_config',
];

const settingsStreamListeners = new Set<SettingsStreamListener>();
let latestSettingsDocMap: SettingsDocMap | null = null;
let sharedSettingsUnsub: (() => void) | null = null;

function subscribeSharedSettings(listener: SettingsStreamListener): () => void {
  settingsStreamListeners.add(listener);
  if (latestSettingsDocMap) {
    listener(latestSettingsDocMap);
  }
  if (!sharedSettingsUnsub) {
    const liveQuery = query(
      collection(db, COLLECTIONS.SETTINGS),
      where('_kind', 'in', LIVE_SETTINGS_KINDS)
    );
    let isInitialLiveSnapshot = true;
    sharedSettingsUnsub = onSnapshot(
      liveQuery,
      (snapshot) => {
        if (isInitialLiveSnapshot) {
          const allDocs: unknown[] = [];
          snapshot.forEach((d) => allDocs.push(d.data()));
          recordFirestoreRealtimeChanges(allDocs, true);
          isInitialLiveSnapshot = false;
        } else {
          const changedDocs = snapshot.docChanges().map((chg) => chg.doc.data());
          recordFirestoreRealtimeChanges(changedDocs, false);
        }
        const nextMap: SettingsDocMap = new Map();
        snapshot.forEach((d) => {
          nextMap.set(d.id, d.data() as Record<string, unknown>);
        });
        latestSettingsDocMap = nextMap;
        settingsStreamListeners.forEach((cb) => {
          try {
            cb(nextMap);
          } catch (err) {
            console.warn('Settings subscriber error:', err);
          }
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.SETTINGS, {
          suppressThrowOnQuota: true,
        });
      }
    );
  }
  return () => {
    settingsStreamListeners.delete(listener);
    if (settingsStreamListeners.size === 0 && sharedSettingsUnsub) {
      sharedSettingsUnsub();
      sharedSettingsUnsub = null;
    }
  };
}

function parseSettingsSnapshot(docsMap: SettingsDocMap) {
  const users: User[] = [];
  const uploads: SharedUploadBatch[] = [];
  const organizations: StudentOrganization[] = [];
  const announcements: SharedAnnouncement[] = [];
  const teachers: Teacher[] = [];
  const schoolClasses: SchoolClass[] = [];
  const examSubjects: ExamSubject[] = [];
  const examQuestions: ExamQuestion[] = [];
  const semesterRanks: SemesterRankRecord[] = [];
  const remedialRecords: RemedialRecord[] = [];
  const studentPersonalAnnouncements: Record<string, StudentPersonalAnnouncement> = {};
  let letterhead: LetterheadConfig | null = null;

  docsMap.forEach((data, docId) => {
    if (docId === 'letterhead') {
      const raw = data as unknown as LetterheadConfig & { _kind?: string };
      const { _kind, ...lhObj } = raw;
      void _kind;
      if (lhObj.schoolName) {
        letterhead = lhObj;
      }
      return;
    }

    if (docId.startsWith(USER_DOC_PREFIX)) {
      const raw = data as unknown as User & { _kind?: string };
      const { _kind, ...userObj } = raw;
      void _kind;
      users.push(userObj);
    } else if (docId.startsWith(UPLOAD_DOC_PREFIX)) {
      const raw = data as unknown as SharedUploadBatch & { _kind?: string };
      const { _kind, ...uploadObj } = raw;
      void _kind;
      uploads.push(uploadObj);
    } else if (docId.startsWith(ORG_DOC_PREFIX)) {
      const raw = data as unknown as StudentOrganization & { _kind?: string };
      const { _kind, ...orgObj } = raw;
      void _kind;
      organizations.push({
        ...orgObj,
        memberStudentIds: Array.isArray(orgObj.memberStudentIds) ? orgObj.memberStudentIds : [],
        meetings: Array.isArray(orgObj.meetings) ? orgObj.meetings : [],
      });
    } else if (docId.startsWith(ANN_DOC_PREFIX)) {
      const raw = data as unknown as SharedAnnouncement & { _kind?: string };
      const { _kind, ...annObj } = raw;
      void _kind;
      announcements.push(annObj);
    } else if (docId.startsWith(TEACHER_DOC_PREFIX)) {
      const raw = data as unknown as Teacher & { _kind?: string };
      const { _kind, ...teacherObj } = raw;
      void _kind;
      const cleanId = teacherObj.id || docId.slice(TEACHER_DOC_PREFIX.length);
      teachers.push({
        ...teacherObj,
        id: cleanId,
        subjects: Array.isArray(teacherObj.subjects) ? teacherObj.subjects : [],
        qrCodeData: (teacherObj.badgeNumber || teacherObj.qrCodeData || '').trim(),
      });
    } else if (docId.startsWith(CLASS_DOC_PREFIX)) {
      const raw = data as unknown as SchoolClass & { _kind?: string };
      const { _kind, ...clsObj } = raw;
      void _kind;
      schoolClasses.push({
        ...clsObj,
        id: clsObj.id || docId,
      });
    } else if (docId.startsWith(EXAM_SUB_DOC_PREFIX)) {
      const raw = data as unknown as ExamSubject & { _kind?: string };
      const { _kind, ...subObj } = raw;
      void _kind;
      examSubjects.push({
        ...subObj,
        id: subObj.id || docId,
        teacherUserIds: Array.isArray(subObj.teacherUserIds) ? subObj.teacherUserIds : [],
        classIds: Array.isArray(subObj.classIds) ? subObj.classIds : [],
      });
    } else if (docId.startsWith(EXAM_Q_DOC_PREFIX)) {
      const raw = data as unknown as ExamQuestion & { _kind?: string };
      const { _kind, ...qObj } = raw;
      void _kind;
      examQuestions.push({ ...qObj, id: qObj.id || docId });
    } else if (docId.startsWith(RANK_DOC_PREFIX)) {
      const raw = data as unknown as SemesterRankRecord & { _kind?: string };
      const { _kind, ...rankObj } = raw;
      void _kind;
      semesterRanks.push({
        ...rankObj,
        id: rankObj.id || docId.slice(RANK_DOC_PREFIX.length),
      });
    } else if (docId.startsWith(REM_DOC_PREFIX)) {
      const raw = data as unknown as RemedialRecord & { _kind?: string };
      const { _kind, ...remObj } = raw;
      void _kind;
      remedialRecords.push({
        ...remObj,
        id: remObj.id || docId.slice(REM_DOC_PREFIX.length),
        score: typeof remObj.score === 'number' ? remObj.score : Number(remObj.score || 0),
        violation: remObj.violation ?? '-',
      });
    } else if (docId.startsWith(STU_ANN_DOC_PREFIX)) {
      const raw = data as unknown as StudentPersonalAnnouncement & { _kind?: string };
      const { _kind, ...annObj } = raw;
      void _kind;
      const key = annObj.studentId || docId.slice(STU_ANN_DOC_PREFIX.length);
      studentPersonalAnnouncements[key] = { ...annObj, id: key, studentId: key };
    }
  });

  uploads.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
  organizations.sort((a, b) => a.name.localeCompare(b.name));
  announcements.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  teachers.sort((a, b) => a.name.localeCompare(b.name));
  schoolClasses.sort((a, b) => a.name.localeCompare(b.name));
  examSubjects.sort((a, b) => a.name.localeCompare(b.name));
  examQuestions.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  semesterRanks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  remedialRecords.sort((a, b) =>
    (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
  );

  return {
    users,
    uploads,
    organizations,
    announcements,
    teachers,
    schoolClasses,
    examSubjects,
    examQuestions,
    semesterRanks,
    remedialRecords,
    studentPersonalAnnouncements,
    letterhead,
  };
}

export const FirestoreService = {
  /**
   * Initialize Firestore collections ONLY on first-ever run (respects intentional deletions afterward).
   */
  async initializeDatabaseIfEmpty(): Promise<void> {
    try {
      const systemRef = doc(db, COLLECTIONS.SETTINGS, 'system');
      const systemSnap = await getDoc(systemRef);
      if (systemSnap.exists()) {
        return;
      }

      const [studentsSnapshot, categoriesSnapshot, letterheadSnap, existingUserSnap, existingOrgSnap] =
        await Promise.all([
          getDocs(query(collection(db, COLLECTIONS.STUDENTS), limit(1))),
          getDocs(query(collection(db, COLLECTIONS.CATEGORIES), limit(1))),
          getDoc(doc(db, COLLECTIONS.SETTINGS, 'letterhead')),
          getDocs(query(collection(db, COLLECTIONS.SETTINGS), where('_kind', '==', 'user'), limit(1))),
          getDocs(query(collection(db, COLLECTIONS.SETTINGS), where('_kind', '==', 'organization'), limit(1))),
        ]);

      if (existingUserSnap.empty) {
        await commitBatchedWrites(
          DEFAULT_USERS.map((u) => ({
            type: 'set',
            ref: doc(db, COLLECTIONS.SETTINGS, toUserDocId(u.id)),
            data: { ...u, _kind: 'user' },
          }))
        );
      }

      if (existingOrgSnap.empty) {
        const defaultOsis: StudentOrganization = {
          id: 'org-osis',
          name: 'OSIS',
          description: 'Organisasi Siswa Intra Sekolah SMA IT AL ITTIHAD',
          memberStudentIds: [],
          createdAt: new Date().toISOString().split('T')[0],
        };
        await setDoc(doc(db, COLLECTIONS.SETTINGS, 'org-osis'), {
          ...defaultOsis,
          _kind: 'organization',
        });
      }

      if (studentsSnapshot.empty) {
        await commitBatchedWrites(
          STUDENTS_XII_1.map((student) => ({
            type: 'set',
            ref: doc(db, COLLECTIONS.STUDENTS, student.id),
            data: student,
          }))
        );
      }

      if (categoriesSnapshot.empty) {
        await commitBatchedWrites(
          DEFAULT_CATEGORIES.map((category) => ({
            type: 'set',
            ref: doc(db, COLLECTIONS.CATEGORIES, category.id),
            data: category,
          }))
        );
      }

      if (!letterheadSnap.exists()) {
        await setDoc(doc(db, COLLECTIONS.SETTINGS, 'letterhead'), stripUndefined(DEFAULT_LETTERHEAD));
      }

      await setDoc(systemRef, {
        initialized: true,
        seededAt: new Date().toISOString(),
        school: 'SMA IT AL ITTIHAD',
      });
    } catch (error) {
      console.warn('Initial Firestore seed note:', error);
    }
  },

  /**
   * One-time fetch of permanent/master collections (students, historical attendance, categories,
   * master teachers, classes, bank soal, remedial, semester ranks, uploads, announcements, letterhead)
   * so client sessions do not hold continuous real-time listeners on large static/historical data.
   */
  async fetchPermanentCollections(): Promise<{
    students: Student[];
    attendance: AttendanceRecord[];
    categories: AttendanceCategory[];
    users: User[];
    uploads: SharedUploadBatch[];
    organizations: StudentOrganization[];
    announcements: SharedAnnouncement[];
    teachers: Teacher[];
    schoolClasses: SchoolClass[];
    examSubjects: ExamSubject[];
    examQuestions: ExamQuestion[];
    semesterRanks: SemesterRankRecord[];
    remedialRecords: RemedialRecord[];
    studentPersonalAnnouncements: Record<string, StudentPersonalAnnouncement>;
    letterhead: LetterheadConfig | null;
  }> {
    const students: Student[] = [];
    const attendance: AttendanceRecord[] = [];
    const categories: AttendanceCategory[] = [];
    const settingsMap: SettingsDocMap = new Map();

    const [studentsRes, attendanceRes, categoriesRes, settingsRes] = await Promise.allSettled([
      getDocs(collection(db, COLLECTIONS.STUDENTS)),
      getDocs(collection(db, COLLECTIONS.ATTENDANCE)),
      getDocs(collection(db, COLLECTIONS.CATEGORIES)),
      getDocs(collection(db, COLLECTIONS.SETTINGS)),
    ]);

    if (studentsRes.status === 'fulfilled') {
      studentsRes.value.forEach((d) => students.push(d.data() as Student));
      students.sort((a, b) => (a.nis < b.nis ? -1 : a.nis > b.nis ? 1 : 0));
    } else {
      handleFirestoreError(studentsRes.reason, OperationType.LIST, COLLECTIONS.STUDENTS, {
        suppressThrowOnQuota: true,
      });
    }

    if (attendanceRes.status === 'fulfilled') {
      attendanceRes.value.forEach((d) => attendance.push(d.data() as AttendanceRecord));
      attendance.sort((a, b) => {
        const dtA = `${a.date} ${a.time}`;
        const dtB = `${b.date} ${b.time}`;
        return dtB < dtA ? -1 : dtB > dtA ? 1 : 0;
      });
    } else {
      handleFirestoreError(attendanceRes.reason, OperationType.LIST, COLLECTIONS.ATTENDANCE, {
        suppressThrowOnQuota: true,
      });
    }

    if (categoriesRes.status === 'fulfilled') {
      categoriesRes.value.forEach((d) => categories.push(d.data() as AttendanceCategory));
    } else {
      handleFirestoreError(categoriesRes.reason, OperationType.LIST, COLLECTIONS.CATEGORIES, {
        suppressThrowOnQuota: true,
      });
    }

    if (settingsRes.status === 'fulfilled') {
      settingsRes.value.forEach((d) => {
        settingsMap.set(d.id, d.data() as Record<string, unknown>);
      });
    } else {
      handleFirestoreError(settingsRes.reason, OperationType.LIST, COLLECTIONS.SETTINGS, {
        suppressThrowOnQuota: true,
      });
    }

    const parsedSettings = parseSettingsSnapshot(settingsMap);

    return {
      students,
      attendance,
      categories,
      ...parsedSettings,
    };
  },

  /**
   * Real-time listener ONLY for today's attendance records (live monitoring & QR scanner)
   */
  subscribeTodayAttendance(
    todayDateStr: string,
    callback: (records: AttendanceRecord[]) => void
  ): () => void {
    const q = query(
      collection(db, COLLECTIONS.ATTENDANCE),
      where('date', '==', todayDateStr)
    );
    let isInitialTodaySnapshot = true;
    return onSnapshot(
      q,
      (snapshot) => {
        if (isInitialTodaySnapshot) {
          const allDocs: unknown[] = [];
          snapshot.forEach((d) => allDocs.push(d.data()));
          recordFirestoreRealtimeChanges(allDocs, true);
          isInitialTodaySnapshot = false;
        } else {
          const changedDocs = snapshot.docChanges().map((chg) => chg.doc.data());
          recordFirestoreRealtimeChanges(changedDocs, false);
        }
        const records: AttendanceRecord[] = [];
        snapshot.forEach((d) => {
          records.push(d.data() as AttendanceRecord);
        });
        records.sort((a, b) => {
          const dtA = `${a.date} ${a.time}`;
          const dtB = `${b.date} ${b.time}`;
          return dtB < dtA ? -1 : dtB > dtA ? 1 : 0;
        });
        callback(records);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ATTENDANCE, {
          suppressThrowOnQuota: true,
        });
      }
    );
  },

  /**
   * Real-time listener for students collection
   */
  subscribeStudents(callback: (students: Student[]) => void): () => void {
    const colRef = collection(db, COLLECTIONS.STUDENTS);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const students: Student[] = [];
        snapshot.forEach((d) => {
          students.push(d.data() as Student);
        });
        students.sort((a, b) => (a.nis < b.nis ? -1 : a.nis > b.nis ? 1 : 0));
        callback(students);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.STUDENTS, {
          suppressThrowOnQuota: true,
        });
      }
    );
  },

  /**
   * Real-time listener for attendance records
   */
  subscribeAttendance(callback: (records: AttendanceRecord[]) => void): () => void {
    const colRef = collection(db, COLLECTIONS.ATTENDANCE);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const records: AttendanceRecord[] = [];
        snapshot.forEach((d) => {
          records.push(d.data() as AttendanceRecord);
        });
        records.sort((a, b) => {
          const dtA = `${a.date} ${a.time}`;
          const dtB = `${b.date} ${b.time}`;
          return dtB < dtA ? -1 : dtB > dtA ? 1 : 0;
        });
        callback(records);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ATTENDANCE, {
          suppressThrowOnQuota: true,
        });
      }
    );
  },

  /**
   * Real-time listener for categories
   */
  subscribeCategories(callback: (categories: AttendanceCategory[]) => void): () => void {
    const colRef = collection(db, COLLECTIONS.CATEGORIES);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const categories: AttendanceCategory[] = [];
        snapshot.forEach((d) => {
          categories.push(d.data() as AttendanceCategory);
        });
        callback(categories);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.CATEGORIES, {
          suppressThrowOnQuota: true,
        });
      }
    );
  },

  /**
   * Real-time listener for admin/operator accounts (stored in settings/usr-*)
   */
  subscribeUsers(callback: (users: User[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const users: User[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(USER_DOC_PREFIX)) {
          const raw = data as unknown as User & { _kind?: string };
          const { _kind, ...userObj } = raw;
          void _kind;
          users.push(userObj);
        }
      });
      callback(users);
    });
  },

  /**
   * Real-time listener for shared uploads (stored in settings/upl-*)
   */
  subscribeUploads(callback: (uploads: SharedUploadBatch[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const uploads: SharedUploadBatch[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(UPLOAD_DOC_PREFIX)) {
          const raw = data as unknown as SharedUploadBatch & { _kind?: string };
          const { _kind, ...uploadObj } = raw;
          void _kind;
          uploads.push(uploadObj);
        }
      });
      uploads.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      callback(uploads);
    });
  },

  /**
   * Real-time listener for student organizations (OSIS, etc., stored in settings/org-*)
   */
  subscribeOrganizations(callback: (orgs: StudentOrganization[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const orgs: StudentOrganization[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(ORG_DOC_PREFIX)) {
          const raw = data as unknown as StudentOrganization & { _kind?: string };
          const { _kind, ...orgObj } = raw;
          void _kind;
          orgs.push({
            ...orgObj,
            memberStudentIds: Array.isArray(orgObj.memberStudentIds) ? orgObj.memberStudentIds : [],
            meetings: Array.isArray(orgObj.meetings) ? orgObj.meetings : [],
          });
        }
      });
      orgs.sort((a, b) => a.name.localeCompare(b.name));
      callback(orgs);
    });
  },

  /**
   * Real-time listener for student portal accounts (settings/stuacc-*)
   */
  subscribeStudentAccounts(
    callback: (accounts: Record<string, StudentAccountRecord>) => void
  ): () => void {
    return subscribeSharedSettings((docsMap) => {
      const accounts: Record<string, StudentAccountRecord> = {};
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(STU_ACC_DOC_PREFIX)) {
          const raw = data as unknown as StudentAccountRecord & { _kind?: string };
          const { _kind, ...accObj } = raw;
          void _kind;
          const key = accObj.studentId || docId.slice(STU_ACC_DOC_PREFIX.length);
          accounts[key] = { ...accObj, id: key, studentId: key };
        }
      });
      callback(accounts);
    });
  },

  /**
   * Real-time listener for student portal config (settings/student_portal_config)
   */
  subscribeStudentPortalConfig(callback: (config: StudentPortalConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get(STU_PORTAL_CONFIG_DOC_ID) as StudentPortalConfig | undefined;
      if (data) {
        callback({
          ...data,
          editableFields: Array.isArray(data.editableFields) ? data.editableFields : [],
        });
      } else {
        callback({ editableFields: [] });
      }
    });
  },

  /**
   * Real-time listener for master Teachers (settings/tch-*)
   */
  subscribeTeachers(callback: (teachers: Teacher[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const list: Teacher[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(TEACHER_DOC_PREFIX)) {
          const raw = data as unknown as Teacher & { _kind?: string };
          const { _kind, ...teacherObj } = raw;
          void _kind;
          const cleanId = teacherObj.id || docId.slice(TEACHER_DOC_PREFIX.length);
          list.push({
            ...teacherObj,
            id: cleanId,
            subjects: Array.isArray(teacherObj.subjects) ? teacherObj.subjects : [],
            qrCodeData: (teacherObj.badgeNumber || teacherObj.qrCodeData || '').trim(),
          });
        }
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      callback(list);
    });
  },

  /**
   * Real-time listener for teacher portal accounts (settings/tchacc-*)
   */
  subscribeTeacherAccounts(
    callback: (accounts: Record<string, TeacherAccountRecord>) => void
  ): () => void {
    return subscribeSharedSettings((docsMap) => {
      const accounts: Record<string, TeacherAccountRecord> = {};
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(TEACHER_ACC_DOC_PREFIX)) {
          const raw = data as unknown as TeacherAccountRecord & { _kind?: string };
          const { _kind, ...accObj } = raw;
          void _kind;
          const key = accObj.teacherId || docId.slice(TEACHER_ACC_DOC_PREFIX.length);
          accounts[key] = { ...accObj, id: key, teacherId: key };
        }
      });
      callback(accounts);
    });
  },

  /**
   * Real-time listener for teacher portal config (settings/teacher_portal_config)
   */
  subscribeTeacherPortalConfig(callback: (config: TeacherPortalConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get(TEACHER_PORTAL_CONFIG_DOC_ID) as TeacherPortalConfig | undefined;
      if (data) {
        callback({
          ...data,
          editableFields: Array.isArray(data.editableFields) ? data.editableFields : [],
        });
      } else {
        callback({ editableFields: [] });
      }
    });
  },

  /**
   * Real-time listener for Super Admin custom sidebar menu order (settings/menu_order_config)
   */
  subscribeMenuOrderConfig(callback: (config: MenuOrderConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get(MENU_ORDER_CONFIG_DOC_ID) as (MenuOrderConfig & { _kind?: string }) | undefined;
      if (data) {
        callback({
          menuOrder: Array.isArray(data.menuOrder) ? data.menuOrder : [],
          updatedAt: data.updatedAt,
          updatedBy: data.updatedBy,
        });
      } else {
        callback({ menuOrder: [] });
      }
    });
  },

  /**
   * Real-time listener for individual student announcements (settings/stuann-*)
   */
  subscribeStudentPersonalAnnouncements(
    callback: (items: Record<string, StudentPersonalAnnouncement>) => void
  ): () => void {
    return subscribeSharedSettings((docsMap) => {
      const map: Record<string, StudentPersonalAnnouncement> = {};
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(STU_ANN_DOC_PREFIX)) {
          const raw = data as unknown as StudentPersonalAnnouncement & { _kind?: string };
          const { _kind, ...annObj } = raw;
          void _kind;
          const key = annObj.studentId || docId.slice(STU_ANN_DOC_PREFIX.length);
          map[key] = { ...annObj, id: key, studentId: key };
        }
      });
      callback(map);
    });
  },

  /**
   * Real-time listener for school classes & assigned homeroom teachers (settings/cls-*)
   */
  subscribeSchoolClasses(callback: (classes: SchoolClass[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const list: SchoolClass[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(CLASS_DOC_PREFIX)) {
          const raw = data as unknown as SchoolClass & { _kind?: string };
          const { _kind, ...clsObj } = raw;
          void _kind;
          list.push({
            ...clsObj,
            id: clsObj.id || docId,
          });
        }
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      callback(list);
    });
  },

  /**
   * Real-time listener for shared announcements & notes (stored in settings/ann-*)
   */
  subscribeAnnouncements(callback: (items: SharedAnnouncement[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: SharedAnnouncement[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(ANN_DOC_PREFIX)) {
          const raw = data as unknown as SharedAnnouncement & { _kind?: string };
          const { _kind, ...annObj } = raw;
          void _kind;
          items.push(annObj);
        }
      });
      items.sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      callback(items);
    });
  },

  /**
   * Real-time listener for admin supervision alerts (stored in settings/alt-*)
   */
  subscribePresenceAlerts(callback: (alerts: AdminPresenceAlert[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const alerts: AdminPresenceAlert[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(ALERT_DOC_PREFIX)) {
          const raw = data as unknown as AdminPresenceAlert & { _kind?: string };
          const { _kind, ...alertObj } = raw;
          void _kind;
          alerts.push(alertObj);
        }
      });
      alerts.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      callback(alerts.slice(0, 80));
    });
  },

  /**
   * Real-time listener for exam subjects & teacher/class assignments (settings/sub-*)
   */
  subscribeExamSubjects(callback: (subjects: ExamSubject[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: ExamSubject[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(EXAM_SUB_DOC_PREFIX)) {
          const raw = data as unknown as ExamSubject & { _kind?: string };
          const { _kind, ...subObj } = raw;
          void _kind;
          items.push({
            ...subObj,
            id: subObj.id || docId,
            teacherUserIds: Array.isArray(subObj.teacherUserIds) ? subObj.teacherUserIds : [],
            classIds: Array.isArray(subObj.classIds) ? subObj.classIds : [],
          });
        }
      });
      items.sort((a, b) => a.name.localeCompare(b.name));
      callback(items);
    });
  },

  /**
   * Real-time listener for exam question bank (settings/exq-*)
   */
  subscribeExamQuestions(callback: (questions: ExamQuestion[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: ExamQuestion[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(EXAM_Q_DOC_PREFIX)) {
          const raw = data as unknown as ExamQuestion & { _kind?: string };
          const { _kind, ...qObj } = raw;
          void _kind;
          items.push({ ...qObj, id: qObj.id || docId });
        }
      });
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      callback(items);
    });
  },

  /**
   * Real-time listener for exams (settings/exm-*)
   */
  subscribeExams(callback: (exams: ExamConfig[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: ExamConfig[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(EXAM_DOC_PREFIX)) {
          const raw = data as unknown as ExamConfig & { _kind?: string };
          const { _kind, ...examObj } = raw;
          void _kind;
          items.push({
            ...examObj,
            id: examObj.id || docId,
            targetClassIds: Array.isArray(examObj.targetClassIds) ? examObj.targetClassIds : [],
            questionIds: Array.isArray(examObj.questionIds) ? examObj.questionIds : [],
          });
        }
      });
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      callback(items);
    });
  },

  /**
   * Real-time listener for live exam attempts & monitoring logs (settings/exa-*)
   */
  subscribeExamAttempts(callback: (attempts: ExamAttempt[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: ExamAttempt[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(EXAM_ATTEMPT_DOC_PREFIX)) {
          const raw = data as unknown as ExamAttempt & { _kind?: string };
          const { _kind, ...attObj } = raw;
          void _kind;
          items.push({
            ...attObj,
            id: attObj.id || docId,
            answers: attObj.answers || {},
            flaggedQuestionIds: Array.isArray(attObj.flaggedQuestionIds)
              ? attObj.flaggedQuestionIds
              : [],
            manualScores: attObj.manualScores || {},
            violations: Array.isArray(attObj.violations) ? attObj.violations : [],
            activityLogs: Array.isArray(attObj.activityLogs) ? attObj.activityLogs : [],
          });
        }
      });
      items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      callback(items);
    });
  },

  /**
   * Real-time listener for semester exam rankings (settings/rnk-*)
   */
  subscribeSemesterRanks(callback: (ranks: SemesterRankRecord[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: SemesterRankRecord[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(RANK_DOC_PREFIX)) {
          const raw = data as unknown as SemesterRankRecord & { _kind?: string };
          const { _kind, ...rankObj } = raw;
          void _kind;
          items.push({
            ...rankObj,
            id: rankObj.id || docId.slice(RANK_DOC_PREFIX.length),
          });
        }
      });
      items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      callback(items);
    });
  },

  /**
   * Real-time listener for remedial & violation records (settings/rem-*)
   */
  subscribeRemedialRecords(callback: (records: RemedialRecord[]) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const items: RemedialRecord[] = [];
      docsMap.forEach((data, docId) => {
        if (docId.startsWith(REM_DOC_PREFIX)) {
          const raw = data as unknown as RemedialRecord & { _kind?: string };
          const { _kind, ...remObj } = raw;
          void _kind;
          items.push({
            ...remObj,
            id: remObj.id || docId.slice(REM_DOC_PREFIX.length),
            score: typeof remObj.score === 'number' ? remObj.score : Number(remObj.score || 0),
            violation: remObj.violation ?? '-',
          });
        }
      });
      items.sort((a, b) =>
        (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
      );
      callback(items);
    });
  },

  /**
   * Real-time listener for remedial passing grade configuration (settings/remedial_config)
   */
  subscribeRemedialConfig(callback: (config: RemedialConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get(REMEDIAL_CONFIG_DOC_ID) as (RemedialConfig & { _kind?: string }) | undefined;
      if (data) {
        callback({
          defaultPassingGrade:
            typeof data.defaultPassingGrade === 'number' && !Number.isNaN(data.defaultPassingGrade)
              ? data.defaultPassingGrade
              : 75,
          subjectPassingGrades:
            data.subjectPassingGrades && typeof data.subjectPassingGrades === 'object'
              ? data.subjectPassingGrades
              : {},
          updatedAt: data.updatedAt,
          updatedBy: data.updatedBy,
        });
      } else {
        callback({ defaultPassingGrade: 75, subjectPassingGrades: {} });
      }
    });
  },

  /**
   * Real-time listener for shared Google Sheets target configuration (settings/gsheets_config)
   */
  subscribeGsheetsConfig(callback: (config: GoogleSheetsSyncConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get(GSHEETS_CONFIG_DOC_ID) as
        | (Partial<GoogleSheetsSyncConfig> & { _kind?: string })
        | undefined;
      if (data) {
        const { _kind, ...rest } = data;
        void _kind;
        const cleanId = (rest.spreadsheetId || '').trim() || PRIMARY_GOOGLE_SHEET_ID;
        callback({
          ...DEFAULT_GSHEETS_CONFIG,
          ...rest,
          spreadsheetId: cleanId,
          spreadsheetTitle:
            rest.spreadsheetTitle || DEFAULT_GSHEETS_CONFIG.spreadsheetTitle,
          spreadsheetUrl:
            rest.spreadsheetUrl ||
            (cleanId === PRIMARY_GOOGLE_SHEET_ID
              ? PRIMARY_GOOGLE_SHEET_URL
              : `https://docs.google.com/spreadsheets/d/${cleanId}/edit`),
        });
      }
    });
  },

  /**
   * Real-time listener for Letterhead
   */
  subscribeLetterhead(callback: (letterhead: LetterheadConfig) => void): () => void {
    return subscribeSharedSettings((docsMap) => {
      const data = docsMap.get('letterhead') as LetterheadConfig | undefined;
      if (data) {
        callback(data);
      }
    });
  },

  /**
   * Save or update student
   */
  async saveStudent(student: Student): Promise<void> {
    try {
      await setDoc(doc(db, COLLECTIONS.STUDENTS, student.id), stripUndefined(student));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.STUDENTS}/${student.id}`);
    }
  },

  /**
   * Batch save students (atomic upload synchronization)
   */
  async batchSaveStudents(students: Student[]): Promise<void> {
    try {
      await commitBatchedWrites(
        students.map((student) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.STUDENTS, student.id),
          data: student,
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.STUDENTS);
    }
  },

  /**
   * Delete student + cascade delete associated attendance logs
   */
  async deleteStudent(studentId: string): Promise<void> {
    try {
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = [
        { type: 'delete', ref: doc(db, COLLECTIONS.STUDENTS, studentId) },
      ];
      const attSnap = await getDocs(
        query(collection(db, COLLECTIONS.ATTENDANCE), where('studentId', '==', studentId))
      );
      attSnap.forEach((d) => {
        ops.push({ type: 'delete', ref: d.ref });
      });
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.STUDENTS}/${studentId}`);
    }
  },

  /**
   * Batch delete selected students + their attendance records
   */
  async deleteStudentsByIds(studentIds: string[]): Promise<void> {
    try {
      if (studentIds.length === 0) return;
      const idSet = new Set(studentIds);
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = studentIds.map((id) => ({
        type: 'delete',
        ref: doc(db, COLLECTIONS.STUDENTS, id),
      }));

      const attSnap = await getDocs(collection(db, COLLECTIONS.ATTENDANCE));
      attSnap.forEach((d) => {
        const data = d.data() as AttendanceRecord;
        if (idSet.has(data.studentId)) {
          ops.push({ type: 'delete', ref: d.ref });
        }
      });

      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.STUDENTS);
    }
  },

  /**
   * Clear all students + attendance
   */
  async clearStudentsData(): Promise<void> {
    try {
      const [studentsSnap, attSnap] = await Promise.all([
        getDocs(collection(db, COLLECTIONS.STUDENTS)),
        getDocs(collection(db, COLLECTIONS.ATTENDANCE)),
      ]);
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = [];
      studentsSnap.forEach((d) => ops.push({ type: 'delete', ref: d.ref }));
      attSnap.forEach((d) => ops.push({ type: 'delete', ref: d.ref }));
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.STUDENTS);
    }
  },

  /**
   * Save or update attendance record
   */
  async saveAttendanceRecord(record: AttendanceRecord): Promise<void> {
    try {
      await setDoc(doc(db, COLLECTIONS.ATTENDANCE, record.id), stripUndefined(record));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.ATTENDANCE}/${record.id}`);
    }
  },

  /**
   * Batch save attendance records
   */
  async batchSaveAttendanceRecords(records: AttendanceRecord[]): Promise<void> {
    try {
      await commitBatchedWrites(
        records.map((record) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.ATTENDANCE, record.id),
          data: record,
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.ATTENDANCE);
    }
  },

  /**
   * Delete attendance record
   */
  async deleteAttendanceRecord(recordId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTIONS.ATTENDANCE, recordId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.ATTENDANCE}/${recordId}`);
    }
  },

  /**
   * Batch delete selected attendance records
   */
  async deleteAttendanceByIds(recordIds: string[]): Promise<void> {
    try {
      if (recordIds.length === 0) return;
      await commitBatchedWrites(
        recordIds.map((id) => ({
          type: 'delete',
          ref: doc(db, COLLECTIONS.ATTENDANCE, id),
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.ATTENDANCE);
    }
  },

  /**
   * Clear all attendance data
   */
  async clearAttendanceData(): Promise<void> {
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.ATTENDANCE));
      await commitBatchedWrites(
        snap.docs.map((d) => ({
          type: 'delete',
          ref: d.ref,
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.ATTENDANCE);
    }
  },

  /**
   * Save category
   */
  async saveCategory(category: AttendanceCategory): Promise<void> {
    try {
      await setDoc(doc(db, COLLECTIONS.CATEGORIES, category.id), stripUndefined(category));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.CATEGORIES}/${category.id}`);
    }
  },

  /**
   * Delete category
   */
  async deleteCategory(categoryId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, COLLECTIONS.CATEGORIES, categoryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.CATEGORIES}/${categoryId}`);
    }
  },

  /**
   * Save or update user account
   */
  async saveUser(user: User): Promise<void> {
    const docId = toUserDocId(user.id);
    try {
      await setDoc(doc(db, COLLECTIONS.SETTINGS, docId), stripUndefined({ ...user, _kind: 'user' }));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Update user online presence fields atomically without overwriting permissions/password
   */
  async updateUserPresence(
    userId: string,
    presence: {
      isOnline: boolean;
      lastSeenAt: string;
      lastLoginAt?: string;
      activeSessionId?: string;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      activeSessions?: Record<string, UserSessionInfo>;
    }
  ): Promise<void> {
    const docId = toUserDocId(userId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...presence, _kind: 'user' }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Keepalive REST update for user presence when tab/browser is closing or losing focus
   */
  updateUserPresenceKeepalive(
    userId: string,
    presence: {
      isOnline: boolean;
      lastSeenAt: string;
      activeSessionId?: string;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      sessionId?: string;
      sessionInfo?: UserSessionInfo;
    }
  ): void {
    if (typeof fetch === 'undefined') return;
    const docId = toUserDocId(userId);
    const payload: Record<string, unknown> = {
      isOnline: presence.isOnline,
      isSplitScreen: Boolean(presence.isSplitScreen),
      lastSeenAt: presence.lastSeenAt,
      _kind: 'user',
    };
    const masks = ['isOnline', 'isSplitScreen', 'lastSeenAt', '_kind'];

    if (presence.activeSessionId) {
      payload.activeSessionId = presence.activeSessionId;
      masks.push('activeSessionId');
    }
    if (presence.currentTab) {
      payload.currentTab = presence.currentTab;
      masks.push('currentTab');
    }
    if (presence.currentTabLabel) {
      payload.currentTabLabel = presence.currentTabLabel;
      masks.push('currentTabLabel');
    }
    if (presence.sessionId && presence.sessionInfo) {
      payload.activeSessions = {
        [presence.sessionId]: presence.sessionInfo,
      };
      const safeSegment = /^[A-Za-z_][A-Za-z0-9_]*$/.test(presence.sessionId)
        ? presence.sessionId
        : `\`${presence.sessionId}\``;
      masks.push(`activeSessions.${safeSegment}`);
    }

    try {
      fetch(buildSettingsRestUrl(docId, masks), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: toFirestoreFields(stripUndefined(payload)) }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort keepalive write
    }
  },

  /**
   * Keepalive REST write for supervision alerts during pagehide / beforeunload / tab close
   */
  savePresenceAlertKeepalive(alert: AdminPresenceAlert): void {
    if (typeof fetch === 'undefined') return;
    const docId = toAlertDocId(alert.id);
    try {
      fetch(buildSettingsRestUrl(docId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: toFirestoreFields(stripUndefined({ ...alert, _kind: 'alert' })),
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort keepalive write
    }
  },

  /**
   * Save presence / split-screen / dual-login alert for Super Admin
   */
  async savePresenceAlert(alert: AdminPresenceAlert): Promise<void> {
    const docId = toAlertDocId(alert.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...alert, _kind: 'alert' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Mark all presence alerts as read
   */
  async markAllPresenceAlertsRead(alerts: AdminPresenceAlert[]): Promise<void> {
    const unread = alerts.filter((a) => !a.isRead);
    if (unread.length === 0) return;
    try {
      await commitBatchedWrites(
        unread.map((a) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toAlertDocId(a.id)),
          data: { ...a, isRead: true, _kind: 'alert' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Clear all presence alerts
   */
  async clearPresenceAlerts(): Promise<void> {
    try {
      const snap = await getDocs(
        query(collection(db, COLLECTIONS.SETTINGS), where('_kind', '==', 'alert'))
      );
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = [];
      snap.forEach((d) => {
        if (d.id.startsWith(ALERT_DOC_PREFIX)) {
          ops.push({ type: 'delete', ref: d.ref });
        }
      });
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete user account
   */
  async deleteUser(userId: string): Promise<void> {
    const docId = toUserDocId(userId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save shared upload batch log
   */
  async saveUploadBatch(batch: SharedUploadBatch): Promise<void> {
    const docId = toUploadDocId(batch.id);
    try {
      await setDoc(doc(db, COLLECTIONS.SETTINGS, docId), stripUndefined({ ...batch, _kind: 'upload' }));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete shared upload batch (optionally also removes all linked student/attendance records)
   */
  async deleteUploadBatch(upload: SharedUploadBatch, removeLinkedRecords: boolean): Promise<void> {
    const docId = toUploadDocId(upload.id);
    try {
      if (removeLinkedRecords && upload.targetIds && upload.targetIds.length > 0) {
        if (upload.dataType === 'students') {
          await this.deleteStudentsByIds(upload.targetIds);
        } else if (upload.dataType === 'attendance') {
          await this.deleteAttendanceByIds(upload.targetIds);
        }
      }
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update student organization (OSIS, etc.)
   */
  async saveOrganization(org: StudentOrganization): Promise<void> {
    const docId = toOrgDocId(org.id);
    try {
      await setDoc(doc(db, COLLECTIONS.SETTINGS, docId), stripUndefined({ ...org, _kind: 'organization' }));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete student organization
   */
  async deleteOrganization(orgId: string): Promise<void> {
    const docId = toOrgDocId(orgId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update shared announcement / note
   */
  async saveAnnouncement(announcement: SharedAnnouncement): Promise<void> {
    const docId = toAnnouncementDocId(announcement.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...announcement, _kind: 'announcement' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete shared announcement / note
   */
  async deleteAnnouncement(annId: string): Promise<void> {
    const docId = toAnnouncementDocId(annId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update student account (passwordHash, etc.)
   */
  async saveStudentAccount(account: StudentAccountRecord): Promise<void> {
    const docId = toStudentAccountDocId(account.studentId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...account, _kind: 'student_account' }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Update student online presence atomically
   */
  async updateStudentAccountPresence(
    studentId: string,
    presence: {
      isOnline: boolean;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      currentPageDetail?: string;
      lastSeenAt: string;
      lastLoginAt?: string;
      activeSessionId?: string;
      activeSessions?: Record<string, UserSessionInfo>;
    }
  ): Promise<void> {
    const docId = toStudentAccountDocId(studentId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({
          id: studentId,
          studentId,
          ...presence,
          _kind: 'student_account',
        }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Keepalive REST update for student presence on tab close / hide
   */
  updateStudentAccountPresenceKeepalive(
    studentId: string,
    presence: {
      isOnline: boolean;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      currentPageDetail?: string;
      lastSeenAt: string;
      activeSessionId?: string;
      sessionId?: string;
      sessionInfo?: UserSessionInfo;
    }
  ): void {
    if (typeof fetch === 'undefined') return;
    const docId = toStudentAccountDocId(studentId);
    const payload: Record<string, unknown> = {
      id: studentId,
      studentId,
      isOnline: presence.isOnline,
      lastSeenAt: presence.lastSeenAt,
      _kind: 'student_account',
    };
    const masks = ['id', 'studentId', 'isOnline', 'lastSeenAt', '_kind'];

    if (presence.isSplitScreen !== undefined) {
      payload.isSplitScreen = presence.isSplitScreen;
      masks.push('isSplitScreen');
    }
    if (presence.currentTab !== undefined) {
      payload.currentTab = presence.currentTab;
      masks.push('currentTab');
    }
    if (presence.currentTabLabel !== undefined) {
      payload.currentTabLabel = presence.currentTabLabel;
      masks.push('currentTabLabel');
    }
    if (presence.currentPageDetail !== undefined) {
      payload.currentPageDetail = presence.currentPageDetail;
      masks.push('currentPageDetail');
    }
    if (presence.activeSessionId) {
      payload.activeSessionId = presence.activeSessionId;
      masks.push('activeSessionId');
    }
    if (presence.sessionId && presence.sessionInfo) {
      payload.activeSessions = {
        [presence.sessionId]: presence.sessionInfo,
      };
      const safeSegment = /^[A-Za-z_][A-Za-z0-9_]*$/.test(presence.sessionId)
        ? presence.sessionId
        : `\`${presence.sessionId}\``;
      masks.push(`activeSessions.${safeSegment}`);
    }

    try {
      fetch(buildSettingsRestUrl(docId, masks), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: toFirestoreFields(stripUndefined(payload)) }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort keepalive
    }
  },

  /**
   * Save student portal config (editable profile fields + global student announcement)
   */
  async saveStudentPortalConfig(config: StudentPortalConfig): Promise<void> {
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, STU_PORTAL_CONFIG_DOC_ID),
        stripUndefined({ ...config, _kind: 'student_portal_config' })
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${STU_PORTAL_CONFIG_DOC_ID}`
      );
    }
  },

  /**
   * Save or update a master teacher document (settings/tch-*)
   */
  async saveTeacher(teacher: Teacher): Promise<void> {
    const docId = toTeacherDocId(teacher.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...teacher, _kind: 'teacher' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save teachers (bulk import or mass edit)
   */
  async batchSaveTeachers(teachers: Teacher[]): Promise<void> {
    try {
      if (teachers.length === 0) return;
      await commitBatchedWrites(
        teachers.map((teacher) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toTeacherDocId(teacher.id)),
          data: { ...teacher, _kind: 'teacher' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete a teacher and its portal account record
   */
  async deleteTeacher(teacherId: string): Promise<void> {
    const docId = toTeacherDocId(teacherId);
    const accDocId = toTeacherAccountDocId(teacherId);
    try {
      await commitBatchedWrites([
        { type: 'delete', ref: doc(db, COLLECTIONS.SETTINGS, docId) },
        { type: 'delete', ref: doc(db, COLLECTIONS.SETTINGS, accDocId) },
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch delete multiple teachers and their portal account records
   */
  async deleteTeachersByIds(teacherIds: string[]): Promise<void> {
    try {
      if (teacherIds.length === 0) return;
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = [];
      for (const id of teacherIds) {
        ops.push({ type: 'delete', ref: doc(db, COLLECTIONS.SETTINGS, toTeacherDocId(id)) });
        ops.push({ type: 'delete', ref: doc(db, COLLECTIONS.SETTINGS, toTeacherAccountDocId(id)) });
      }
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Save or update teacher portal account (passwordHash, allowedMenus, etc.)
   */
  async saveTeacherAccount(account: TeacherAccountRecord): Promise<void> {
    const docId = toTeacherAccountDocId(account.teacherId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...account, _kind: 'teacher_account' }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Update teacher online presence atomically
   */
  async updateTeacherAccountPresence(
    teacherId: string,
    presence: {
      isOnline: boolean;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      lastSeenAt: string;
      lastLoginAt?: string;
      activeSessionId?: string;
      activeSessions?: Record<string, UserSessionInfo>;
    }
  ): Promise<void> {
    const docId = toTeacherAccountDocId(teacherId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({
          id: teacherId,
          teacherId,
          ...presence,
          _kind: 'teacher_account',
        }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Keepalive REST update for teacher presence on tab close / hide
   */
  updateTeacherAccountPresenceKeepalive(
    teacherId: string,
    presence: {
      isOnline: boolean;
      isSplitScreen?: boolean;
      currentTab?: string;
      currentTabLabel?: string;
      lastSeenAt: string;
      activeSessionId?: string;
      sessionId?: string;
      sessionInfo?: UserSessionInfo;
    }
  ): void {
    if (typeof fetch === 'undefined') return;
    const docId = toTeacherAccountDocId(teacherId);
    const payload: Record<string, unknown> = {
      id: teacherId,
      teacherId,
      isOnline: presence.isOnline,
      lastSeenAt: presence.lastSeenAt,
      _kind: 'teacher_account',
    };
    const masks = ['id', 'teacherId', 'isOnline', 'lastSeenAt', '_kind'];

    if (presence.isSplitScreen !== undefined) {
      payload.isSplitScreen = presence.isSplitScreen;
      masks.push('isSplitScreen');
    }
    if (presence.currentTab !== undefined) {
      payload.currentTab = presence.currentTab;
      masks.push('currentTab');
    }
    if (presence.currentTabLabel !== undefined) {
      payload.currentTabLabel = presence.currentTabLabel;
      masks.push('currentTabLabel');
    }
    if (presence.activeSessionId) {
      payload.activeSessionId = presence.activeSessionId;
      masks.push('activeSessionId');
    }
    if (presence.sessionId && presence.sessionInfo) {
      payload.activeSessions = {
        [presence.sessionId]: presence.sessionInfo,
      };
      const safeSegment = /^[A-Za-z_][A-Za-z0-9_]*$/.test(presence.sessionId)
        ? presence.sessionId
        : `\`${presence.sessionId}\``;
      masks.push(`activeSessions.${safeSegment}`);
    }

    try {
      fetch(buildSettingsRestUrl(docId, masks), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: toFirestoreFields(stripUndefined(payload)) }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort keepalive
    }
  },

  /**
   * Save teacher portal config (editable profile fields & allowed global teacher menus)
   */
  async saveTeacherPortalConfig(config: TeacherPortalConfig): Promise<void> {
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, TEACHER_PORTAL_CONFIG_DOC_ID),
        stripUndefined({ ...config, _kind: 'teacher_portal_config' })
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${TEACHER_PORTAL_CONFIG_DOC_ID}`
      );
    }
  },

  /**
   * Save Super Admin custom sidebar menu order
   */
  async saveMenuOrderConfig(config: MenuOrderConfig): Promise<void> {
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, MENU_ORDER_CONFIG_DOC_ID),
        stripUndefined({ ...config, _kind: 'menu_order_config' })
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${MENU_ORDER_CONFIG_DOC_ID}`
      );
    }
  },

  /**
   * Save or update a personal announcement for one student
   */
  async saveStudentPersonalAnnouncement(item: StudentPersonalAnnouncement): Promise<void> {
    const docId = toStudentAnnouncementDocId(item.studentId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...item, _kind: 'student_announcement' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save personal announcements for imported Excel rows
   */
  async batchSaveStudentPersonalAnnouncements(items: StudentPersonalAnnouncement[]): Promise<void> {
    try {
      if (items.length === 0) return;
      await commitBatchedWrites(
        items.map((item) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toStudentAnnouncementDocId(item.studentId)),
          data: { ...item, _kind: 'student_announcement' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete a student's personal announcement
   */
  async deleteStudentPersonalAnnouncement(studentId: string): Promise<void> {
    const docId = toStudentAnnouncementDocId(studentId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update a school class and its homeroom teacher metadata
   */
  async saveSchoolClass(cls: SchoolClass): Promise<void> {
    const docId = toClassDocId(cls.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...cls, _kind: 'school_class' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete a school class document
   */
  async deleteSchoolClass(classDocId: string): Promise<void> {
    const docId = toClassDocId(classDocId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save users (for walas assignment or class rename cascading)
   */
  async batchSaveUsers(usersList: User[]): Promise<void> {
    try {
      if (usersList.length === 0) return;
      await commitBatchedWrites(
        usersList.map((u) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toUserDocId(u.id)),
          data: { ...u, _kind: 'user' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Read per-device daily registration count from Firestore
   */
  async getDeviceRegistrationCount(deviceId: string, today: string): Promise<number> {
    const docId = toDeviceRegDocId(deviceId);
    try {
      const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, docId));
      if (!snap.exists()) return 0;
      const data = snap.data() as { date?: string; count?: number };
      if (data.date === today && typeof data.count === 'number' && data.count >= 0) {
        return data.count;
      }
      return 0;
    } catch {
      return 0;
    }
  },

  /**
   * Record per-device daily registration count in Firestore
   */
  async recordDeviceRegistration(
    deviceId: string,
    today: string,
    count: number,
    lastRole: string,
    lastLabel: string
  ): Promise<void> {
    const docId = toDeviceRegDocId(deviceId);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({
          deviceId,
          date: today,
          count,
          lastRole,
          lastLabel,
          updatedAt: new Date().toISOString(),
          _kind: 'device_reg_quota',
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save letterhead configuration
   */
  async saveLetterhead(letterhead: LetterheadConfig): Promise<void> {
    try {
      await setDoc(doc(db, COLLECTIONS.SETTINGS, 'letterhead'), stripUndefined(letterhead));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/letterhead`);
    }
  },

  /**
   * Save or update a question in the Bank Soal
   */
  async saveExamQuestion(question: ExamQuestion): Promise<void> {
    const docId = toExamQuestionDocId(question.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...question, _kind: 'exam_question' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save imported questions
   */
  async batchSaveExamQuestions(questions: ExamQuestion[]): Promise<void> {
    try {
      if (questions.length === 0) return;
      await commitBatchedWrites(
        questions.map((q) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toExamQuestionDocId(q.id)),
          data: { ...q, _kind: 'exam_question' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete a question from the Bank Soal
   */
  async deleteExamQuestion(questionId: string): Promise<void> {
    const docId = toExamQuestionDocId(questionId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update an Exam configuration
   */
  async saveExam(exam: ExamConfig): Promise<void> {
    const docId = toExamDocId(exam.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...exam, _kind: 'exam_config' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete an Exam and its associated attempts
   */
  async deleteExam(examId: string): Promise<void> {
    const docId = toExamDocId(examId);
    try {
      const snap = await getDocs(
        query(collection(db, COLLECTIONS.SETTINGS), where('_kind', '==', 'exam_attempt'))
      );
      const ops: Array<{ type: 'delete'; ref: ReturnType<typeof doc> }> = [
        { type: 'delete', ref: doc(db, COLLECTIONS.SETTINGS, docId) },
      ];
      snap.forEach((d) => {
        if (d.id.startsWith(`${EXAM_ATTEMPT_DOC_PREFIX}${examId}__`)) {
          ops.push({ type: 'delete', ref: d.ref });
        }
      });
      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update a student's ExamAttempt (capped logs to stay well under 1 MiB)
   */
  async saveExamAttempt(attempt: ExamAttempt): Promise<void> {
    const docId = toExamAttemptDocId(attempt.id);
    const trimmed: ExamAttempt = {
      ...attempt,
      violations: (attempt.violations || []).slice(-80),
      activityLogs: (attempt.activityLogs || []).slice(-100),
    };
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...trimmed, _kind: 'exam_attempt' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Best-effort keepalive REST update for ExamAttempt during pagehide/beforeunload
   */
  saveExamAttemptKeepalive(attempt: ExamAttempt): void {
    if (typeof fetch === 'undefined') return;
    const docId = toExamAttemptDocId(attempt.id);
    const trimmed: ExamAttempt = {
      ...attempt,
      violations: (attempt.violations || []).slice(-80),
      activityLogs: (attempt.activityLogs || []).slice(-100),
    };
    try {
      fetch(buildSettingsRestUrl(docId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: toFirestoreFields(stripUndefined({ ...trimmed, _kind: 'exam_attempt' })),
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort keepalive
    }
  },

  /**
   * Delete / reset a student's ExamAttempt
   */
  async deleteExamAttempt(attemptId: string): Promise<void> {
    const docId = toExamAttemptDocId(attemptId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update an ExamSubject (teacher & participating class mapping)
   */
  async saveExamSubject(subject: ExamSubject): Promise<void> {
    const docId = toExamSubjectDocId(subject.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...subject, _kind: 'exam_subject' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Delete an ExamSubject
   */
  async deleteExamSubject(subjectId: string): Promise<void> {
    const docId = toExamSubjectDocId(subjectId);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update a student's semester exam ranking
   */
  async saveSemesterRank(record: SemesterRankRecord): Promise<void> {
    const docId = toSemesterRankDocId(record.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...record, _kind: 'semester_rank' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save or update multiple semester ranking records
   */
  async batchSaveSemesterRanks(records: SemesterRankRecord[]): Promise<void> {
    try {
      if (records.length === 0) return;
      await commitBatchedWrites(
        records.map((rec) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toSemesterRankDocId(rec.id)),
          data: { ...rec, _kind: 'semester_rank' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete a semester ranking record (returns student rank state to "Belum")
   */
  async deleteSemesterRank(id: string): Promise<void> {
    const docId = toSemesterRankDocId(id);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Save or update a single remedial record
   */
  async saveRemedialRecord(record: RemedialRecord): Promise<void> {
    const docId = toRemedialDocId(record.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, docId),
        stripUndefined({ ...record, _kind: 'remedial_record' })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Batch save or update remedial records (from Excel, JSON, or multi-row manual input)
   */
  async batchSaveRemedialRecords(records: RemedialRecord[]): Promise<void> {
    try {
      if (records.length === 0) return;
      await commitBatchedWrites(
        records.map((rec) => ({
          type: 'set',
          ref: doc(db, COLLECTIONS.SETTINGS, toRemedialDocId(rec.id)),
          data: { ...rec, _kind: 'remedial_record' },
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Delete a single remedial record
   */
  async deleteRemedialRecord(id: string): Promise<void> {
    const docId = toRemedialDocId(id);
    try {
      await deleteDoc(doc(db, COLLECTIONS.SETTINGS, docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTIONS.SETTINGS}/${docId}`);
    }
  },

  /**
   * Bulk delete selected remedial records
   */
  async deleteRemedialRecordsBulk(ids: string[]): Promise<void> {
    try {
      if (ids.length === 0) return;
      await commitBatchedWrites(
        ids.map((id) => ({
          type: 'delete',
          ref: doc(db, COLLECTIONS.SETTINGS, toRemedialDocId(id)),
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Save remedial passing grade threshold configuration (Admin / Super Admin)
   */
  async saveRemedialConfig(config: RemedialConfig): Promise<void> {
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, REMEDIAL_CONFIG_DOC_ID),
        stripUndefined({ ...config, _kind: 'remedial_config' })
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${REMEDIAL_CONFIG_DOC_ID}`
      );
    }
  },

  /**
   * Save linked Google Sheets metadata configuration across admin sessions (no OAuth tokens stored)
   */
  async saveGsheetsConfig(config: GoogleSheetsSyncConfig): Promise<void> {
    try {
      await setDoc(
        doc(db, COLLECTIONS.SETTINGS, GSHEETS_CONFIG_DOC_ID),
        stripUndefined({ ...config, _kind: 'gsheets_config' })
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${GSHEETS_CONFIG_DOC_ID}`
      );
    }
  },

  /**
   * Restore initial SMA IT AL ITTIHAD XII 1 database (students, categories, letterhead; clean attendance & uploads)
   */
  async resetDatabaseToFactory(): Promise<void> {
    try {
      const [studentsSnap, attSnap, catsSnap, settingsSnap] = await Promise.all([
        getDocs(collection(db, COLLECTIONS.STUDENTS)),
        getDocs(collection(db, COLLECTIONS.ATTENDANCE)),
        getDocs(collection(db, COLLECTIONS.CATEGORIES)),
        getDocs(collection(db, COLLECTIONS.SETTINGS)),
      ]);

      const ops: Array<
        { type: 'set'; ref: ReturnType<typeof doc>; data: unknown } | { type: 'delete'; ref: ReturnType<typeof doc> }
      > = [];

      studentsSnap.forEach((d) => ops.push({ type: 'delete', ref: d.ref }));
      attSnap.forEach((d) => ops.push({ type: 'delete', ref: d.ref }));
      catsSnap.forEach((d) => ops.push({ type: 'delete', ref: d.ref }));
      settingsSnap.forEach((d) => {
        if (d.id.startsWith(UPLOAD_DOC_PREFIX)) {
          ops.push({ type: 'delete', ref: d.ref });
        }
      });

      STUDENTS_XII_1.forEach((s) =>
        ops.push({ type: 'set', ref: doc(db, COLLECTIONS.STUDENTS, s.id), data: s })
      );
      DEFAULT_CATEGORIES.forEach((c) =>
        ops.push({ type: 'set', ref: doc(db, COLLECTIONS.CATEGORIES, c.id), data: c })
      );
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, 'letterhead'),
        data: DEFAULT_LETTERHEAD,
      });
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, 'system'),
        data: {
          initialized: true,
          seededAt: new Date().toISOString(),
          school: 'SMA IT AL ITTIHAD',
        },
      });

      await commitBatchedWrites(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
    }
  },

  /**
   * Restore school collections from a Google Sheets / JSON backup snapshot
   */
  async restoreFromBackupPayload(payload: DatabaseBackupPayload): Promise<{ restoredDocs: number }> {
    const ops: Array<
      { type: 'set'; ref: ReturnType<typeof doc>; data: unknown }
    > = [];
    const d = payload.data;

    (d.students || []).forEach((s) =>
      ops.push({ type: 'set', ref: doc(db, COLLECTIONS.STUDENTS, s.id), data: s })
    );
    (d.attendanceRecords || []).forEach((r) =>
      ops.push({ type: 'set', ref: doc(db, COLLECTIONS.ATTENDANCE, r.id), data: r })
    );
    (d.categories || []).forEach((c) =>
      ops.push({ type: 'set', ref: doc(db, COLLECTIONS.CATEGORIES, c.id), data: c })
    );
    (d.teachers || []).forEach((t) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toTeacherDocId(t.id)),
        data: { ...t, _kind: 'teacher' },
      })
    );
    (d.schoolClasses || []).forEach((cls) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toClassDocId(cls.id)),
        data: { ...cls, _kind: 'school_class' },
      })
    );
    (d.examSubjects || []).forEach((sub) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toExamSubjectDocId(sub.id)),
        data: { ...sub, _kind: 'exam_subject' },
      })
    );
    (d.examQuestions || []).forEach((q) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toExamQuestionDocId(q.id)),
        data: { ...q, _kind: 'exam_question' },
      })
    );
    (d.exams || []).forEach((ex) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toExamDocId(ex.id)),
        data: { ...ex, _kind: 'exam_config' },
      })
    );
    (d.examAttempts || []).forEach((att) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toExamAttemptDocId(att.id)),
        data: {
          ...att,
          violations: (att.violations || []).slice(-80),
          activityLogs: (att.activityLogs || []).slice(-100),
          _kind: 'exam_attempt',
        },
      })
    );
    (d.remedialRecords || []).forEach((rem) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toRemedialDocId(rem.id)),
        data: { ...rem, _kind: 'remedial_record' },
      })
    );
    (d.announcements || []).forEach((ann) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toAnnouncementDocId(ann.id)),
        data: { ...ann, _kind: 'announcement' },
      })
    );
    (d.organizations || []).forEach((org) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toOrgDocId(org.id)),
        data: { ...org, _kind: 'organization' },
      })
    );
    (d.semesterRanks || []).forEach((rnk) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toSemesterRankDocId(rnk.id)),
        data: { ...rnk, _kind: 'semester_rank' },
      })
    );
    Object.values(d.studentAccounts || {}).forEach((acc) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toStudentAccountDocId(acc.studentId)),
        data: { ...acc, _kind: 'student_account' },
      })
    );
    Object.values(d.teacherAccounts || {}).forEach((acc) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toTeacherAccountDocId(acc.teacherId)),
        data: { ...acc, _kind: 'teacher_account' },
      })
    );

    (d.users || []).forEach((u) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toUserDocId(u.id)),
        data: { ...u, _kind: 'user' },
      })
    );
    (d.uploads || []).forEach((upl) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toUploadDocId(upl.id)),
        data: { ...upl, _kind: 'upload' },
      })
    );
    Object.values(d.studentPersonalAnnouncements || {}).forEach((pa) =>
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, toStudentAnnouncementDocId(pa.studentId || pa.id)),
        data: { ...pa, _kind: 'student_personal_announcement' },
      })
    );

    if (d.remedialConfig) {
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, REMEDIAL_CONFIG_DOC_ID),
        data: { ...d.remedialConfig, _kind: 'remedial_config' },
      });
    }
    if (d.letterhead) {
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, 'letterhead'),
        data: d.letterhead,
      });
    }
    if (d.studentPortalConfig) {
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, STU_PORTAL_CONFIG_DOC_ID),
        data: { ...d.studentPortalConfig, _kind: 'student_portal_config' },
      });
    }
    if (d.teacherPortalConfig) {
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, TEACHER_PORTAL_CONFIG_DOC_ID),
        data: { ...d.teacherPortalConfig, _kind: 'teacher_portal_config' },
      });
    }
    if (d.menuOrderConfig) {
      ops.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.SETTINGS, MENU_ORDER_CONFIG_DOC_ID),
        data: { ...d.menuOrderConfig, _kind: 'menu_order_config' },
      });
    }

    try {
      await commitBatchedWrites(ops);
      return { restoredDocs: ops.length };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
      return { restoredDocs: 0 };
    }
  },

  /**
   * Remove heavy webcam base64 snapshots from finished exam attempts to reduce Firestore payload & quota usage
   */
  async pruneExamWebcamSnapshots(attempts: ExamAttempt[]): Promise<number> {
    const targets = attempts.filter(
      (a) =>
        a.status === 'selesai' &&
        Boolean(a.lastWebcamSnapshotDataUrl && a.lastWebcamSnapshotDataUrl.startsWith('data:image'))
    );
    if (targets.length === 0) return 0;

    try {
      await commitBatchedWrites(
        targets.map((a) => {
          const cleaned: ExamAttempt = { ...a };
          delete cleaned.lastWebcamSnapshotDataUrl;
          return {
            type: 'set',
            ref: doc(db, COLLECTIONS.SETTINGS, toExamAttemptDocId(a.id)),
            data: { ...cleaned, _kind: 'exam_attempt' },
          };
        })
      );
      return targets.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTIONS.SETTINGS);
      return 0;
    }
  },
};
