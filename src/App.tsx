/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Student,
  AttendanceRecord,
  AttendanceCategory,
  User,
  ApiSyncConfig,
  SyncLog,
  NotificationLog,
  AttendanceStatus,
  LetterheadConfig,
  SharedUploadBatch,
  StudentOrganization,
  SharedAnnouncement,
  AdminAlertType,
  AdminPresenceAlert,
  UserSessionInfo,
  StudentEditableField,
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
  TeacherEditableField,
  TeacherAccountRecord,
  TeacherPortalConfig,
  MenuOrderConfig,
  RemedialRecord,
  RemedialConfig,
} from './types';
import { StorageService } from './services/storage';
import { ApiSyncService } from './services/apiSyncService';
import { FirestoreService } from './services/firestoreService';
import {
  appendBackupToGoogleSheet,
  buildBackupPayload,
  DatabaseBackupPayload,
  GoogleSheetsSyncConfig,
  loadGoogleSheetsConfig,
  saveGoogleSheetsConfig,
} from './services/googleSheetsService';
import { pushAllTextTablesToGoogleSheets } from './services/googleSheetsDatabase';
import { getWorkspaceAccessToken } from './services/googleWorkspaceAuth';
import { sanitizeDocId } from './services/crypto';
import { getLocalDateStr } from './utils/dateUtils';
import {
  getUserAllowedMenus,
  DEFAULT_WALAS_MENUS,
  DEFAULT_SIDEBAR_MENU_ORDER,
  mergeWithDefaultMenuOrder,
} from './utils/permissions';
import {
  isSubjectAttendanceCategoryId,
  buildSubjectAttendanceCategories,
  resolveTeacherAssignedSubjects,
} from './utils/subjectAttendance';
import {
  getUserPresenceSummary,
  detectSplitScreen,
  getDeviceLabel,
  getTabDisplayLabel,
} from './utils/presence';
import { doesQuestionMatchExamTarget } from './components/Exam/examUtils';
import {
  ShieldAlert,
  MonitorSmartphone,
  SplitSquareHorizontal,
  LogOut as LogOutIcon,
  ArrowLeftRight,
  PlusSquare,
  AlertOctagon,
  AlertTriangle,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  testFirestoreConnection,
  subscribeFirestoreQuotaExceeded,
  FIRESTORE_PRICING_URL,
  FIRESTORE_UPGRADE_URL,
  type FirestoreErrorInfo,
} from './lib/firebase';

import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/Dashboard/DashboardView';
import { QrScannerView } from './components/Scanner/QrScannerView';
import { AttendanceTable } from './components/Attendance/AttendanceTable';
import { ManualAttendanceModal } from './components/Attendance/ManualAttendanceModal';
import { MonthlyRecapMatrix } from './components/Recap/MonthlyRecapMatrix';
import { StudentList } from './components/Students/StudentList';
import { CategoryManager } from './components/Categories/CategoryManager';
import { ParentNotificationCenter } from './components/Notifications/ParentNotificationCenter';
import { ApiConfigView } from './components/Sync/ApiConfigView';
import { UserManagement } from './components/Auth/UserManagement';
import { LoginModal } from './components/Auth/LoginModal';
import { DatabaseManagerView } from './components/Database/DatabaseManagerView';
import { AbsentInputView } from './components/Attendance/AbsentInputView';
import { OrganizationAttendanceView } from './components/Organization/OrganizationAttendanceView';
import { WalasView } from './components/Walas/WalasView';
import { AnnouncementsView } from './components/Announcements/AnnouncementsView';
import { StudentDashboardView } from './components/StudentPortal/StudentDashboardView';
import { StudentAccountManagerView } from './components/StudentPortal/StudentAccountManagerView';
import { StudentAnnouncementManagerView } from './components/StudentPortal/StudentAnnouncementManagerView';
import { ClassManagerView } from './components/Classes/ClassManagerView';
import { ExamPortalView } from './components/Exam/ExamPortalView';
import { RemedialExamView } from './components/Exam/RemedialExamView';
import { StudentExamRunner } from './components/Exam/StudentExamRunner';
import { SemesterRankingView } from './components/Ranking/SemesterRankingView';
import { TeacherManagerView } from './components/Teachers/TeacherManagerView';
import { TeacherDashboardView } from './components/Teachers/TeacherDashboardView';
import { TeacherSubjectAttendanceView } from './components/Teachers/TeacherSubjectAttendanceView';
import { StudentSubjectRecapView } from './components/StudentPortal/StudentSubjectRecapView';
import { StudentProfileView } from './components/StudentPortal/StudentProfileView';
import { RemedialView } from './components/Remedial/RemedialView';
import { StudentRemedialView } from './components/StudentPortal/StudentRemedialView';
import { SubjectManagerView } from './components/Subjects/SubjectManagerView';

const DEFAULT_ORGANIZATIONS: StudentOrganization[] = [
  {
    id: 'org-osis',
    name: 'OSIS',
    description: 'Organisasi Siswa Intra Sekolah SMA IT AL ITTIHAD',
    memberStudentIds: [],
    createdAt: getLocalDateStr(),
  },
];

export default function App() {
  // Mandatory Admin-Only Session State (held in memory only; requires admin login on entry)
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>(() => StorageService.getUsers());
  const [students, setStudents] = useState<Student[]>(() => StorageService.getStudents());
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[]>([]);
  const [categories, setCategories] = useState<AttendanceCategory[]>(() => StorageService.getCategories());
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() => StorageService.getAttendance());
  const [uploads, setUploads] = useState<SharedUploadBatch[]>([]);
  const [announcements, setAnnouncements] = useState<SharedAnnouncement[]>([]);
  const [organizations, setOrganizations] = useState<StudentOrganization[]>(DEFAULT_ORGANIZATIONS);
  const [apiConfig, setApiConfig] = useState<ApiSyncConfig>(() => StorageService.getApiConfig());
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>(() => StorageService.getSyncLogs());
  const [notifications, setNotifications] = useState<NotificationLog[]>(() => StorageService.getNotifications());
  const [letterhead, setLetterhead] = useState<LetterheadConfig>(() => StorageService.getLetterhead());
  const [studentAccounts, setStudentAccounts] = useState<Record<string, StudentAccountRecord>>({});
  const [studentPortalConfig, setStudentPortalConfig] = useState<StudentPortalConfig>({
    editableFields: [],
  });
  const [studentPersonalAnnouncements, setStudentPersonalAnnouncements] = useState<
    Record<string, StudentPersonalAnnouncement>
  >({});
  const [examSubjects, setExamSubjects] = useState<ExamSubject[]>([]);
  const [examQuestions, setExamQuestions] = useState<ExamQuestion[]>([]);
  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [examAttempts, setExamAttempts] = useState<ExamAttempt[]>([]);
  const [semesterRanks, setSemesterRanks] = useState<SemesterRankRecord[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>(() => StorageService.getTeachers());
  const [teacherAccounts, setTeacherAccounts] = useState<Record<string, TeacherAccountRecord>>({});
  const [teacherPortalConfig, setTeacherPortalConfig] = useState<TeacherPortalConfig>({
    editableFields: [],
  });
  const [menuOrderConfig, setMenuOrderConfig] = useState<MenuOrderConfig>(() => {
    try {
      const saved = window.localStorage?.getItem('alittihad_menu_order_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<MenuOrderConfig>;
        if (Array.isArray(parsed.menuOrder) && parsed.menuOrder.length > 0) {
          return { menuOrder: mergeWithDefaultMenuOrder(parsed.menuOrder) };
        }
      }
    } catch {
      // ignore localStorage read error
    }
    return { menuOrder: DEFAULT_SIDEBAR_MENU_ORDER };
  });
  const [remedialRecords, setRemedialRecords] = useState<RemedialRecord[]>([]);
  const [remedialConfig, setRemedialConfig] = useState<RemedialConfig>({
    defaultPassingGrade: 75,
    subjectPassingGrades: {},
  });

  // Sync & UI States
  const [isDbSyncing, setIsDbSyncing] = useState<boolean>(true);
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState<boolean>(true);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [absentClassFilter, setAbsentClassFilter] = useState<string>('all');
  const [presenceAlerts, setPresenceAlerts] = useState<AdminPresenceAlert[]>([]);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(() => new Set());
  const [proctorSoundEnabled, setProctorSoundEnabled] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem('alittihad_proctor_sound') !== 'false'
        : true;
    } catch {
      return true;
    }
  });
  const [quotaExceededInfo, setQuotaExceededInfo] = useState<FirestoreErrorInfo | null>(null);
  const [quotaBannerDismissed, setQuotaBannerDismissed] = useState<boolean>(false);
  const [gsheetsConfig, setGsheetsConfig] = useState<GoogleSheetsSyncConfig>(() =>
    loadGoogleSheetsConfig()
  );

  const todayStr = getLocalDateStr();
  const adminNotificationsEnabled = studentPortalConfig.adminNotificationsEnabled !== false;
  const activityRecordingEnabled = studentPortalConfig.activityRecordingEnabled !== false;
  const studentMonitoringEnabled = studentPortalConfig.studentMonitoringEnabled !== false;

  const sessionIdRef = useRef(`sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const deviceLabelRef = useRef(getDeviceLabel());
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const usersRef = useRef<User[]>(users);
  usersRef.current = users;
  const studentsRef = useRef<Student[]>(students);
  studentsRef.current = students;
  const teachersRef = useRef<Teacher[]>(teachers);
  teachersRef.current = teachers;
  const studentAccountsRef = useRef<Record<string, StudentAccountRecord>>(studentAccounts);
  studentAccountsRef.current = studentAccounts;
  const studentPortalConfigRef = useRef<StudentPortalConfig>(studentPortalConfig);
  studentPortalConfigRef.current = studentPortalConfig;
  const teacherAccountsRef = useRef<Record<string, TeacherAccountRecord>>(teacherAccounts);
  teacherAccountsRef.current = teacherAccounts;
  const isPrintingRef = useRef<boolean>(false);
  const proctorSoundRef = useRef<boolean>(proctorSoundEnabled);
  proctorSoundRef.current = proctorSoundEnabled;
  const activityRecordingEnabledRef = useRef<boolean>(activityRecordingEnabled);
  activityRecordingEnabledRef.current = activityRecordingEnabled;
  const studentMonitoringEnabledRef = useRef<boolean>(studentMonitoringEnabled);
  studentMonitoringEnabledRef.current = studentMonitoringEnabled;
  const studentPageDetailRef = useRef<string>('');
  const lastStudentDetailSyncAtRef = useRef<number>(0);
  const lastChimedAlertIdRef = useRef<string>('');

  const lastVisibilityActiveRef = useRef<boolean>(true);
  const lastSplitRef = useRef<boolean>(false);
  const lastMultiLoginRef = useRef<boolean>(false);
  const lastAlertSentAtRef = useRef<Record<string, number>>({});
  const effectiveTabRef = useRef<string>('dashboard');
  const lastRecordedTabRef = useRef<string>('');
  const todayAttendanceLoadedRef = useRef<boolean>(false);
  const latestTodayRecordsRef = useRef<AttendanceRecord[]>([]);
  const todayStrRef = useRef<string>(todayStr);
  todayStrRef.current = todayStr;

  const emitPresenceAlert = useCallback(
    (
      targetUser: User,
      type: AdminAlertType,
      message: string,
      extra?: {
        screenInfo?: string;
        activeSessionCount?: number;
        fromTab?: string;
        toTab?: string;
        force?: boolean;
        keepalive?: boolean;
      }
    ) => {
      if (!activityRecordingEnabledRef.current) return;
      if (targetUser.role === 'super_admin' || targetUser.role === 'siswa') return;
      const now = Date.now();
      const dedupeKey = `${targetUser.id}:${type}`;
      const lastSent = lastAlertSentAtRef.current[dedupeKey] || 0;
      const cooldownMs =
        type === 'pindah_tab' || type === 'buat_tab_baru' || type === 'keluar_aplikasi'
          ? 800
          : type === 'keluar_browser' || type === 'kembali_aktif'
          ? 1200
          : 10000;
      if (!extra?.force && now - lastSent < cooldownMs) return;
      lastAlertSentAtRef.current[dedupeKey] = now;

      const alertObj: AdminPresenceAlert = {
        id: `alt-${now}-${Math.random().toString(36).slice(2, 7)}`,
        userId: targetUser.id,
        username: targetUser.username,
        userName: targetUser.name,
        userRole: targetUser.role,
        assignedClassId: targetUser.assignedClassId,
        type,
        message,
        deviceLabel: deviceLabelRef.current,
        screenInfo: extra?.screenInfo,
        fromTab: extra?.fromTab,
        toTab: extra?.toTab,
        activeSessionCount: extra?.activeSessionCount,
        sessionId: sessionIdRef.current,
        createdAt: new Date(now).toISOString(),
        isRead: false,
      };

      setPresenceAlerts((prev) => [alertObj, ...prev].slice(0, 80));
      FirestoreService.savePresenceAlert(alertObj).catch(console.warn);
      if (
        extra?.keepalive ||
        type === 'keluar_aplikasi' ||
        type === 'keluar_browser' ||
        type === 'buat_tab_baru'
      ) {
        FirestoreService.savePresenceAlertKeepalive(alertObj);
      }
    },
    []
  );

  // Real-time online presence, browser visibility/exit, and split-screen monitoring
  useEffect(() => {
    const activeUserId = currentUser?.id;
    if (!activeUserId) {
      lastVisibilityActiveRef.current = true;
      lastSplitRef.current = false;
      lastMultiLoginRef.current = false;
      lastRecordedTabRef.current = '';
      return;
    }

    const syncMySession = (
      isActiveNow: boolean,
      overrideSplit?: boolean,
      useKeepalive: boolean = false
    ) => {
      const userObj = currentUserRef.current;
      if (!userObj) return;
      const nowIso = new Date().toISOString();
      const splitCheck =
        overrideSplit !== undefined
          ? { isSplit: overrideSplit, screenInfo: detectSplitScreen().screenInfo }
          : detectSplitScreen();
      const activeTabId = effectiveTabRef.current || 'dashboard';
      const activeTabLabel = getTabDisplayLabel(activeTabId);
      const activePageDetail =
        userObj.role === 'siswa'
          ? studentMonitoringEnabledRef.current
            ? studentPageDetailRef.current || activeTabLabel
            : undefined
          : undefined;

      const sessionObj: UserSessionInfo = {
        sessionId: sessionIdRef.current,
        deviceLabel: deviceLabelRef.current,
        isActive: isActiveNow,
        isSplitScreen: isActiveNow ? splitCheck.isSplit : false,
        currentTab:
          userObj.role === 'siswa' && !studentMonitoringEnabledRef.current
            ? undefined
            : activeTabId,
        currentTabLabel:
          userObj.role === 'siswa' && !studentMonitoringEnabledRef.current
            ? undefined
            : activeTabLabel,
        currentPageDetail: activePageDetail,
        lastSeenAt: nowIso,
        screenInfo: splitCheck.screenInfo,
      };

      if (userObj.role === 'siswa' && userObj.studentId) {
        const studentId = userObj.studentId;
        const existingAcc = studentAccountsRef.current[studentId];
        const nextStuSessions: Record<string, UserSessionInfo> = {
          ...(existingAcc?.activeSessions || {}),
          [sessionIdRef.current]: sessionObj,
        };
        const hasAnyActiveStu = Object.values(nextStuSessions).some((s) => s?.isActive);
        const monitorEnabled = studentMonitoringEnabledRef.current;

        setStudentAccounts((prev) => {
          const prevAcc = prev[studentId] || {
            id: studentId,
            studentId,
            isCustomPassword: false,
          };
          return {
            ...prev,
            [studentId]: {
              ...prevAcc,
              isOnline: hasAnyActiveStu,
              isSplitScreen: monitorEnabled ? sessionObj.isSplitScreen : prevAcc.isSplitScreen,
              currentTab: monitorEnabled ? activeTabId : prevAcc.currentTab,
              currentTabLabel: monitorEnabled ? activeTabLabel : prevAcc.currentTabLabel,
              currentPageDetail: monitorEnabled ? activePageDetail : prevAcc.currentPageDetail,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: {
                ...(prevAcc.activeSessions || {}),
                [sessionIdRef.current]: sessionObj,
              },
            },
          };
        });

        FirestoreService.updateStudentAccountPresence(studentId, {
          isOnline: hasAnyActiveStu,
          ...(monitorEnabled
            ? {
                isSplitScreen: sessionObj.isSplitScreen,
                currentTab: activeTabId,
                currentTabLabel: activeTabLabel,
                currentPageDetail: activePageDetail,
              }
            : {}),
          lastSeenAt: nowIso,
          activeSessionId: sessionIdRef.current,
          activeSessions: {
            [sessionIdRef.current]: sessionObj,
          },
        }).catch(console.warn);

        if (!isActiveNow || useKeepalive) {
          FirestoreService.updateStudentAccountPresenceKeepalive(studentId, {
            isOnline: hasAnyActiveStu,
            ...(monitorEnabled
              ? {
                  isSplitScreen: sessionObj.isSplitScreen,
                  currentTab: activeTabId,
                  currentTabLabel: activeTabLabel,
                  currentPageDetail: activePageDetail,
                }
              : {}),
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            sessionId: sessionIdRef.current,
            sessionInfo: sessionObj,
          });
        }
        return splitCheck;
      }

      if (userObj.teacherId) {
        const teacherId = userObj.teacherId;
        const existingTAcc = teacherAccountsRef.current[teacherId];
        const nextTchSessions: Record<string, UserSessionInfo> = {
          ...(existingTAcc?.activeSessions || {}),
          [sessionIdRef.current]: sessionObj,
        };
        const hasAnyActiveTch = Object.values(nextTchSessions).some((s) => s?.isActive);

        setTeacherAccounts((prev) => {
          const prevAcc = prev[teacherId] || {
            id: teacherId,
            teacherId,
            isCustomPassword: false,
          };
          return {
            ...prev,
            [teacherId]: {
              ...prevAcc,
              isOnline: hasAnyActiveTch,
              isSplitScreen: sessionObj.isSplitScreen,
              currentTab: activeTabId,
              currentTabLabel: activeTabLabel,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: {
                ...(prevAcc.activeSessions || {}),
                [sessionIdRef.current]: sessionObj,
              },
            },
          };
        });

        FirestoreService.updateTeacherAccountPresence(teacherId, {
          isOnline: hasAnyActiveTch,
          isSplitScreen: sessionObj.isSplitScreen,
          currentTab: activeTabId,
          currentTabLabel: activeTabLabel,
          lastSeenAt: nowIso,
          activeSessionId: sessionIdRef.current,
          activeSessions: {
            [sessionIdRef.current]: sessionObj,
          },
        }).catch(console.warn);

        if (!isActiveNow || useKeepalive) {
          FirestoreService.updateTeacherAccountPresenceKeepalive(teacherId, {
            isOnline: hasAnyActiveTch,
            isSplitScreen: sessionObj.isSplitScreen,
            currentTab: activeTabId,
            currentTabLabel: activeTabLabel,
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            sessionId: sessionIdRef.current,
            sessionInfo: sessionObj,
          });
        }
        return splitCheck;
      }

      const existingMap = userObj.activeSessions || {};
      const nextSessionsMap: Record<string, UserSessionInfo> = {
        ...existingMap,
        [sessionIdRef.current]: sessionObj,
      };

      const tempUser: User = { ...userObj, activeSessions: nextSessionsMap };
      const summary = getUserPresenceSummary(
        tempUser,
        userObj.id,
        Date.now(),
        isActiveNow
      );

      setUsers((prev) =>
        prev.map((u) =>
          u.id === userObj.id
            ? {
                ...u,
                isOnline: summary.isOnline,
                isSplitScreen: summary.isSplitScreen,
                currentTab: activeTabId,
                currentTabLabel: activeTabLabel,
                lastSeenAt: nowIso,
                activeSessionId: sessionIdRef.current,
                activeSessions: {
                  ...(u.activeSessions || {}),
                  [sessionIdRef.current]: sessionObj,
                },
              }
            : u
        )
      );

      FirestoreService.updateUserPresence(userObj.id, {
        isOnline: summary.isOnline,
        isSplitScreen: summary.isSplitScreen,
        currentTab: activeTabId,
        currentTabLabel: activeTabLabel,
        lastSeenAt: nowIso,
        activeSessionId: sessionIdRef.current,
        activeSessions: {
          [sessionIdRef.current]: sessionObj,
        },
      }).catch(console.warn);

      if (!isActiveNow || useKeepalive) {
        FirestoreService.updateUserPresenceKeepalive(userObj.id, {
          isOnline: summary.isOnline,
          isSplitScreen: summary.isSplitScreen,
          currentTab: activeTabId,
          currentTabLabel: activeTabLabel,
          lastSeenAt: nowIso,
          activeSessionId: sessionIdRef.current,
          sessionId: sessionIdRef.current,
          sessionInfo: sessionObj,
        });
      }

      return splitCheck;
    };

    const initialVisible =
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    const initialSplit = detectSplitScreen();
    lastVisibilityActiveRef.current = initialVisible;
    lastSplitRef.current = initialVisible && initialSplit.isSplit;

    syncMySession(initialVisible, initialSplit.isSplit);
    if (initialVisible && initialSplit.isSplit && currentUserRef.current) {
      emitPresenceAlert(
        currentUserRef.current,
        'membagi_layar',
        `${currentUserRef.current.name} terdeteksi sedang membagi layar (split-screen) pada browser.`,
        { screenInfo: initialSplit.screenInfo }
      );
    }

    let lastActiveTickAt = Date.now();
    let lastHeartbeatSyncAt = Date.now();
    const docAny = document as Document & {
      webkitFullscreenElement?: Element | null;
    };
    const isDomFullscreenNow = () =>
      Boolean(document.fullscreenElement || docAny.webkitFullscreenElement);
    const isViewportFullscreenNow = () => {
      if (isDomFullscreenNow()) return true;
      try {
        if (window.matchMedia?.('(display-mode: fullscreen)')?.matches) return true;
      } catch {
        // Ignore matchMedia error
      }
      const sw = window.screen?.width || 0;
      const sh = window.screen?.height || 0;
      if (sw > 0 && sh > 0) {
        const isLandscape = window.innerWidth > window.innerHeight;
        const expW = isLandscape ? Math.max(sw, sh) : Math.min(sw, sh);
        const expH = isLandscape ? Math.min(sw, sh) : Math.max(sw, sh);
        return window.innerWidth >= expW - 24 && window.innerHeight >= expH - 24;
      }
      return false;
    };
    let wasDomFullscreen = isDomFullscreenNow();
    let wasBrowserFullscreen = isViewportFullscreenNow();

    const isNativeFormPickerFocused = (): boolean => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      if (el.tagName === 'SELECT') return true;
      if (el.tagName === 'INPUT') {
        const type = ((el as HTMLInputElement).type || '').toLowerCase();
        return ['date', 'time', 'month', 'week', 'datetime-local', 'file', 'color'].includes(type);
      }
      return false;
    };

    const markLeftBrowserOrTab = (
      alertType: AdminAlertType,
      reasonMessage: string,
      forceSend: boolean = false
    ) => {
      const userObj = currentUserRef.current;
      if (!userObj) return;
      if (lastVisibilityActiveRef.current || forceSend) {
        lastVisibilityActiveRef.current = false;
        syncMySession(false, false, true);
        emitPresenceAlert(userObj, alertType, reasonMessage, {
          force: forceSend,
          keepalive: true,
        });
      }
    };

    const checkSleepOrFreezeGap = () => {
      const now = Date.now();
      const gapMs = now - lastActiveTickAt;
      lastActiveTickAt = now;
      const userObj = currentUserRef.current;
      if (gapMs >= 18_000 && userObj && lastVisibilityActiveRef.current) {
        lastVisibilityActiveRef.current = false;
        const gapSecs = Math.max(1, Math.round(gapMs / 1000));
        emitPresenceAlert(
          userObj,
          'keluar_browser',
          `${userObj.name} terdeteksi meninggalkan aplikasi / layar HP-tablet terkunci selama ${gapSecs} detik.`,
          { keepalive: true }
        );
      }
    };

    const markReturnedToBrowser = () => {
      checkSleepOrFreezeGap();
      const userObj = currentUserRef.current;
      if (!userObj) return;
      if (document.visibilityState !== 'visible') return;
      const wasInactive = !lastVisibilityActiveRef.current;
      lastVisibilityActiveRef.current = true;
      lastActiveTickAt = Date.now();
      lastHeartbeatSyncAt = Date.now();
      const splitRes = detectSplitScreen();
      lastSplitRef.current = splitRes.isSplit;
      syncMySession(true, splitRes.isSplit);
      if (wasInactive) {
        emitPresenceAlert(
          userObj,
          'kembali_aktif',
          `${userObj.name} kembali aktif di halaman aplikasi.`,
          { screenInfo: splitRes.screenInfo }
        );
      }
      if (splitRes.isSplit) {
        emitPresenceAlert(
          userObj,
          'membagi_layar',
          `${userObj.name} kembali membuka aplikasi dalam mode membagi layar (split-screen).`,
          { screenInfo: splitRes.screenInfo }
        );
      }
    };

    const interval = setInterval(() => {
      const now = Date.now();
      const userObj = currentUserRef.current;
      if (!userObj) return;
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        checkSleepOrFreezeGap();
        if (now - lastHeartbeatSyncAt >= 90_000) {
          lastHeartbeatSyncAt = now;
          syncMySession(true);
        }
      } else if (lastVisibilityActiveRef.current) {
        markLeftBrowserOrTab(
          'keluar_browser',
          `${userObj.name} keluar dari fokus tampilan aplikasi di perangkat.`
        );
      }
    }, 4_000);

    const handleVisibility = () => {
      const userObj = currentUserRef.current;
      if (!userObj) return;
      if (document.visibilityState !== 'visible') {
        markLeftBrowserOrTab(
          'keluar_browser',
          `${userObj.name} keluar dari tampilan web aplikasi / berpindah tab browser.`
        );
      } else {
        markReturnedToBrowser();
      }
    };

    // Execute synchronously with zero setTimeout so mobile/tablet OS suspension cannot freeze or cancel detection
    const handleWindowBlur = () => {
      if (isPrintingRef.current || isNativeFormPickerFocused()) return;
      const userObj = currentUserRef.current;
      if (!userObj) return;
      markLeftBrowserOrTab(
        'keluar_browser',
        `${userObj.name} keluar dari fokus menu web aplikasi (berpindah tab / membuka aplikasi lain / tab overview).`
      );
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        markReturnedToBrowser();
      }
    };

    const handleTouchReturn = () => {
      if (document.visibilityState === 'visible' && !lastVisibilityActiveRef.current) {
        markReturnedToBrowser();
      }
    };

    const handleKeyDownProctor = (e: KeyboardEvent) => {
      const userObj = currentUserRef.current;
      if (!userObj) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 't' || key === 'n')) {
        markLeftBrowserOrTab(
          'buat_tab_baru',
          `${userObj.name} terdeteksi menekan pintasan membuat ${
            key === 't' ? 'tab baru' : 'jendela baru'
          } (${e.metaKey ? 'Cmd' : 'Ctrl'}+${key.toUpperCase()}).`,
          true
        );
      } else if ((e.ctrlKey || e.metaKey) && key === 'w') {
        markLeftBrowserOrTab(
          'keluar_aplikasi',
          `${userObj.name} menutup tab aplikasi (${e.metaKey ? 'Cmd' : 'Ctrl'}+W).`,
          true
        );
      } else if (e.altKey && key === 'tab') {
        markLeftBrowserOrTab(
          'keluar_browser',
          `${userObj.name} beralih keluar aplikasi menggunakan Alt+Tab.`,
          true
        );
      }
    };

    const handleFullscreenChange = () => {
      const isNowDomFs = isDomFullscreenNow();
      const userObj = currentUserRef.current;
      if (wasDomFullscreen && !isNowDomFs && userObj) {
        emitPresenceAlert(
          userObj,
          'keluar_aplikasi',
          `${userObj.name} keluar dari mode layar penuh (Fullscreen).`,
          { force: true, keepalive: true }
        );
      }
      wasDomFullscreen = isNowDomFs;
      wasBrowserFullscreen = isViewportFullscreenNow();
    };

    const handleBeforePrint = () => {
      isPrintingRef.current = true;
    };
    const handleAfterPrint = () => {
      isPrintingRef.current = false;
    };

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const userObj = currentUserRef.current;
        if (!userObj || document.visibilityState !== 'visible') return;
        const isNowBrowserFs = isViewportFullscreenNow();
        if (wasBrowserFullscreen && !isNowBrowserFs) {
          emitPresenceAlert(
            userObj,
            'keluar_aplikasi',
            `${userObj.name} keluar dari mode layar penuh (Fullscreen / F11).`,
            { force: true, keepalive: true }
          );
        }
        wasBrowserFullscreen = isNowBrowserFs;
        const splitRes = detectSplitScreen();
        if (splitRes.isSplit !== lastSplitRef.current) {
          lastSplitRef.current = splitRes.isSplit;
          syncMySession(true, splitRes.isSplit);
          if (splitRes.isSplit) {
            emitPresenceAlert(
              userObj,
              'membagi_layar',
              `${userObj.name} terdeteksi sedang membagi layar (${splitRes.screenInfo}).`,
              { screenInfo: splitRes.screenInfo }
            );
          }
        }
      }, 150);
    };

    const handleUnloadOrFreeze = () => {
      const userObj = currentUserRef.current;
      if (!userObj) return;
      markLeftBrowserOrTab(
        'keluar_aplikasi',
        `${userObj.name} menutup atau keluar dari web aplikasi.`,
        true
      );
    };

    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('webkitvisibilitychange', handleVisibility);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('freeze', handleUnloadOrFreeze);
    document.addEventListener('resume', handleWindowFocus);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pageshow', handleWindowFocus);
    window.addEventListener('touchstart', handleTouchReturn, { passive: true });
    window.addEventListener('keydown', handleKeyDownProctor, true);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    window.addEventListener('pagehide', handleUnloadOrFreeze);
    window.addEventListener('beforeunload', handleUnloadOrFreeze);

    return () => {
      clearInterval(interval);
      if (resizeTimer) clearTimeout(resizeTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('webkitvisibilitychange', handleVisibility);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('freeze', handleUnloadOrFreeze);
      document.removeEventListener('resume', handleWindowFocus);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pageshow', handleWindowFocus);
      window.removeEventListener('touchstart', handleTouchReturn);
      window.removeEventListener('keydown', handleKeyDownProctor, true);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.removeEventListener('pagehide', handleUnloadOrFreeze);
      window.removeEventListener('beforeunload', handleUnloadOrFreeze);
    };
  }, [currentUser?.id, emitPresenceAlert]);

  // Detect dual/multi-place login (2+ active sessions on the same admin account)
  useEffect(() => {
    if (!currentUser?.id || currentUser.role === 'siswa' || currentUser.teacherId) return;
    const me = users.find((u) => u.id === currentUser.id) || currentUser;
    const summary = getUserPresenceSummary(me, currentUser.id);
    if (summary.isMultiLogin && !lastMultiLoginRef.current) {
      lastMultiLoginRef.current = true;
      const devicesText = summary.activeSessions
        .map((s) => s.deviceLabel)
        .filter(Boolean)
        .join(' & ');
      emitPresenceAlert(
        me,
        'login_ganda',
        `${me.name} terdeteksi login aktif di ${summary.activeSessionCount} tempat sekaligus${
          devicesText ? ` (${devicesText})` : ''
        }.`,
        { activeSessionCount: summary.activeSessionCount }
      );
    } else if (!summary.isMultiLogin) {
      lastMultiLoginRef.current = false;
    }
  }, [currentUser, users, emitPresenceAlert]);

  // Attempt fullscreen on opening and upon first click/tap after login
  useEffect(() => {
    const requestFs = () => {
      try {
        const docEl = document.documentElement as HTMLElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        };
        const docAny = document as Document & {
          webkitFullscreenElement?: Element | null;
        };
        if (document.fullscreenElement || docAny.webkitFullscreenElement) return;
        if (docEl.requestFullscreen) {
          docEl.requestFullscreen().catch(() => {});
        } else if (docEl.webkitRequestFullscreen) {
          Promise.resolve(docEl.webkitRequestFullscreen()).catch(() => {});
        }
      } catch {
        // Ignore browser/iframe fullscreen restrictions
      }
    };
    requestFs();
    window.addEventListener('click', requestFs, { once: true });
    window.addEventListener('touchend', requestFs, { once: true });
    return () => {
      window.removeEventListener('click', requestFs);
      window.removeEventListener('touchend', requestFs);
    };
  }, [currentUser?.id]);

  const applyPermanentCollections = useCallback(
    (fetched: Awaited<ReturnType<typeof FirestoreService.fetchPermanentCollections>>) => {
      if (fetched.students.length > 0) {
        setStudents(fetched.students);
        setCurrentUser((prev) => {
          if (!prev || prev.role !== 'siswa' || !prev.studentId) return prev;
          const matched = fetched.students.find((s) => s.id === prev.studentId);
          if (!matched || matched.status !== 'aktif') return null;
          if (
            matched.name !== prev.name ||
            matched.classId !== prev.assignedClassId ||
            matched.nis !== prev.username
          ) {
            return {
              ...prev,
              name: matched.name,
              username: matched.nis,
              assignedClassId: matched.classId,
            };
          }
          return prev;
        });
      }

      if (fetched.categories.length > 0) {
        setCategories(fetched.categories);
      }

      if (fetched.attendance.length > 0 || todayAttendanceLoadedRef.current) {
        const activeToday = todayStrRef.current;
        const historical = fetched.attendance.filter((r) => r.date !== activeToday);
        const todayPart = todayAttendanceLoadedRef.current
          ? latestTodayRecordsRef.current
          : fetched.attendance.filter((r) => r.date === activeToday);
        const merged = [...todayPart, ...historical];
        merged.sort((a, b) => {
          const dtA = `${a.date} ${a.time}`;
          const dtB = `${b.date} ${b.time}`;
          return dtB < dtA ? -1 : dtB > dtA ? 1 : 0;
        });
        setAttendanceRecords(merged);
      }

      if (fetched.users.length > 0) {
        setUsers((prev) => (prev.length > 0 ? prev : fetched.users));
      }
      setUploads(fetched.uploads);
      if (fetched.organizations.length > 0) {
        setOrganizations(fetched.organizations);
      }
      setAnnouncements(fetched.announcements);
      if (fetched.letterhead && fetched.letterhead.schoolName) {
        setLetterhead(fetched.letterhead);
      }
      setStudentPersonalAnnouncements(fetched.studentPersonalAnnouncements);
      setSchoolClasses(fetched.schoolClasses);
      setExamSubjects(fetched.examSubjects);
      setExamQuestions(fetched.examQuestions);
      setSemesterRanks(fetched.semesterRanks);
      setRemedialRecords(fetched.remedialRecords);
      setTeachers(fetched.teachers);
      setCurrentUser((prev) => {
        if (!prev || !prev.teacherId) return prev;
        const matched = fetched.teachers.find((t) => t.id === prev.teacherId);
        if (!matched || matched.status !== 'aktif') return null;
        const isApprovedAdmin =
          matched.isAdmin === true &&
          matched.adminApprovalStatus !== 'pending' &&
          matched.adminApprovalStatus !== 'rejected';
        const nextApproval: User['approvalStatus'] =
          matched.adminApprovalStatus && matched.adminApprovalStatus !== 'none'
            ? matched.adminApprovalStatus
            : isApprovedAdmin
            ? 'approved'
            : undefined;
        const nextRole = matched.assignedClassId ? 'walas' : 'guru';
        if (
          matched.name !== prev.name ||
          matched.badgeNumber !== prev.username ||
          matched.assignedClassId !== prev.assignedClassId ||
          matched.email !== prev.email ||
          isApprovedAdmin !== Boolean(prev.isAdmin) ||
          nextApproval !== prev.approvalStatus ||
          nextRole !== prev.role
        ) {
          return {
            ...prev,
            name: matched.name,
            username: matched.badgeNumber,
            email: matched.email,
            role: nextRole,
            assignedClassId: matched.assignedClassId,
            isAdmin: isApprovedAdmin,
            approvalStatus: nextApproval,
          };
        }
        return prev;
      });
    },
    []
  );

  // Firestore sync: permanent/large datasets loaded once + targeted real-time listeners for live monitoring only
  useEffect(() => {
    let active = true;
    const unsubQuota = subscribeFirestoreQuotaExceeded((info) => {
      if (active) {
        setQuotaExceededInfo(info);
      }
    });
    testFirestoreConnection().catch(console.warn);

    FirestoreService.initializeDatabaseIfEmpty()
      .then(() => FirestoreService.fetchPermanentCollections())
      .then((fetched) => {
        if (active) {
          applyPermanentCollections(fetched);
        }
      })
      .catch(console.warn)
      .finally(() => {
        if (active) setIsDbSyncing(false);
      });

    const unsubUsers = FirestoreService.subscribeUsers((remoteUsers) => {
      if (remoteUsers && remoteUsers.length > 0) {
        setUsers(remoteUsers);
        // Keep currentUser metadata in sync if updated by another admin
        setCurrentUser((prev) => {
          if (!prev) return null;
          if (prev.role === 'siswa' || prev.teacherId) return prev;
          const updated = remoteUsers.find((u) => u.id === prev.id);
          if (!updated) return null;
          if (
            updated.role !== 'super_admin' &&
            (updated.isAdmin !== true ||
              updated.approvalStatus === 'pending' ||
              updated.approvalStatus === 'rejected')
          ) {
            return null;
          }
          return updated;
        });
      }
    });

    // Live monitoring listener ONLY for today's attendance (saves read/realtime quota on history)
    const unsubTodayAttendance = FirestoreService.subscribeTodayAttendance(
      todayStrRef.current,
      (todayRecords) => {
        todayAttendanceLoadedRef.current = true;
        latestTodayRecordsRef.current = todayRecords;
        const activeToday = todayStrRef.current;
        setAttendanceRecords((prev) => {
          const historical = prev.filter((r) => r.date !== activeToday);
          const merged = [...todayRecords, ...historical];
          merged.sort((a, b) => {
            const dtA = `${a.date} ${a.time}`;
            const dtB = `${b.date} ${b.time}`;
            return dtB < dtA ? -1 : dtB > dtA ? 1 : 0;
          });
          return merged;
        });
      }
    );

    const unsubPresenceAlerts = FirestoreService.subscribePresenceAlerts((remoteAlerts) => {
      setPresenceAlerts(remoteAlerts);
    });

    const unsubStudentAccounts = FirestoreService.subscribeStudentAccounts((remoteAccs) => {
      setStudentAccounts(remoteAccs);
    });

    const unsubStudentPortalConfig = FirestoreService.subscribeStudentPortalConfig((remoteCfg) => {
      setStudentPortalConfig(remoteCfg);
    });

    const unsubExams = FirestoreService.subscribeExams((remoteExams) => {
      setExams(remoteExams);
    });

    const unsubExamAttempts = FirestoreService.subscribeExamAttempts((remoteAttempts) => {
      setExamAttempts(remoteAttempts);
    });

    const unsubTeacherAccounts = FirestoreService.subscribeTeacherAccounts((remoteAccs) => {
      setTeacherAccounts(remoteAccs);
    });

    const unsubTeacherPortalConfig = FirestoreService.subscribeTeacherPortalConfig((remoteCfg) => {
      setTeacherPortalConfig(remoteCfg);
    });

    const unsubMenuOrderConfig = FirestoreService.subscribeMenuOrderConfig((remoteOrder) => {
      const nextList =
        Array.isArray(remoteOrder.menuOrder) && remoteOrder.menuOrder.length > 0
          ? mergeWithDefaultMenuOrder(remoteOrder.menuOrder)
          : DEFAULT_SIDEBAR_MENU_ORDER;
      setMenuOrderConfig({
        ...remoteOrder,
        menuOrder: nextList,
      });
      try {
        window.localStorage?.setItem(
          'alittihad_menu_order_v1',
          JSON.stringify({ menuOrder: nextList })
        );
      } catch {
        // ignore storage error
      }
    });

    const unsubRemedialConfig = FirestoreService.subscribeRemedialConfig((remoteCfg) => {
      setRemedialConfig(remoteCfg);
    });

    const unsubGsheetsConfig = FirestoreService.subscribeGsheetsConfig((remoteGsheetsCfg) => {
      setGsheetsConfig(remoteGsheetsCfg);
      saveGoogleSheetsConfig(remoteGsheetsCfg);
    });

    return () => {
      active = false;
      unsubUsers();
      unsubTodayAttendance();
      unsubPresenceAlerts();
      unsubStudentAccounts();
      unsubStudentPortalConfig();
      unsubExams();
      unsubExamAttempts();
      unsubTeacherAccounts();
      unsubTeacherPortalConfig();
      unsubMenuOrderConfig();
      unsubRemedialConfig();
      unsubGsheetsConfig();
      unsubQuota();
    };
  }, [applyPermanentCollections]);

  // Save offline mirrors to localStorage
  useEffect(() => {
    StorageService.saveUsers(users);
  }, [users]);

  useEffect(() => {
    StorageService.saveStudents(students);
  }, [students]);

  useEffect(() => {
    StorageService.saveTeachers(teachers);
  }, [teachers]);

  useEffect(() => {
    StorageService.saveCategories(categories);
  }, [categories]);

  useEffect(() => {
    const timer = setTimeout(() => {
      StorageService.saveAttendance(attendanceRecords);
    }, 600);
    return () => clearTimeout(timer);
  }, [attendanceRecords]);

  useEffect(() => {
    StorageService.saveApiConfig(apiConfig);
  }, [apiConfig]);

  useEffect(() => {
    StorageService.saveSyncLogs(syncLogs);
  }, [syncLogs]);

  useEffect(() => {
    StorageService.saveNotifications(notifications);
  }, [notifications]);

  useEffect(() => {
    StorageService.saveLetterhead(letterhead);
  }, [letterhead]);

  // Periodic Auto-Sync simulation if enabled (Super Admin only)
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'super_admin' || !apiConfig.autoSyncEnabled) return;

    const intervalMinutes = apiConfig.syncIntervalMinutes || 30;
    const intervalMs = intervalMinutes * 60 * 1000;

    const timer = setInterval(async () => {
      try {
        const result = await ApiSyncService.performSync(apiConfig, students, attendanceRecords);
        setApiConfig(result.updatedConfig);
        setSyncLogs(StorageService.getSyncLogs());
      } catch (err) {
        console.warn('Auto sync failed:', err);
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [currentUser, apiConfig, students, attendanceRecords]);

  // Periodic Auto-Backup & Auto-Sync to Google Sheets (Super Admin only, when Google Sheets session is connected)
  const backupDataBundle = useMemo<DatabaseBackupPayload['data']>(
    () => ({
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
    }),
    [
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
    ]
  );
  const backupDataRef = useRef(backupDataBundle);
  backupDataRef.current = backupDataBundle;

  useEffect(() => {
    if (
      !currentUser ||
      currentUser.role !== 'super_admin' ||
      (!gsheetsConfig.autoBackupEnabled && !gsheetsConfig.autoSheetsDbSyncEnabled) ||
      !gsheetsConfig.spreadsheetId
    ) {
      return;
    }

    const checkAndSync = async () => {
      const token = getWorkspaceAccessToken();
      if (!token) return;
      let latestCfg = gsheetsConfig;

      if (gsheetsConfig.autoBackupEnabled) {
        const backupIntervalMs =
          Math.max(15, gsheetsConfig.autoBackupIntervalMinutes || 60) * 60 * 1000;
        const lastBackupMs = gsheetsConfig.lastBackupAt
          ? new Date(gsheetsConfig.lastBackupAt).getTime()
          : 0;
        if (Date.now() - lastBackupMs >= backupIntervalMs) {
          try {
            const snapshot = backupDataRef.current;
            const payload = buildBackupPayload(snapshot, {
              exportedBy: `${currentUser.name} (Auto)`,
              schoolName: letterhead.schoolName || 'SMA IT AL ITTIHAD',
              compactNoImages: gsheetsConfig.excludeHeavyImagesInBackup,
            });
            const res = await appendBackupToGoogleSheet(
              token,
              gsheetsConfig.spreadsheetId,
              payload
            );
            latestCfg = {
              ...latestCfg,
              lastBackupAt: new Date().toISOString(),
              lastBackupSummary: `${res.sizeKb} KB (${res.chunksCount} bagian) • Auto`,
            };
            saveGoogleSheetsConfig(latestCfg);
            setGsheetsConfig(latestCfg);
            FirestoreService.saveGsheetsConfig(latestCfg).catch(console.warn);
          } catch (err) {
            console.warn('Auto backup to Google Sheets skipped:', err);
          }
        }
      }

      if (latestCfg.autoSheetsDbSyncEnabled) {
        const dbIntervalMs =
          Math.max(15, latestCfg.autoSheetsDbSyncIntervalMinutes || 30) * 60 * 1000;
        const lastPushMs = latestCfg.lastSheetsDbPushAt
          ? new Date(latestCfg.lastSheetsDbPushAt).getTime()
          : 0;
        if (Date.now() - lastPushMs >= dbIntervalMs) {
          try {
            const snapshot = backupDataRef.current;
            const res = await pushAllTextTablesToGoogleSheets(
              token,
              latestCfg.spreadsheetId,
              snapshot,
              {
                schoolName: letterhead.schoolName || 'SMA IT AL ITTIHAD',
                syncedBy: `${currentUser.name} (Auto)`,
              }
            );
            latestCfg = {
              ...latestCfg,
              lastSheetsDbPushAt: res.syncedAt,
              lastSheetsDbPushSummary: `${res.totalRows.toLocaleString('id-ID')} baris teks di ${res.syncedTabs} tab • Auto`,
            };
            saveGoogleSheetsConfig(latestCfg);
            setGsheetsConfig(latestCfg);
            FirestoreService.saveGsheetsConfig(latestCfg).catch(console.warn);
          } catch (err) {
            console.warn('Auto sync Google Sheets DB tables skipped:', err);
          }
        }
      }
    };

    const timer = setInterval(checkAndSync, 60_000);
    return () => clearInterval(timer);
  }, [currentUser, gsheetsConfig, letterhead.schoolName]);

  // Keep organization/OSIS & subject attendance strictly isolated from daily school attendance
  const academicRecords = useMemo(
    () =>
      attendanceRecords.filter(
        (r) => !r.categoryId.startsWith('org-') && !isSubjectAttendanceCategoryId(r.categoryId)
      ),
    [attendanceRecords]
  );

  const subjectAttendanceRecords = useMemo(
    () => attendanceRecords.filter((r) => isSubjectAttendanceCategoryId(r.categoryId)),
    [attendanceRecords]
  );

  const totalAlpaToday = academicRecords.filter(
    (r) => r.date === todayStr && r.status === 'alpa' && !r.notifiedParent
  ).length;

  // Attendance Handlers (deterministic 1 record per student + category/meeting + date)
  const handleAddAttendance = useCallback((recordData: Omit<AttendanceRecord, 'id'>) => {
    const scopeKey = recordData.meetingId
      ? `${recordData.categoryId}_${recordData.meetingId}`
      : recordData.categoryId;
    const deterministicId = sanitizeDocId(
      `${recordData.studentId}_${scopeKey}_${recordData.date}`,
      'att'
    );
    const newRecord: AttendanceRecord = {
      ...recordData,
      id: deterministicId,
    };
    setAttendanceRecords((prev) => {
      const filtered = prev.filter(
        (r) =>
          r.id !== deterministicId &&
          !(
            r.studentId === newRecord.studentId &&
            r.categoryId === newRecord.categoryId &&
            (r.meetingId || '') === (newRecord.meetingId || '') &&
            r.date === newRecord.date
          )
      );
      return [newRecord, ...filtered];
    });
    FirestoreService.saveAttendanceRecord(newRecord).catch(console.warn);
  }, []);

  const handleBatchAddAttendance = useCallback(async (recordsData: Omit<AttendanceRecord, 'id'>[]) => {
    if (recordsData.length === 0) return;
    const newRecords: AttendanceRecord[] = recordsData.map((rec) => {
      const scopeKey = rec.meetingId ? `${rec.categoryId}_${rec.meetingId}` : rec.categoryId;
      return {
        ...rec,
        id: sanitizeDocId(`${rec.studentId}_${scopeKey}_${rec.date}`, 'att'),
      };
    });
    const newIdSet = new Set(newRecords.map((r) => r.id));
    setAttendanceRecords((prev) => {
      const remaining = prev.filter((r) => !newIdSet.has(r.id));
      return [...newRecords, ...remaining];
    });
    await FirestoreService.batchSaveAttendanceRecords(newRecords).catch(console.warn);
  }, []);

  const handleQuickMarkAbsent = useCallback(
    (student: Student, status: 'izin' | 'sakit' | 'alpa', categoryId?: string) => {
      const cat =
        categories.find((c) => c.id === categoryId) ||
        categories.find((c) => c.code === 'PAGI') ||
        categories[0];
      if (!cat) return;
      const now = new Date();
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      handleAddAttendance({
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        categoryId: cat.id,
        categoryName: cat.name,
        date: getLocalDateStr(now),
        time: timeStr,
        status,
        notes:
          status === 'sakit'
            ? 'Sakit (dicatat dari monitoring)'
            : status === 'izin'
            ? 'Izin (dicatat dari monitoring)'
            : 'Alpa (dicatat dari monitoring)',
        method: 'manual',
        verifiedBy: currentUser?.name || 'Admin',
        notifiedParent: false,
      });
    },
    [categories, currentUser?.name, handleAddAttendance]
  );

  const handleBulkImportAttendance = useCallback(
    async (imported: Omit<AttendanceRecord, 'id'>[], fileName = 'upload_presensi.xlsx') => {
      if (!currentUser || imported.length === 0) return;
      const batchId = sanitizeDocId(`${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'upl-att');
      const newRecords: AttendanceRecord[] = imported.map((rec, idx) => ({
        ...rec,
        id: sanitizeDocId(`${rec.studentNis}-${rec.date}-${idx}-${Date.now()}`, 'att'),
        uploadBatchId: batchId,
      }));

      setAttendanceRecords((prev) => [...newRecords, ...prev]);
      await FirestoreService.batchSaveAttendanceRecords(newRecords).catch(console.warn);

      const batchLog: SharedUploadBatch = {
        id: batchId,
        title: `Upload Presensi Excel (${newRecords.length} data)`,
        fileName,
        dataType: 'attendance',
        recordCount: newRecords.length,
        targetIds: newRecords.map((r) => r.id).slice(0, 950),
        uploadedBy: currentUser.username,
        uploadedByName: currentUser.name,
        uploadedAt: new Date().toISOString(),
        notes: `Import massal ${newRecords.length} catatan kehadiran ke database bersama.`,
      };
      setUploads((prev) => [batchLog, ...prev]);
      await FirestoreService.saveUploadBatch(batchLog).catch(console.warn);
    },
    [currentUser]
  );

  const handleUpdateStatus = useCallback((recordId: string, newStatus: AttendanceStatus, notes?: string) => {
    setAttendanceRecords((prev) =>
      prev.map((r) => {
        if (r.id === recordId) {
          const updated: AttendanceRecord = {
            ...r,
            status: newStatus,
            notes: notes !== undefined ? notes : r.notes,
            notifiedParent: newStatus !== 'hadir' ? r.notifiedParent : false,
          };
          FirestoreService.saveAttendanceRecord(updated).catch(console.warn);
          return updated;
        }
        return r;
      })
    );
  }, []);

  const handleDeleteRecord = useCallback((recordId: string) => {
    setAttendanceRecords((prev) => prev.filter((r) => r.id !== recordId));
    FirestoreService.deleteAttendanceRecord(recordId).catch(console.warn);
  }, []);

  const handleDeleteRecordsBulk = useCallback(async (recordIds: string[]) => {
    const idSet = new Set(recordIds);
    setAttendanceRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    await FirestoreService.deleteAttendanceByIds(recordIds).catch(console.warn);
  }, []);

  const handleClearAllAttendance = useCallback(async () => {
    setAttendanceRecords([]);
    StorageService.saveAttendance([]);
    await FirestoreService.clearAttendanceData().catch(console.warn);
  }, []);

  // Student Handlers
  const handleAddStudent = useCallback((data: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>) => {
    const cleanNis = data.nis.trim();
    const newStudent: Student = {
      ...data,
      nis: cleanNis,
      id: sanitizeDocId(`${cleanNis}-${Date.now()}`, 'std'),
      qrCodeData: cleanNis,
      createdDate: new Date().toISOString().split('T')[0],
    };

    setStudents((prev) => [newStudent, ...prev]);
    FirestoreService.saveStudent(newStudent).catch(console.warn);
  }, []);

  const handleUpdateStudent = useCallback((id: string, data: Partial<Student>) => {
    const existing = studentsRef.current.find((s) => s.id === id);
    if (existing) {
      const updated: Student = { ...existing, ...data };
      if (data.nis !== undefined || data.nisn !== undefined) {
        updated.qrCodeData = updated.nis.trim();
      }
      setStudents((prev) => prev.map((s) => (s.id === id ? updated : s)));
      FirestoreService.saveStudent(updated).catch(console.warn);
      return;
    }
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const updated: Student = { ...s, ...data };
          if (data.nis !== undefined || data.nisn !== undefined) {
            updated.qrCodeData = updated.nis.trim();
          }
          FirestoreService.saveStudent(updated).catch(console.warn);
          return updated;
        }
        return s;
      })
    );
  }, []);

  const handleBulkUpdateStudents = useCallback(
    async (ids: string[], updates: Partial<Student>) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const updatedList: Student[] = [];
      setStudents((prev) =>
        prev.map((s) => {
          if (!idSet.has(s.id)) return s;
          const updated: Student = {
            ...s,
            ...updates,
            ...(updates.nis !== undefined ? { qrCodeData: updates.nis.trim() } : {}),
          };
          updatedList.push(updated);
          return updated;
        })
      );
      if (updatedList.length > 0) {
        await FirestoreService.batchSaveStudents(updatedList).catch(console.warn);
      }
    },
    []
  );

  const handleDeleteStudent = useCallback((id: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== id));
    setAttendanceRecords((prev) => prev.filter((r) => r.studentId !== id));
    FirestoreService.deleteStudent(id).catch(console.warn);
  }, []);

  const handleDeleteStudentsBulk = useCallback(async (ids: string[]) => {
    const idSet = new Set(ids);
    setStudents((prev) => prev.filter((s) => !idSet.has(s.id)));
    setAttendanceRecords((prev) => prev.filter((r) => !idSet.has(r.studentId)));
    await FirestoreService.deleteStudentsByIds(ids).catch(console.warn);
  }, []);

  const handleDeleteStudentsByClass = useCallback(
    async (classId: string) => {
      const targetIds = students.filter((s) => s.classId === classId).map((s) => s.id);
      if (targetIds.length === 0) return;
      await handleDeleteStudentsBulk(targetIds);
    },
    [students, handleDeleteStudentsBulk]
  );

  const handleClearAllStudents = useCallback(async () => {
    setStudents([]);
    setAttendanceRecords([]);
    await FirestoreService.clearStudentsData().catch(console.warn);
  }, []);

  const handleBulkImportStudents = useCallback(
    async (
      imported: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[],
      fileName = 'upload_siswa.xlsx'
    ) => {
      if (!currentUser || imported.length === 0) return;
      const today = new Date().toISOString().split('T')[0];
      const batchId = sanitizeDocId(`${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'upl-std');

      // Upsert by matching existing NIS if present, otherwise deterministic sanitized ID
      const existingByNis = new Map(students.map((s) => [s.nis.trim(), s]));
      const upserted: Student[] = imported.map((data) => {
        const cleanNis = data.nis.trim();
        const existing = existingByNis.get(cleanNis);
        const id = existing ? existing.id : sanitizeDocId(cleanNis, 'std');
        return {
          ...data,
          nis: cleanNis,
          id,
          qrCodeData: cleanNis,
          createdDate: existing?.createdDate || today,
          uploadBatchId: batchId,
        };
      });

      const upsertMap = new Map(upserted.map((s) => [s.id, s]));
      setStudents((prev) => {
        const remaining = prev.filter((s) => !upsertMap.has(s.id));
        return [...upserted, ...remaining];
      });

      await FirestoreService.batchSaveStudents(upserted).catch(console.warn);

      const batchLog: SharedUploadBatch = {
        id: batchId,
        title: `Upload Master Siswa (${upserted.length} santri)`,
        fileName,
        dataType: 'students',
        recordCount: upserted.length,
        targetIds: upserted.map((s) => s.id).slice(0, 950),
        uploadedBy: currentUser.username,
        uploadedByName: currentUser.name,
        uploadedAt: new Date().toISOString(),
        notes: `Sinkronisasi massal ${upserted.length} data siswa ke database bersama.`,
      };
      setUploads((prev) => [batchLog, ...prev]);
      await FirestoreService.saveUploadBatch(batchLog).catch(console.warn);
    },
    [currentUser, students]
  );

  // Shared Note / Upload Log Handlers
  const handleCreateSharedNote = useCallback(
    async (title: string, notes: string) => {
      if (!currentUser) return;
      const noteBatch: SharedUploadBatch = {
        id: sanitizeDocId(`${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'upl-doc'),
        title,
        fileName: 'catatan-admin-bersama',
        dataType: 'document',
        recordCount: 1,
        targetIds: [],
        uploadedBy: currentUser.username,
        uploadedByName: currentUser.name,
        uploadedAt: new Date().toISOString(),
        notes,
      };
      setUploads((prev) => [noteBatch, ...prev]);
      await FirestoreService.saveUploadBatch(noteBatch).catch(console.warn);
    },
    [currentUser]
  );

  const handleDeleteUploadBatch = useCallback(
    async (batch: SharedUploadBatch, removeLinkedRecords: boolean) => {
      setUploads((prev) => prev.filter((u) => u.id !== batch.id));
      if (removeLinkedRecords && batch.targetIds && batch.targetIds.length > 0) {
        const targetSet = new Set(batch.targetIds);
        if (batch.dataType === 'students') {
          setStudents((prev) => prev.filter((s) => !targetSet.has(s.id)));
          setAttendanceRecords((prev) => prev.filter((r) => !targetSet.has(r.studentId)));
        } else if (batch.dataType === 'attendance') {
          setAttendanceRecords((prev) => prev.filter((r) => !targetSet.has(r.id)));
        }
      }
      await FirestoreService.deleteUploadBatch(batch, removeLinkedRecords).catch(console.warn);
    },
    []
  );

  // Student Organization Handlers (OSIS, etc.)
  const handleSaveOrganization = useCallback(async (org: StudentOrganization) => {
    setOrganizations((prev) => {
      const exists = prev.some((o) => o.id === org.id);
      if (exists) {
        return prev.map((o) => (o.id === org.id ? org : o));
      }
      return [...prev, org];
    });
    await FirestoreService.saveOrganization(org).catch(console.warn);
  }, []);

  const handleDeleteOrganization = useCallback(async (orgId: string) => {
    setOrganizations((prev) => prev.filter((o) => o.id !== orgId));
    await FirestoreService.deleteOrganization(orgId).catch(console.warn);
  }, []);

  // Shared Announcement / Note Handlers
  const handleSaveAnnouncement = useCallback(async (item: SharedAnnouncement) => {
    setAnnouncements((prev) => {
      const exists = prev.some((a) => a.id === item.id);
      const next = exists ? prev.map((a) => (a.id === item.id ? item : a)) : [item, ...prev];
      return [...next].sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    });
    await FirestoreService.saveAnnouncement(item).catch(console.warn);
  }, []);

  const handleDeleteAnnouncement = useCallback(async (annId: string) => {
    setAnnouncements((prev) => prev.filter((a) => a.id !== annId));
    await FirestoreService.deleteAnnouncement(annId).catch(console.warn);
  }, []);

  // Student Portal & Accounts Handlers
  const handleSaveStudentAccount = useCallback(async (account: StudentAccountRecord) => {
    let safeAccount = account;
    if (
      currentUserRef.current?.role !== 'super_admin' &&
      Array.isArray(account.allowedMenus)
    ) {
      const prevAllowed = studentAccountsRef.current[account.studentId]?.allowedMenus;
      const hadMapel = Array.isArray(prevAllowed)
        ? prevAllowed.includes('rekap_mapel')
        : (studentPortalConfigRef.current.allowedStudentMenus || []).includes('rekap_mapel');
      const filteredMenus = account.allowedMenus.filter((m) => m !== 'rekap_mapel');
      if (hadMapel) filteredMenus.push('rekap_mapel');
      safeAccount = { ...account, allowedMenus: filteredMenus };
    }
    setStudentAccounts((prev) => ({
      ...prev,
      [safeAccount.studentId]: safeAccount,
    }));
    await FirestoreService.saveStudentAccount(safeAccount).catch(console.warn);
  }, []);

  const handleSaveStudentPortalConfig = useCallback(async (config: StudentPortalConfig) => {
    let safeConfig = config;
    if (
      currentUserRef.current?.role !== 'super_admin' &&
      Array.isArray(config.allowedStudentMenus)
    ) {
      const hadMapel = (studentPortalConfigRef.current.allowedStudentMenus || []).includes(
        'rekap_mapel'
      );
      const filteredMenus = config.allowedStudentMenus.filter((m) => m !== 'rekap_mapel');
      if (hadMapel) filteredMenus.push('rekap_mapel');
      safeConfig = { ...config, allowedStudentMenus: filteredMenus };
    }
    setStudentPortalConfig(safeConfig);
    await FirestoreService.saveStudentPortalConfig(safeConfig).catch(console.warn);
  }, []);

  const handleSavePersonalAnnouncement = useCallback(
    async (item: StudentPersonalAnnouncement) => {
      setStudentPersonalAnnouncements((prev) => ({
        ...prev,
        [item.studentId]: item,
      }));
      await FirestoreService.saveStudentPersonalAnnouncement(item).catch(console.warn);
    },
    []
  );

  const handleBatchSavePersonalAnnouncements = useCallback(
    async (items: StudentPersonalAnnouncement[]) => {
      if (items.length === 0) return;
      setStudentPersonalAnnouncements((prev) => {
        const next = { ...prev };
        items.forEach((it) => {
          next[it.studentId] = it;
        });
        return next;
      });
      await FirestoreService.batchSaveStudentPersonalAnnouncements(items).catch(console.warn);
    },
    []
  );

  const handleDeletePersonalAnnouncement = useCallback(async (studentId: string) => {
    setStudentPersonalAnnouncements((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
    await FirestoreService.deleteStudentPersonalAnnouncement(studentId).catch(console.warn);
  }, []);

  const syncWalasForClass = useCallback(
    async (className: string, walasUserId?: string, previousClassName?: string) => {
      const updatedUsers: User[] = [];
      const nextUsersList = usersRef.current.map((u) => {
        const wasThisClass =
          u.assignedClassId === className ||
          (previousClassName ? u.assignedClassId === previousClassName : false);

        if (walasUserId && u.id === walasUserId) {
          const existingMenus = Array.isArray(u.allowedMenus)
            ? u.allowedMenus
            : DEFAULT_WALAS_MENUS;
          const nextMenus =
            u.role === 'super_admin'
              ? u.allowedMenus
              : existingMenus.includes('walas')
              ? existingMenus
              : ['walas', ...existingMenus];
          const updated: User = {
            ...u,
            role: u.role === 'super_admin' ? 'super_admin' : 'walas',
            assignedClassId: className,
            allowedMenus: nextMenus,
          };
          updatedUsers.push(updated);
          return updated;
        }

        if (wasThisClass) {
          const updated: User = {
            ...u,
            assignedClassId: undefined,
          };
          updatedUsers.push(updated);
          return updated;
        }

        return u;
      });

      if (updatedUsers.length > 0) {
        setUsers(nextUsersList);
        await FirestoreService.batchSaveUsers(updatedUsers).catch(console.warn);
      }
    },
    []
  );

  const handleSaveSchoolClass = useCallback(
    async (cls: SchoolClass, previousName?: string) => {
      setSchoolClasses((prev) => {
        const exists = prev.some((c) => c.id === cls.id);
        const next = exists ? prev.map((c) => (c.id === cls.id ? cls : c)) : [...prev, cls];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      await FirestoreService.saveSchoolClass(cls).catch(console.warn);

      if (previousName && previousName !== cls.name) {
        const affectedStudents = students
          .filter((s) => s.classId === previousName)
          .map((s) => ({ ...s, classId: cls.name }));
        if (affectedStudents.length > 0) {
          const idSet = new Set(affectedStudents.map((s) => s.id));
          setStudents((prev) =>
            prev.map((s) => (idSet.has(s.id) ? { ...s, classId: cls.name } : s))
          );
          await FirestoreService.batchSaveStudents(affectedStudents).catch(console.warn);
        }

        const affectedRecords = attendanceRecords
          .filter((r) => r.classId === previousName)
          .map((r) => ({ ...r, classId: cls.name }));
        if (affectedRecords.length > 0) {
          const recIdSet = new Set(affectedRecords.map((r) => r.id));
          setAttendanceRecords((prev) =>
            prev.map((r) => (recIdSet.has(r.id) ? { ...r, classId: cls.name } : r))
          );
          await FirestoreService.batchSaveAttendanceRecords(affectedRecords).catch(console.warn);
        }
      }

      await syncWalasForClass(cls.name, cls.walasUserId, previousName);
    },
    [students, attendanceRecords, syncWalasForClass]
  );

  const handleDeleteSchoolClass = useCallback(async (cls: SchoolClass) => {
    setSchoolClasses((prev) => prev.filter((c) => c.id !== cls.id));
    await FirestoreService.deleteSchoolClass(cls.id).catch(console.warn);
  }, []);

  const handleChangeClassWalas = useCallback(
    async (className: string, walasUserId: string, customWalasName?: string) => {
      const existing = schoolClasses.find((c) => c.name === className);
      const selectedStaff = walasUserId
        ? usersRef.current.find((u) => u.id === walasUserId)
        : undefined;
      const nowIso = new Date().toISOString();
      const clsDoc: SchoolClass = {
        id:
          existing?.id ||
          sanitizeDocId(className.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'cls'),
        name: className,
        level: existing?.level,
        academicYear: existing?.academicYear || '2025/2026',
        walasUserId: selectedStaff ? selectedStaff.id : undefined,
        walasName: selectedStaff ? selectedStaff.name : customWalasName?.trim() || undefined,
        notes: existing?.notes,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      setSchoolClasses((prev) => {
        const exists = prev.some((c) => c.id === clsDoc.id);
        const next = exists ? prev.map((c) => (c.id === clsDoc.id ? clsDoc : c)) : [...prev, clsDoc];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      await FirestoreService.saveSchoolClass(clsDoc).catch(console.warn);
      await syncWalasForClass(className, selectedStaff?.id);
    },
    [schoolClasses, syncWalasForClass]
  );

  const handleGraduateStudents = useCallback(
    async (studentIds: string[], graduationYear: string, graduationNote: string) => {
      if (studentIds.length === 0) return;
      const idSet = new Set(studentIds);
      const updatedList: Student[] = [];
      setStudents((prev) =>
        prev.map((s) => {
          if (!idSet.has(s.id)) return s;
          const updated: Student = {
            ...s,
            status: 'lulus',
            graduationYear,
            graduationNote,
          };
          updatedList.push(updated);
          return updated;
        })
      );
      if (updatedList.length > 0) {
        await FirestoreService.batchSaveStudents(updatedList).catch(console.warn);
      }
    },
    []
  );

  const handlePromoteStudentsToClass = useCallback(
    async (payload: {
      studentIds: string[];
      sourceClassName: string;
      targetClassName: string;
      targetLevel?: string;
      targetAcademicYear?: string;
    }) => {
      const cleanTarget = payload.targetClassName.trim();
      if (!cleanTarget || payload.studentIds.length === 0) return;

      const existingTargetClass = schoolClasses.find((c) => c.name === cleanTarget);
      if (!existingTargetClass) {
        const nowIso = new Date().toISOString();
        const newClassDoc: SchoolClass = {
          id: sanitizeDocId(cleanTarget.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'cls'),
          name: cleanTarget,
          level: payload.targetLevel,
          academicYear: payload.targetAcademicYear || '2025/2026',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setSchoolClasses((prev) =>
          [...prev, newClassDoc].sort((a, b) => a.name.localeCompare(b.name))
        );
        await FirestoreService.saveSchoolClass(newClassDoc).catch(console.warn);
      }

      const idSet = new Set(payload.studentIds);
      const updatedStudents: Student[] = [];
      setStudents((prev) =>
        prev.map((s) => {
          if (!idSet.has(s.id)) return s;
          const updated: Student = { ...s, classId: cleanTarget };
          updatedStudents.push(updated);
          return updated;
        })
      );
      if (updatedStudents.length > 0) {
        await FirestoreService.batchSaveStudents(updatedStudents).catch(console.warn);
      }
    },
    [schoolClasses]
  );

  // Teacher & Portal Handlers
  const handleAddTeacher = useCallback(
    async (data: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>) => {
      const cleanBadge = data.badgeNumber.trim();
      const newTeacher: Teacher = {
        ...data,
        badgeNumber: cleanBadge,
        id: sanitizeDocId(`${cleanBadge}-${Date.now()}`, 'tch'),
        qrCodeData: cleanBadge,
        createdDate: getLocalDateStr(),
      };
      setTeachers((prev) => [newTeacher, ...prev]);
      await FirestoreService.saveTeacher(newTeacher).catch(console.warn);
    },
    []
  );

  const handleUpdateTeacher = useCallback(async (id: string, data: Partial<Teacher>) => {
    const existing = teachersRef.current.find((t) => t.id === id);
    if (!existing) return;
    const updated: Teacher = {
      ...existing,
      ...data,
      ...(data.badgeNumber !== undefined
        ? {
            badgeNumber: data.badgeNumber.trim(),
            qrCodeData: data.badgeNumber.trim(),
          }
        : {}),
    };
    setTeachers((prev) => prev.map((t) => (t.id === id ? updated : t)));
    await FirestoreService.saveTeacher(updated).catch(console.warn);
  }, []);

  const handleBulkUpdateTeachers = useCallback(
    async (
      ids: string[],
      updates: Partial<Teacher>,
      subjectMode: 'add' | 'replace' = 'add'
    ) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const updatedList: Teacher[] = [];
      setTeachers((prev) =>
        prev.map((t) => {
          if (!idSet.has(t.id)) return t;
          let nextSubjects = t.subjects || [];
          if (updates.subjects && updates.subjects.length > 0) {
            if (subjectMode === 'replace') {
              nextSubjects = updates.subjects;
            } else {
              const seen = new Set(nextSubjects.map((s) => s.toLowerCase()));
              nextSubjects = [
                ...nextSubjects,
                ...updates.subjects.filter((s) => !seen.has(s.toLowerCase())),
              ];
            }
          }
          const updated: Teacher = {
            ...t,
            ...updates,
            ...(updates.subjects ? { subjects: nextSubjects } : {}),
          };
          updatedList.push(updated);
          return updated;
        })
      );
      if (updatedList.length > 0) {
        await FirestoreService.batchSaveTeachers(updatedList).catch(console.warn);
      }
    },
    []
  );

  const handleDeleteTeacher = useCallback(async (id: string) => {
    setTeachers((prev) => prev.filter((t) => t.id !== id));
    await FirestoreService.deleteTeacher(id).catch(console.warn);
  }, []);

  const handleDeleteTeachersBulk = useCallback(async (ids: string[]) => {
    const idSet = new Set(ids);
    setTeachers((prev) => prev.filter((t) => !idSet.has(t.id)));
    await FirestoreService.deleteTeachersByIds(ids).catch(console.warn);
  }, []);

  const handleBulkImportTeachers = useCallback(
    async (
      imported: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[],
      fileName = 'upload_guru.xlsx'
    ) => {
      if (!currentUser || imported.length === 0) return;
      const today = getLocalDateStr();
      const batchId = sanitizeDocId(`${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'upl-tch');
      const existingByBadge = new Map(teachers.map((t) => [t.badgeNumber.trim().toLowerCase(), t]));

      const upserted: Teacher[] = imported.map((data) => {
        const cleanBadge = data.badgeNumber.trim();
        const existing = existingByBadge.get(cleanBadge.toLowerCase());
        const id = existing ? existing.id : sanitizeDocId(cleanBadge, 'tch');
        return {
          ...data,
          badgeNumber: cleanBadge,
          id,
          qrCodeData: cleanBadge,
          createdDate: existing?.createdDate || today,
        };
      });

      const upsertMap = new Map(upserted.map((t) => [t.id, t]));
      setTeachers((prev) => [...upserted, ...prev.filter((t) => !upsertMap.has(t.id))]);
      await FirestoreService.batchSaveTeachers(upserted).catch(console.warn);

      const batchLog: SharedUploadBatch = {
        id: batchId,
        title: `Upload Master Guru (${upserted.length} guru)`,
        fileName,
        dataType: 'document',
        recordCount: upserted.length,
        targetIds: upserted.map((t) => t.id).slice(0, 950),
        uploadedBy: currentUser.username,
        uploadedByName: currentUser.name,
        uploadedAt: new Date().toISOString(),
        notes: `Sinkronisasi massal ${upserted.length} data guru ke database bersama.`,
      };
      setUploads((prev) => [batchLog, ...prev]);
      await FirestoreService.saveUploadBatch(batchLog).catch(console.warn);
    },
    [currentUser, teachers]
  );

  const handleSaveTeacherAccount = useCallback(async (account: TeacherAccountRecord) => {
    setTeacherAccounts((prev) => ({
      ...prev,
      [account.teacherId]: account,
    }));
    await FirestoreService.saveTeacherAccount(account).catch(console.warn);
  }, []);

  const handleSaveTeacherPortalConfig = useCallback(async (config: TeacherPortalConfig) => {
    setTeacherPortalConfig(config);
    await FirestoreService.saveTeacherPortalConfig(config).catch(console.warn);
  }, []);

  const handleTeacherChangePassword = useCallback(
    async (teacherId: string, newPasswordHash: string) => {
      const existing = teacherAccountsRef.current[teacherId] || {
        id: teacherId,
        teacherId,
        isCustomPassword: false,
      };
      await handleSaveTeacherAccount({
        ...existing,
        id: teacherId,
        teacherId,
        isCustomPassword: true,
        passwordHash: newPasswordHash,
        updatedAt: new Date().toISOString(),
      });
    },
    [handleSaveTeacherAccount]
  );

  const handleTeacherUpdateOwnProfile = useCallback(
    async (teacherId: string, updates: Partial<Teacher>) => {
      const allowedSet = new Set<TeacherEditableField>(teacherPortalConfig.editableFields || []);
      const safeUpdates: Partial<Teacher> = {};
      if (allowedSet.has('name') && updates.name !== undefined) safeUpdates.name = updates.name;
      if (allowedSet.has('nip') && updates.nip !== undefined) safeUpdates.nip = updates.nip;
      if (allowedSet.has('gender') && updates.gender !== undefined) safeUpdates.gender = updates.gender;
      if (allowedSet.has('subjects') && updates.subjects !== undefined) {
        safeUpdates.subjects = updates.subjects;
      }
      if (allowedSet.has('position') && updates.position !== undefined) {
        safeUpdates.position = updates.position;
      }
      if (allowedSet.has('phone') && updates.phone !== undefined) safeUpdates.phone = updates.phone;
      if (allowedSet.has('email') && updates.email !== undefined) safeUpdates.email = updates.email;
      if (allowedSet.has('address') && updates.address !== undefined) {
        safeUpdates.address = updates.address;
      }
      if (allowedSet.has('photoUrl') && updates.photoUrl !== undefined) {
        safeUpdates.photoUrl = updates.photoUrl;
      }
      if (Object.keys(safeUpdates).length === 0) return;
      await handleUpdateTeacher(teacherId, safeUpdates);
    },
    [teacherPortalConfig.editableFields, handleUpdateTeacher]
  );

  const handleRequestTeacherAdminAccess = useCallback(
    async (teacherId: string) => {
      await handleUpdateTeacher(teacherId, {
        isAdmin: false,
        adminApprovalStatus: 'pending',
      });
    },
    [handleUpdateTeacher]
  );

  const handleApproveTeacherAdmin = useCallback(
    async (teacherId: string, approve: boolean) => {
      await handleUpdateTeacher(teacherId, {
        isAdmin: approve,
        adminApprovalStatus: approve ? 'approved' : 'rejected',
      });
    },
    [handleUpdateTeacher]
  );

  const handleSaveMenuOrder = useCallback(async (nextOrder: string[]) => {
    const actor = currentUserRef.current;
    if (!actor || actor.role !== 'super_admin') return;
    const merged = mergeWithDefaultMenuOrder(nextOrder);
    const nextConfig: MenuOrderConfig = {
      menuOrder: merged,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.name,
    };
    setMenuOrderConfig(nextConfig);
    try {
      window.localStorage?.setItem('alittihad_menu_order_v1', JSON.stringify(nextConfig));
    } catch {
      // ignore storage error
    }
    await FirestoreService.saveMenuOrderConfig(nextConfig).catch(console.warn);
  }, []);

  const handleStudentChangePassword = useCallback(
    async (studentId: string, newPasswordHash: string) => {
      const existing = studentAccountsRef.current[studentId] || {
        id: studentId,
        studentId,
        isCustomPassword: false,
      };
      const updatedAcc: StudentAccountRecord = {
        ...existing,
        id: studentId,
        studentId,
        isCustomPassword: true,
        passwordHash: newPasswordHash,
        updatedAt: new Date().toISOString(),
      };
      await handleSaveStudentAccount(updatedAcc);
    },
    [handleSaveStudentAccount]
  );

  const handleRegisterStudentAccount = useCallback(
    async (payload: {
      existingStudent?: Student;
      newStudentData?: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>;
      passwordHash: string;
    }): Promise<Student | void> => {
      const nowIso = new Date().toISOString();
      if (payload.existingStudent) {
        const stu = payload.existingStudent;
        const existingAcc = studentAccountsRef.current[stu.id];
        await handleSaveStudentAccount({
          ...(existingAcc || { id: stu.id, studentId: stu.id }),
          id: stu.id,
          studentId: stu.id,
          isCustomPassword: true,
          passwordHash: payload.passwordHash,
          updatedAt: nowIso,
        });
        return stu;
      }

      if (payload.newStudentData) {
        const d = payload.newStudentData;
        const cleanNis = d.nis.trim();
        const newStudent: Student = {
          ...d,
          nis: cleanNis,
          id: sanitizeDocId(cleanNis, 'std'),
          qrCodeData: cleanNis,
          createdDate: getLocalDateStr(),
        };
        setStudents((prev) => {
          const exists = prev.some((s) => s.id === newStudent.id);
          return exists
            ? prev.map((s) => (s.id === newStudent.id ? newStudent : s))
            : [newStudent, ...prev];
        });
        await FirestoreService.saveStudent(newStudent).catch(console.warn);
        await handleSaveStudentAccount({
          id: newStudent.id,
          studentId: newStudent.id,
          isCustomPassword: true,
          passwordHash: payload.passwordHash,
          updatedAt: nowIso,
        });
        return newStudent;
      }
    },
    [handleSaveStudentAccount]
  );

  const handleStudentUpdateOwnProfile = useCallback(
    async (studentId: string, updates: Partial<Student>) => {
      const allowedSet = new Set<StudentEditableField>(studentPortalConfig.editableFields || []);
      const safeUpdates: Partial<Student> = {};
      if (allowedSet.has('name') && updates.name !== undefined) {
        const trimmedName = updates.name.trim();
        if (!trimmedName) throw new Error('Nama lengkap tidak boleh kosong.');
        safeUpdates.name = trimmedName;
      }
      if (allowedSet.has('nis') && updates.nis !== undefined) {
        const trimmedNis = updates.nis.trim();
        if (!trimmedNis) throw new Error('NIS tidak boleh kosong.');
        const duplicate = studentsRef.current.some(
          (s) => s.id !== studentId && s.nis.trim().toLowerCase() === trimmedNis.toLowerCase()
        );
        if (duplicate) {
          throw new Error('NIS tersebut sudah digunakan oleh siswa lain.');
        }
        safeUpdates.nis = trimmedNis;
      }
      if (allowedSet.has('classId') && updates.classId !== undefined) {
        const trimmedClass = updates.classId.trim();
        if (!trimmedClass) throw new Error('Kelas tidak boleh kosong.');
        safeUpdates.classId = trimmedClass;
      }
      if (allowedSet.has('nisn') && updates.nisn !== undefined) safeUpdates.nisn = updates.nisn;
      if (allowedSet.has('gender') && updates.gender !== undefined) safeUpdates.gender = updates.gender;
      if (allowedSet.has('parentName') && updates.parentName !== undefined) {
        safeUpdates.parentName = updates.parentName;
      }
      if (allowedSet.has('parentPhone') && updates.parentPhone !== undefined) {
        safeUpdates.parentPhone = updates.parentPhone;
      }
      if (allowedSet.has('address') && updates.address !== undefined) {
        safeUpdates.address = updates.address;
      }
      if (allowedSet.has('photoUrl') && updates.photoUrl !== undefined) {
        safeUpdates.photoUrl = updates.photoUrl;
      }
      if (Object.keys(safeUpdates).length === 0) return;
      handleUpdateStudent(studentId, safeUpdates);
      if (safeUpdates.name || safeUpdates.nis || safeUpdates.classId) {
        setCurrentUser((prev) =>
          prev && prev.role === 'siswa' && prev.studentId === studentId
            ? {
                ...prev,
                name: safeUpdates.name || prev.name,
                username: safeUpdates.nis || prev.username,
                assignedClassId: safeUpdates.classId || prev.assignedClassId,
              }
            : prev
        );
      }
    },
    [studentPortalConfig.editableFields, handleUpdateStudent]
  );

  // Category Handlers
  const handleAddCategory = useCallback((cat: Omit<AttendanceCategory, 'id'>) => {
    const newCat: AttendanceCategory = {
      ...cat,
      id: sanitizeDocId(`${cat.code}-${Date.now()}`, 'cat'),
    };
    setCategories((prev) => [...prev, newCat]);
    FirestoreService.saveCategory(newCat).catch(console.warn);
  }, []);

  const handleUpdateCategory = useCallback((id: string, data: Partial<AttendanceCategory>) => {
    setCategories((prev) =>
      prev.map((c) => {
        if (c.id === id) {
          const updated = { ...c, ...data };
          FirestoreService.saveCategory(updated).catch(console.warn);
          return updated;
        }
        return c;
      })
    );
  }, []);

  const handleDeleteCategory = useCallback((id: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== id));
    FirestoreService.deleteCategory(id).catch(console.warn);
  }, []);

  // Letterhead Handler
  const handleUpdateLetterhead = useCallback((newConfig: LetterheadConfig) => {
    setLetterhead(newConfig);
    FirestoreService.saveLetterhead(newConfig).catch(console.warn);
  }, []);

  // Online Exam Handlers
  const examsRef = useRef<ExamConfig[]>(exams);
  examsRef.current = exams;
  const examSubjectsRef = useRef<ExamSubject[]>(examSubjects);
  examSubjectsRef.current = examSubjects;
  const examQuestionsRef = useRef<ExamQuestion[]>(examQuestions);
  examQuestionsRef.current = examQuestions;
  const schoolClassesRef = useRef<SchoolClass[]>(schoolClasses);
  schoolClassesRef.current = schoolClasses;

  const handleSaveExamSubject = useCallback(async (subject: ExamSubject) => {
    const actor = currentUserRef.current;
    const isAuthorized =
      actor?.role === 'super_admin' ||
      (actor?.isAdmin === true &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected');
    if (!isAuthorized) return;
    setExamSubjects((prev) => {
      const exists = prev.some((s) => s.id === subject.id);
      return exists ? prev.map((s) => (s.id === subject.id ? subject : s)) : [subject, ...prev];
    });
    await FirestoreService.saveExamSubject(subject).catch(console.warn);
  }, []);

  const handleDeleteExamSubject = useCallback(async (subjectId: string) => {
    const actor = currentUserRef.current;
    const isAuthorized =
      actor?.role === 'super_admin' ||
      (actor?.isAdmin === true &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected');
    if (!isAuthorized) return;
    setExamSubjects((prev) => prev.filter((s) => s.id !== subjectId));
    await FirestoreService.deleteExamSubject(subjectId).catch(console.warn);
  }, []);

  const syncQuestionsIntoExams = useCallback(
    async (
      qs: ExamQuestion[],
      options?: {
        explicitExamIds?: string[];
        skipAutoSync?: boolean;
        reconcileMismatchIds?: string[];
      }
    ) => {
      if (options?.skipAutoSync) return;

      const actor = currentUserRef.current;
      const isActorApprovedAdmin =
        actor?.role === 'super_admin' ||
        (actor?.isAdmin === true &&
          actor?.approvalStatus !== 'pending' &&
          actor?.approvalStatus !== 'rejected') ||
        (Boolean(actor) &&
          !actor?.teacherId &&
          actor?.role !== 'siswa' &&
          actor?.approvalStatus !== 'pending' &&
          actor?.approvalStatus !== 'rejected');
      const actorTeacher = actor?.teacherId
        ? teachersRef.current.find((t) => t.id === actor.teacherId) || null
        : null;
      const actorAssignedSubjects = actor
        ? resolveTeacherAssignedSubjects(
            actorTeacher,
            teachersRef.current,
            examSubjectsRef.current,
            actor.role === 'super_admin'
          )
        : [];
      const assignedSubjectSet = new Set([
        ...examSubjectsRef.current
          .filter((sub) => actor && sub.teacherUserIds.includes(actor.id))
          .map((sub) => (sub.name || '').trim().toLowerCase()),
        ...actorAssignedSubjects.map((name) => (name || '').trim().toLowerCase()),
      ]);
      const allClassesList = Array.from(
        new Set([
          ...schoolClassesRef.current.map((c) => c.name),
          ...studentsRef.current.map((s) => s.classId),
          ...usersRef.current.map((u) => u.assignedClassId).filter((x): x is string => Boolean(x)),
        ])
      )
        .filter(Boolean)
        .sort();
      const explicitSet =
        options?.explicitExamIds !== undefined ? new Set(options.explicitExamIds) : null;
      const reconcileSet = new Set(options?.reconcileMismatchIds || []);
      const qById = new Map(qs.map((q) => [q.id, q]));
      const nowIso = new Date().toISOString();
      const updatedExams: ExamConfig[] = [];

      for (const existing of examsRef.current) {
        const isAutoRemedial =
          existing.examCategory === 'remedial' &&
          existing.status !== 'selesai' &&
          existing.autoSyncSubjectQuestions !== false;

        if (explicitSet) {
          if (!explicitSet.has(existing.id) && !isAutoRemedial) continue;
        } else {
          if (existing.status === 'selesai') continue;
          if (existing.examCategory === 'remedial' && existing.autoSyncSubjectQuestions === false) {
            continue;
          }
        }

        const normExamSubj = (existing.subject || '').trim().toLowerCase();
        const isAuthorized =
          isActorApprovedAdmin || assignedSubjectSet.has(normExamSubj);
        if (!isAuthorized) continue;

        const matchedSubObj = examSubjectsRef.current.find(
          (sub) => (sub.name || '').trim().toLowerCase() === normExamSubj
        );

        let nextQuestionIds = [...(existing.questionIds || [])];
        let changed = false;

        // Remove edited questions if their updated subject, category, or class no longer matches this exam
        if (reconcileSet.size > 0) {
          const filtered = nextQuestionIds.filter((qid) => {
            if (!reconcileSet.has(qid)) return true;
            const editedQ = qById.get(qid);
            if (!editedQ) return true;
            return doesQuestionMatchExamTarget(
              editedQ,
              existing,
              matchedSubObj,
              allClassesList,
              schoolClassesRef.current
            );
          });
          if (filtered.length !== nextQuestionIds.length) {
            nextQuestionIds = filtered;
            changed = true;
          }
        }

        const matchingNewIds = qs
          .filter((q) =>
            doesQuestionMatchExamTarget(
              q,
              existing,
              matchedSubObj,
              allClassesList,
              schoolClassesRef.current
            )
          )
          .map((q) => q.id);

        if (matchingNewIds.length > 0) {
          const existingSet = new Set(nextQuestionIds);
          for (const qid of matchingNewIds) {
            if (!existingSet.has(qid)) {
              nextQuestionIds.push(qid);
              existingSet.add(qid);
              changed = true;
            }
          }
        }

        if (changed) {
          updatedExams.push({
            ...existing,
            questionIds: nextQuestionIds,
            updatedAt: nowIso,
          });
        }
      }

      if (updatedExams.length > 0) {
        const updatedMap = new Map(updatedExams.map((e) => [e.id, e]));
        setExams((prev) => prev.map((e) => updatedMap.get(e.id) || e));
        await Promise.all(
          updatedExams.map((ex) => FirestoreService.saveExam(ex).catch(console.warn))
        );
      }
    },
    []
  );

  const handleSaveExamQuestion = useCallback(
    async (q: ExamQuestion) => {
      const prevQuestion = examQuestionsRef.current.find((item) => item.id === q.id);
      const isNew = !prevQuestion;
      const oldSubNorm = (prevQuestion?.subject || '').trim().toLowerCase();
      const newSubNorm = (q.subject || '').trim().toLowerCase();
      const subjectChanged = Boolean(prevQuestion && oldSubNorm !== newSubNorm);
      const categoryChanged = Boolean(
        prevQuestion &&
          (prevQuestion.questionCategory === 'remedial') !== (q.questionCategory === 'remedial')
      );
      const oldClassesKey = (prevQuestion?.targetClassIds || []).slice().sort().join('|');
      const newClassesKey = (q.targetClassIds || []).slice().sort().join('|');
      const classesChanged = Boolean(prevQuestion && oldClassesKey !== newClassesKey);

      setExamQuestions((prev) => {
        const exists = prev.some((item) => item.id === q.id);
        return exists ? prev.map((item) => (item.id === q.id ? q : item)) : [q, ...prev];
      });
      await FirestoreService.saveExamQuestion(q).catch(console.warn);

      if (isNew || subjectChanged || categoryChanged || classesChanged) {
        await syncQuestionsIntoExams([q], {
          reconcileMismatchIds:
            subjectChanged || categoryChanged || classesChanged ? [q.id] : undefined,
        });
      }
    },
    [syncQuestionsIntoExams]
  );

  const handleBatchSaveExamQuestions = useCallback(
    async (qs: ExamQuestion[], syncExamIds?: string[]) => {
      if (qs.length === 0) return;
      const idSet = new Set(qs.map((q) => q.id));
      setExamQuestions((prev) => [...qs, ...prev.filter((item) => !idSet.has(item.id))]);
      await FirestoreService.batchSaveExamQuestions(qs).catch(console.warn);

      // If syncExamIds is empty array [], user opted out of immediate exam linking; if undefined, auto-sync all matching exams
      await syncQuestionsIntoExams(
        qs,
        syncExamIds !== undefined
          ? syncExamIds.length === 0
            ? { skipAutoSync: true }
            : { explicitExamIds: syncExamIds }
          : undefined
      );
    },
    [syncQuestionsIntoExams]
  );

  const handleDeleteExamQuestion = useCallback(async (id: string) => {
    setExamQuestions((prev) => prev.filter((q) => q.id !== id));
    await FirestoreService.deleteExamQuestion(id).catch(console.warn);

    const nowIso = new Date().toISOString();
    const affectedExams = examsRef.current.filter((ex) => (ex.questionIds || []).includes(id));
    if (affectedExams.length > 0) {
      const updatedExams = affectedExams.map((ex) => ({
        ...ex,
        questionIds: ex.questionIds.filter((qid) => qid !== id),
        updatedAt: nowIso,
      }));
      const updatedMap = new Map(updatedExams.map((e) => [e.id, e]));
      setExams((prev) => prev.map((e) => updatedMap.get(e.id) || e));
      await Promise.all(
        updatedExams.map((ex) => FirestoreService.saveExam(ex).catch(console.warn))
      );
    }
  }, []);

  const handleSaveExam = useCallback(async (exam: ExamConfig) => {
    const actor = currentUserRef.current;
    const existing = examsRef.current.find((e) => e.id === exam.id);
    const isApprovedAdmin =
      actor?.role === 'super_admin' ||
      (actor?.isAdmin === true &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected') ||
      (Boolean(actor) &&
        !actor?.teacherId &&
        actor?.role !== 'siswa' &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected');
    const isRemedialExam = exam.examCategory === 'remedial' || existing?.examCategory === 'remedial';

    if (actor?.role !== 'super_admin' && !(isApprovedAdmin && isRemedialExam)) {
      if (!existing) return;
      const tokenOnlyPatch: ExamConfig = {
        ...existing,
        token: exam.token,
        requireToken: exam.requireToken,
        updatedAt: exam.updatedAt || new Date().toISOString(),
      };
      setExams((prev) => prev.map((e) => (e.id === existing.id ? tokenOnlyPatch : e)));
      await FirestoreService.saveExam(tokenOnlyPatch).catch(console.warn);
      return;
    }
    setExams((prev) => {
      const exists = prev.some((e) => e.id === exam.id);
      return exists ? prev.map((e) => (e.id === exam.id ? exam : e)) : [exam, ...prev];
    });
    await FirestoreService.saveExam(exam).catch(console.warn);
  }, []);

  const handleDeleteExam = useCallback(async (examId: string) => {
    const actor = currentUserRef.current;
    const existing = examsRef.current.find((e) => e.id === examId);
    const isApprovedAdmin =
      actor?.role === 'super_admin' ||
      (actor?.isAdmin === true &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected') ||
      (Boolean(actor) &&
        !actor?.teacherId &&
        actor?.role !== 'siswa' &&
        actor?.approvalStatus !== 'pending' &&
        actor?.approvalStatus !== 'rejected');
    const isRemedialExam = existing?.examCategory === 'remedial';
    if (actor?.role !== 'super_admin' && !(isApprovedAdmin && isRemedialExam)) return;
    setExams((prev) => prev.filter((e) => e.id !== examId));
    setExamAttempts((prev) => prev.filter((a) => a.examId !== examId));
    await FirestoreService.deleteExam(examId).catch(console.warn);
  }, []);

  const handleSaveExamAttempt = useCallback(async (attempt: ExamAttempt) => {
    setExamAttempts((prev) => {
      const exists = prev.some((a) => a.id === attempt.id);
      return exists ? prev.map((a) => (a.id === attempt.id ? attempt : a)) : [attempt, ...prev];
    });
    await FirestoreService.saveExamAttempt(attempt).catch(console.warn);
  }, []);

  const handleDeleteExamAttempt = useCallback(async (attemptId: string) => {
    setExamAttempts((prev) => prev.filter((a) => a.id !== attemptId));
    await FirestoreService.deleteExamAttempt(attemptId).catch(console.warn);
  }, []);

  // Semester Ranking Handlers
  const handleSaveSemesterRank = useCallback(async (record: SemesterRankRecord) => {
    setSemesterRanks((prev) => {
      const exists = prev.some((r) => r.id === record.id);
      return exists ? prev.map((r) => (r.id === record.id ? record : r)) : [record, ...prev];
    });
    await FirestoreService.saveSemesterRank(record).catch(console.warn);
  }, []);

  const handleBatchSaveSemesterRanks = useCallback(async (records: SemesterRankRecord[]) => {
    if (records.length === 0) return;
    const idSet = new Set(records.map((r) => r.id));
    setSemesterRanks((prev) => [...records, ...prev.filter((r) => !idSet.has(r.id))]);
    await FirestoreService.batchSaveSemesterRanks(records).catch(console.warn);
  }, []);

  const handleDeleteSemesterRank = useCallback(async (id: string) => {
    setSemesterRanks((prev) => prev.filter((r) => r.id !== id));
    await FirestoreService.deleteSemesterRank(id).catch(console.warn);
  }, []);

  // Remedial & Violation Handlers
  const handleSaveRemedialRecord = useCallback(async (record: RemedialRecord) => {
    setRemedialRecords((prev) => {
      const exists = prev.some((r) => r.id === record.id);
      return exists ? prev.map((r) => (r.id === record.id ? record : r)) : [record, ...prev];
    });
    await FirestoreService.saveRemedialRecord(record).catch(console.warn);
  }, []);

  const handleBatchSaveRemedialRecords = useCallback(async (recordsToSave: RemedialRecord[]) => {
    if (recordsToSave.length === 0) return;
    const idSet = new Set(recordsToSave.map((r) => r.id));
    setRemedialRecords((prev) => [...recordsToSave, ...prev.filter((r) => !idSet.has(r.id))]);
    await FirestoreService.batchSaveRemedialRecords(recordsToSave).catch(console.warn);
  }, []);

  const handleDeleteRemedialRecord = useCallback(async (id: string) => {
    setRemedialRecords((prev) => prev.filter((r) => r.id !== id));
    await FirestoreService.deleteRemedialRecord(id).catch(console.warn);
  }, []);

  const handleDeleteRemedialRecordsBulk = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setRemedialRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    await FirestoreService.deleteRemedialRecordsBulk(ids).catch(console.warn);
  }, []);

  const handleSaveRemedialConfig = useCallback(async (cfg: RemedialConfig) => {
    setRemedialConfig(cfg);
    await FirestoreService.saveRemedialConfig(cfg).catch(console.warn);
  }, []);

  // WhatsApp Handlers
  const handleSendSingleWhatsApp = useCallback((record: AttendanceRecord) => {
    const updated: AttendanceRecord = {
      ...record,
      notifiedParent: true,
      parentNotifiedAt: new Date().toLocaleString('id-ID'),
    };
    setAttendanceRecords((prev) => prev.map((r) => (r.id === record.id ? updated : r)));
    FirestoreService.saveAttendanceRecord(updated).catch(console.warn);
  }, []);

  const handleSendBatchWhatsApp = useCallback((records: AttendanceRecord[]) => {
    const ids = new Set(records.map((r) => r.id));
    const nowStr = new Date().toLocaleString('id-ID');

    setAttendanceRecords((prev) =>
      prev.map((r) => {
        if (ids.has(r.id)) {
          const updated: AttendanceRecord = { ...r, notifiedParent: true, parentNotifiedAt: nowStr };
          FirestoreService.saveAttendanceRecord(updated).catch(console.warn);
          return updated;
        }
        return r;
      })
    );

    alert(`Berhasil menandai ${records.length} pesan pemberitahuan WhatsApp ke wali siswa.`);
  }, []);

  // Admin Account Management (Synced to Firestore)
  const handleAddUser = useCallback(async (newUser: User) => {
    setUsers((prev) => [...prev, newUser]);
    await FirestoreService.saveUser(newUser).catch(console.warn);
  }, []);

  const handleUpdateUser = useCallback(async (id: string, data: Partial<User>) => {
    const existing = usersRef.current.find((u) => u.id === id);
    const updatedObj: User | undefined = existing ? { ...existing, ...data } : undefined;
    setUsers((prev) =>
      prev.map((u) => (u.id === id ? { ...u, ...data } : u))
    );
    setCurrentUser((prev) => (prev && prev.id === id ? { ...prev, ...data } : prev));
    if (updatedObj) {
      await FirestoreService.saveUser(updatedObj).catch(console.warn);
    }
  }, []);

  const handleDeleteUser = useCallback(async (id: string) => {
    setUsers((prev) => prev.filter((u) => u.id !== id));
    await FirestoreService.deleteUser(id).catch(console.warn);
  }, []);

  const handleResetSystemData = useCallback(async () => {
    await FirestoreService.resetDatabaseToFactory().catch(console.warn);
    const seeded = StorageService.resetToDefault();
    setCategories(seeded.categories);
    setStudents(seeded.students);
    setAttendanceRecords([]);
    setLetterhead(seeded.letterhead);
    alert('Database Cloud berhasil dipulihkan ke data awal SMA IT AL ITTIHAD (29 santri XII 1, presensi bersih).');
  }, []);

  const handleRestoreBackupPayload = useCallback(async (payload: DatabaseBackupPayload) => {
    const d = payload.data;
    if (Array.isArray(d.students)) setStudents(d.students);
    if (Array.isArray(d.attendanceRecords)) setAttendanceRecords(d.attendanceRecords);
    if (Array.isArray(d.categories)) setCategories(d.categories);
    if (Array.isArray(d.teachers)) setTeachers(d.teachers);
    if (Array.isArray(d.schoolClasses)) setSchoolClasses(d.schoolClasses);
    if (Array.isArray(d.examSubjects)) setExamSubjects(d.examSubjects);
    if (Array.isArray(d.examQuestions)) setExamQuestions(d.examQuestions);
    if (Array.isArray(d.exams)) setExams(d.exams);
    if (Array.isArray(d.examAttempts)) setExamAttempts(d.examAttempts);
    if (Array.isArray(d.remedialRecords)) setRemedialRecords(d.remedialRecords);
    if (d.remedialConfig) setRemedialConfig(d.remedialConfig);
    if (Array.isArray(d.announcements)) setAnnouncements(d.announcements);
    if (Array.isArray(d.organizations)) setOrganizations(d.organizations);
    if (d.letterhead) setLetterhead(d.letterhead);
    if (Array.isArray(d.semesterRanks)) setSemesterRanks(d.semesterRanks);
    if (d.studentAccounts) setStudentAccounts(d.studentAccounts);
    if (d.teacherAccounts) setTeacherAccounts(d.teacherAccounts);
    if (d.studentPortalConfig) setStudentPortalConfig(d.studentPortalConfig);
    if (d.teacherPortalConfig) setTeacherPortalConfig(d.teacherPortalConfig);
    if (Array.isArray(d.users)) setUsers(d.users);
    if (Array.isArray(d.uploads)) setUploads(d.uploads);
    if (d.studentPersonalAnnouncements) setStudentPersonalAnnouncements(d.studentPersonalAnnouncements);
    if (d.menuOrderConfig) setMenuOrderConfig(d.menuOrderConfig);

    await FirestoreService.restoreFromBackupPayload(payload);
  }, []);

  const handlePruneWebcamSnapshots = useCallback(async (): Promise<number> => {
    const count = await FirestoreService.pruneExamWebcamSnapshots(examAttempts);
    if (count > 0) {
      setExamAttempts((prev) =>
        prev.map((a) => {
          if (a.status === 'selesai' && a.lastWebcamSnapshotDataUrl) {
            const cleaned = { ...a };
            delete cleaned.lastWebcamSnapshotDataUrl;
            return cleaned;
          }
          return a;
        })
      );
    }
    return count;
  }, [examAttempts]);

  const handleRefreshPermanentData = useCallback(async () => {
    const fetched = await FirestoreService.fetchPermanentCollections();
    applyPermanentCollections(fetched);
  }, [applyPermanentCollections]);

  const handleLogout = useCallback(() => {
    if (currentUser?.id) {
      const nowIso = new Date().toISOString();
      if (currentUser.role === 'siswa' && currentUser.studentId) {
        const studentId = currentUser.studentId;
        const existingStuAcc = studentAccountsRef.current[studentId];
        const updatedStuSessions: Record<string, UserSessionInfo> = {
          ...(existingStuAcc?.activeSessions || {}),
          [sessionIdRef.current]: {
            sessionId: sessionIdRef.current,
            deviceLabel: deviceLabelRef.current,
            isActive: false,
            isSplitScreen: false,
            lastSeenAt: nowIso,
          },
        };
        const hasOtherActive = Object.values(updatedStuSessions).some((s) => s?.isActive);
        setStudentAccounts((prev) => {
          const prevAcc = prev[studentId] || {
            id: studentId,
            studentId,
            isCustomPassword: false,
          };
          return {
            ...prev,
            [studentId]: {
              ...prevAcc,
              isOnline: hasOtherActive,
              lastSeenAt: nowIso,
              activeSessions: updatedStuSessions,
            },
          };
        });
        FirestoreService.updateStudentAccountPresence(studentId, {
          isOnline: hasOtherActive,
          lastSeenAt: nowIso,
          activeSessions: {
            [sessionIdRef.current]: updatedStuSessions[sessionIdRef.current],
          },
        }).catch(console.warn);
      } else if (currentUser.teacherId) {
        const teacherId = currentUser.teacherId;
        const existingTAcc = teacherAccountsRef.current[teacherId];
        const updatedTchSessions: Record<string, UserSessionInfo> = {
          ...(existingTAcc?.activeSessions || {}),
          [sessionIdRef.current]: {
            sessionId: sessionIdRef.current,
            deviceLabel: deviceLabelRef.current,
            isActive: false,
            isSplitScreen: false,
            lastSeenAt: nowIso,
          },
        };
        const hasOtherActive = Object.values(updatedTchSessions).some((s) => s?.isActive);
        setTeacherAccounts((prev) => {
          const prevAcc = prev[teacherId] || {
            id: teacherId,
            teacherId,
            isCustomPassword: false,
          };
          return {
            ...prev,
            [teacherId]: {
              ...prevAcc,
              isOnline: hasOtherActive,
              lastSeenAt: nowIso,
              activeSessions: updatedTchSessions,
            },
          };
        });
        FirestoreService.updateTeacherAccountPresence(teacherId, {
          isOnline: hasOtherActive,
          lastSeenAt: nowIso,
          activeSessions: {
            [sessionIdRef.current]: updatedTchSessions[sessionIdRef.current],
          },
        }).catch(console.warn);
      } else {
        const existingSessions = currentUser.activeSessions || {};
        const updatedSessions: Record<string, UserSessionInfo> = {
          ...existingSessions,
          [sessionIdRef.current]: {
            sessionId: sessionIdRef.current,
            deviceLabel: deviceLabelRef.current,
            isActive: false,
            isSplitScreen: false,
            lastSeenAt: nowIso,
          },
        };
        const summary = getUserPresenceSummary(
          { ...currentUser, activeSessions: updatedSessions },
          currentUser.id,
          Date.now(),
          false
        );

        setUsers((prev) =>
          prev.map((u) =>
            u.id === currentUser.id
              ? {
                  ...u,
                  isOnline: summary.isOnline,
                  isSplitScreen: summary.isSplitScreen,
                  lastSeenAt: nowIso,
                  activeSessions: updatedSessions,
                }
              : u
          )
        );
        FirestoreService.updateUserPresence(currentUser.id, {
          isOnline: summary.isOnline,
          isSplitScreen: summary.isSplitScreen,
          lastSeenAt: nowIso,
          activeSessions: {
            [sessionIdRef.current]: updatedSessions[sessionIdRef.current],
          },
        }).catch(console.warn);
        emitPresenceAlert(
          currentUser,
          'logout',
          `${currentUser.name} keluar (Logout) dari sesi portal.`,
          { force: true }
        );
      }
    }
    setCurrentUser(null);
    setCurrentTab('dashboard');
  }, [currentUser, emitPresenceAlert]);

  const handleMarkAlertsRead = useCallback(() => {
    setPresenceAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
    FirestoreService.markAllPresenceAlertsRead(presenceAlerts).catch(console.warn);
  }, [presenceAlerts]);

  const handleClearAlerts = useCallback(() => {
    setPresenceAlerts([]);
    FirestoreService.clearPresenceAlerts().catch(console.warn);
  }, []);

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const currentStudent =
    currentUser?.role === 'siswa' && currentUser.studentId
      ? students.find((s) => s.id === currentUser.studentId) || null
      : null;
  const currentStudentAccount =
    currentUser?.role === 'siswa' && currentUser.studentId
      ? studentAccounts[currentUser.studentId]
      : undefined;
  const currentTeacher =
    currentUser?.teacherId
      ? teachers.find((t) => t.id === currentUser.teacherId) || null
      : null;
  const currentTeacherAccount =
    currentUser?.teacherId
      ? teacherAccounts[currentUser.teacherId]
      : undefined;
  const currentProfilePhotoUrl =
    currentUser?.role === 'siswa'
      ? currentStudent?.photoUrl
      : currentUser?.teacherId
      ? currentTeacher?.photoUrl
      : currentUser?.avatar;
  const allowedMenus = getUserAllowedMenus(
    currentUser,
    studentPortalConfig,
    currentStudentAccount,
    teacherPortalConfig,
    currentTeacherAccount
  );
  const canAccessTab = (tab: string): boolean => {
    if (isSuperAdmin) {
      return tab !== 'dashboard_siswa' && tab !== 'dashboard_guru' && tab !== 'profil_siswa';
    }
    if (tab === 'ujian_rekap') {
      return allowedMenus.has('ujian_pantau');
    }
    return allowedMenus.has(tab);
  };
  const fallbackTab =
    currentUser?.role === 'siswa'
      ? Array.from(allowedMenus)[0] || ''
      : currentUser?.teacherId
      ? allowedMenus.has('dashboard_guru')
        ? 'dashboard_guru'
        : Array.from(allowedMenus)[0] || ''
      : currentUser?.role === 'walas' && allowedMenus.has('walas')
      ? 'walas'
      : Array.from(allowedMenus)[0] || '';
  const effectiveTab =
    currentUser && !canAccessTab(currentTab) ? fallbackTab : currentTab;
  effectiveTabRef.current = effectiveTab;

  const assignedTeacherSubjects = useMemo(
    () =>
      resolveTeacherAssignedSubjects(
        currentTeacher,
        teachers,
        examSubjects,
        isSuperAdmin
      ),
    [currentTeacher, teachers, examSubjects, isSuperAdmin]
  );

  const assignedSubjectCategories = useMemo(
    () => buildSubjectAttendanceCategories(assignedTeacherSubjects),
    [assignedTeacherSubjects]
  );

  // Broadcast active portal tab & log tab transitions in real time
  useEffect(() => {
    if (!currentUser?.id) return;
    const prevTab = lastRecordedTabRef.current;
    if (prevTab === effectiveTab) return;

    const toLabel = getTabDisplayLabel(effectiveTab);
    if (prevTab) {
      const fromLabel = getTabDisplayLabel(prevTab);
      emitPresenceAlert(
        currentUser,
        'pindah_tab',
        `${currentUser.name} berpindah tab ke "${toLabel}" (dari "${fromLabel}").`,
        { fromTab: fromLabel, toTab: toLabel, force: true }
      );
    }
    lastRecordedTabRef.current = effectiveTab;
    if (effectiveTab !== 'ujian' && effectiveTab !== 'ujian_remedial') {
      studentPageDetailRef.current = '';
    }

    const nowIso = new Date().toISOString();
    const splitRes = detectSplitScreen();
    const isVisible =
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    const studentDetail =
      currentUser.role === 'siswa' && studentMonitoringEnabledRef.current
        ? studentPageDetailRef.current || toLabel
        : undefined;
    const sessionObj: UserSessionInfo = {
      sessionId: sessionIdRef.current,
      deviceLabel: deviceLabelRef.current,
      isActive: isVisible,
      isSplitScreen: isVisible ? splitRes.isSplit : false,
      currentTab:
        currentUser.role === 'siswa' && !studentMonitoringEnabledRef.current
          ? undefined
          : effectiveTab,
      currentTabLabel:
        currentUser.role === 'siswa' && !studentMonitoringEnabledRef.current
          ? undefined
          : toLabel,
      currentPageDetail: studentDetail,
      lastSeenAt: nowIso,
      screenInfo: splitRes.screenInfo,
    };

    if (currentUser.role === 'siswa' && currentUser.studentId) {
      const studentId = currentUser.studentId;
      const monitorEnabled = studentMonitoringEnabledRef.current;
      setStudentAccounts((prev) => {
        const prevAcc = prev[studentId] || {
          id: studentId,
          studentId,
          isCustomPassword: false,
        };
        return {
          ...prev,
          [studentId]: {
            ...prevAcc,
            isOnline: isVisible,
            isSplitScreen: monitorEnabled ? sessionObj.isSplitScreen : prevAcc.isSplitScreen,
            currentTab: monitorEnabled ? effectiveTab : prevAcc.currentTab,
            currentTabLabel: monitorEnabled ? toLabel : prevAcc.currentTabLabel,
            currentPageDetail: monitorEnabled ? studentDetail : prevAcc.currentPageDetail,
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            activeSessions: {
              ...(prevAcc.activeSessions || {}),
              [sessionIdRef.current]: sessionObj,
            },
          },
        };
      });
      FirestoreService.updateStudentAccountPresence(studentId, {
        isOnline: isVisible,
        ...(monitorEnabled
          ? {
              isSplitScreen: sessionObj.isSplitScreen,
              currentTab: effectiveTab,
              currentTabLabel: toLabel,
              currentPageDetail: studentDetail,
            }
          : {}),
        lastSeenAt: nowIso,
        activeSessionId: sessionIdRef.current,
        activeSessions: {
          [sessionIdRef.current]: sessionObj,
        },
      }).catch(console.warn);
      return;
    }

    if (currentUser.teacherId) {
      const teacherId = currentUser.teacherId;
      setTeacherAccounts((prev) => {
        const prevAcc = prev[teacherId] || {
          id: teacherId,
          teacherId,
          isCustomPassword: false,
        };
        return {
          ...prev,
          [teacherId]: {
            ...prevAcc,
            isOnline: isVisible,
            isSplitScreen: sessionObj.isSplitScreen,
            currentTab: effectiveTab,
            currentTabLabel: toLabel,
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            activeSessions: {
              ...(prevAcc.activeSessions || {}),
              [sessionIdRef.current]: sessionObj,
            },
          },
        };
      });
      FirestoreService.updateTeacherAccountPresence(teacherId, {
        isOnline: isVisible,
        isSplitScreen: sessionObj.isSplitScreen,
        currentTab: effectiveTab,
        currentTabLabel: toLabel,
        lastSeenAt: nowIso,
        activeSessionId: sessionIdRef.current,
        activeSessions: {
          [sessionIdRef.current]: sessionObj,
        },
      }).catch(console.warn);
      return;
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id === currentUser.id
          ? {
              ...u,
              currentTab: effectiveTab,
              currentTabLabel: toLabel,
              activeSessions: {
                ...(u.activeSessions || {}),
                [sessionIdRef.current]: sessionObj,
              },
            }
          : u
      )
    );

    FirestoreService.updateUserPresence(currentUser.id, {
      isOnline: isVisible,
      isSplitScreen: isVisible ? splitRes.isSplit : false,
      currentTab: effectiveTab,
      currentTabLabel: toLabel,
      lastSeenAt: nowIso,
      activeSessionId: sessionIdRef.current,
      activeSessions: {
        [sessionIdRef.current]: sessionObj,
      },
    }).catch(console.warn);
  }, [currentUser?.id, effectiveTab, emitPresenceAlert]);

  const handleStudentExamActivity = useCallback((detail: string) => {
    const userObj = currentUserRef.current;
    if (!userObj || userObj.role !== 'siswa' || !userObj.studentId) return;
    if (!studentMonitoringEnabledRef.current) return;
    const activeTabId = effectiveTabRef.current;
    if (activeTabId !== 'ujian' && activeTabId !== 'ujian_remedial') return;
    if (studentPageDetailRef.current === detail) return;
    studentPageDetailRef.current = detail;

    const now = Date.now();
    if (now - lastStudentDetailSyncAtRef.current < 800 && detail.includes('(Soal No.')) {
      return;
    }
    lastStudentDetailSyncAtRef.current = now;

    const studentId = userObj.studentId;
    const nowIso = new Date(now).toISOString();
    const splitRes = detectSplitScreen();
    const isVisible =
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    const sessionObj: UserSessionInfo = {
      sessionId: sessionIdRef.current,
      deviceLabel: deviceLabelRef.current,
      isActive: isVisible,
      isSplitScreen: isVisible ? splitRes.isSplit : false,
      currentTab: activeTabId,
      currentTabLabel: getTabDisplayLabel(activeTabId),
      currentPageDetail: detail,
      lastSeenAt: nowIso,
      screenInfo: splitRes.screenInfo,
    };

    setStudentAccounts((prev) => {
      const prevAcc = prev[studentId] || {
        id: studentId,
        studentId,
        isCustomPassword: false,
      };
      return {
        ...prev,
        [studentId]: {
          ...prevAcc,
          isOnline: isVisible,
          currentTab: activeTabId,
          currentTabLabel: sessionObj.currentTabLabel,
          currentPageDetail: detail,
          lastSeenAt: nowIso,
          activeSessionId: sessionIdRef.current,
          activeSessions: {
            ...(prevAcc.activeSessions || {}),
            [sessionIdRef.current]: sessionObj,
          },
        },
      };
    });

    FirestoreService.updateStudentAccountPresence(studentId, {
      isOnline: isVisible,
      isSplitScreen: sessionObj.isSplitScreen,
      currentTab: activeTabId,
      currentTabLabel: sessionObj.currentTabLabel,
      currentPageDetail: detail,
      lastSeenAt: nowIso,
      activeSessionId: sessionIdRef.current,
      activeSessions: {
        [sessionIdRef.current]: sessionObj,
      },
    }).catch(console.warn);
  }, []);

  const handleToggleProctorSound = useCallback(() => {
    setProctorSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage?.setItem('alittihad_proctor_sound', String(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const handleToggleAdminNotifications = useCallback(() => {
    const next = !(studentPortalConfig.adminNotificationsEnabled !== false);
    handleSaveStudentPortalConfig({
      ...studentPortalConfig,
      adminNotificationsEnabled: next,
    }).catch(console.warn);
  }, [studentPortalConfig, handleSaveStudentPortalConfig]);

  const handleToggleActivityRecording = useCallback(() => {
    const next = !(studentPortalConfig.activityRecordingEnabled !== false);
    handleSaveStudentPortalConfig({
      ...studentPortalConfig,
      activityRecordingEnabled: next,
    }).catch(console.warn);
  }, [studentPortalConfig, handleSaveStudentPortalConfig]);

  const handleToggleStudentMonitoring = useCallback(
    (enabled: boolean) => {
      handleSaveStudentPortalConfig({
        ...studentPortalConfig,
        studentMonitoringEnabled: enabled,
      }).catch(console.warn);
    },
    [studentPortalConfig, handleSaveStudentPortalConfig]
  );

  const availableClasses = useMemo(
    () =>
      Array.from(
        new Set([
          ...schoolClasses.map((c) => c.name),
          ...students.map((s) => s.classId),
          ...users
            .map((u) => u.assignedClassId)
            .filter((x): x is string => Boolean(x)),
        ])
      )
        .filter(Boolean)
        .sort(),
    [schoolClasses, students, users]
  );
  const pendingUsersCount =
    users.filter((u) => u.approvalStatus === 'pending').length +
    teachers.filter((t) => t.adminApprovalStatus === 'pending').length;
  const monitoredPresenceAlerts = presenceAlerts.filter(
    (a) => a.userRole !== 'super_admin' && a.userRole !== 'siswa'
  );
  const unreadAlertsCount = adminNotificationsEnabled
    ? monitoredPresenceAlerts.filter((a) => !a.isRead).length
    : 0;
  const livePopupAlert =
    isSuperAdmin && adminNotificationsEnabled
      ? monitoredPresenceAlerts.find(
          (a) =>
            !a.isRead &&
            !dismissedAlertIds.has(a.id) &&
            a.sessionId !== sessionIdRef.current
        ) ||
        monitoredPresenceAlerts.find(
          (a) =>
            !a.isRead &&
            !dismissedAlertIds.has(a.id) &&
            (a.type === 'membagi_layar' ||
              a.type === 'login_ganda' ||
              a.type === 'buat_tab_baru' ||
              a.type === 'keluar_aplikasi' ||
              a.type === 'keluar_browser')
        )
      : undefined;

  // Gentle Web Audio alert tone when a new critical proctoring alert arrives for Super Admin
  useEffect(() => {
    if (
      !isSuperAdmin ||
      !adminNotificationsEnabled ||
      !livePopupAlert ||
      !proctorSoundRef.current
    ) {
      return;
    }
    if (lastChimedAlertIdRef.current === livePopupAlert.id) return;
    const isCritical =
      livePopupAlert.type === 'buat_tab_baru' ||
      livePopupAlert.type === 'keluar_aplikasi' ||
      livePopupAlert.type === 'keluar_browser' ||
      livePopupAlert.type === 'membagi_layar' ||
      livePopupAlert.type === 'login_ganda';
    if (!isCritical) return;
    lastChimedAlertIdRef.current = livePopupAlert.id;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch {
      // Ignore Web Audio restrictions prior to gesture
    }
  }, [isSuperAdmin, livePopupAlert]);

  const quotaWarningBanner =
    quotaExceededInfo && !quotaBannerDismissed ? (
      <div
        role="alert"
        className="w-full bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-amber-950 text-xs sm:text-sm"
      >
        <div className="max-w-7xl mx-auto flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-snug">
              <p className="font-semibold">
                Kuota harian gratis Firebase Firestore telah tercapai sementara.
              </p>
              <p className="text-xs text-amber-900">
                Data offline/lokal tetap ditampilkan. Kuota gratis direset otomatis keesokan hari
                pukul 00.00 waktu Pasifik (~15.00 WIB). Lihat detail batas paket Spark (di bagian
                Enterprise edition) atau tingkatkan database Firestore:
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs font-semibold">
                <a
                  href={FIRESTORE_UPGRADE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-800 underline hover:text-emerald-950"
                >
                  Upgrade / Cek Database Firestore
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={FIRESTORE_PRICING_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-amber-900 underline hover:text-amber-950"
                >
                  Info Harga &amp; Kuota Spark
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQuotaBannerDismissed(true)}
            className="p-1 rounded-lg text-amber-700 hover:bg-amber-200/70 shrink-0 cursor-pointer"
            aria-label="Tutup peringatan kuota"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    ) : null;

  // Enforce Admin-Only Authentication Gate before displaying any system data
  if (!currentUser) {
    return (
      <div className="min-h-screen w-full flex flex-col">
        {quotaWarningBanner}
        <div className="flex-1">
          <LoginModal
        users={users}
        students={students}
        studentAccounts={studentAccounts}
        teachers={teachers}
        teacherAccounts={teacherAccounts}
        availableClasses={availableClasses}
        isDbSyncing={isDbSyncing}
        schoolName={letterhead.schoolName}
        yayasanName={letterhead.yayasanName}
        motto={letterhead.motto}
        onRegisterUser={handleAddUser}
        onRegisterStudent={handleRegisterStudentAccount}
        onLoginSuccess={(loggedAdmin) => {
          const nowIso = new Date().toISOString();
          const splitCheck = detectSplitScreen();
          const freshSession: UserSessionInfo = {
            sessionId: sessionIdRef.current,
            deviceLabel: deviceLabelRef.current,
            isActive: true,
            isSplitScreen: splitCheck.isSplit,
            lastSeenAt: nowIso,
            screenInfo: splitCheck.screenInfo,
          };

          if (loggedAdmin.role === 'siswa' && loggedAdmin.studentId) {
            const studentId = loggedAdmin.studentId;
            const studentTabLabel = getTabDisplayLabel('dashboard_siswa');
            const studentSession: UserSessionInfo = {
              ...freshSession,
              currentTab: studentMonitoringEnabledRef.current ? 'dashboard_siswa' : undefined,
              currentTabLabel: studentMonitoringEnabledRef.current ? studentTabLabel : undefined,
              currentPageDetail: studentMonitoringEnabledRef.current
                ? studentTabLabel
                : undefined,
            };
            const studentUser: User = {
              ...loggedAdmin,
              isOnline: true,
              lastLoginAt: nowIso,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: { [sessionIdRef.current]: studentSession },
            };
            setCurrentUser(studentUser);
            setCurrentTab('dashboard_siswa');
            setStudentAccounts((prev) => {
              const prevAcc = prev[studentId] || {
                id: studentId,
                studentId,
                isCustomPassword: false,
              };
              return {
                ...prev,
                [studentId]: {
                  ...prevAcc,
                  isOnline: true,
                  ...(studentMonitoringEnabledRef.current
                    ? {
                        isSplitScreen: splitCheck.isSplit,
                        currentTab: 'dashboard_siswa',
                        currentTabLabel: studentTabLabel,
                        currentPageDetail: studentTabLabel,
                      }
                    : {}),
                  lastLoginAt: nowIso,
                  lastSeenAt: nowIso,
                  activeSessionId: sessionIdRef.current,
                  activeSessions: {
                    ...(prevAcc.activeSessions || {}),
                    [sessionIdRef.current]: studentSession,
                  },
                },
              };
            });
            FirestoreService.updateStudentAccountPresence(studentId, {
              isOnline: true,
              ...(studentMonitoringEnabledRef.current
                ? {
                    isSplitScreen: splitCheck.isSplit,
                    currentTab: 'dashboard_siswa',
                    currentTabLabel: studentTabLabel,
                    currentPageDetail: studentTabLabel,
                  }
                : {}),
              lastLoginAt: nowIso,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: {
                [sessionIdRef.current]: studentSession,
              },
            }).catch(console.warn);
            return;
          }

          if (loggedAdmin.teacherId) {
            const teacherId = loggedAdmin.teacherId;
            const teacherTabLabel = getTabDisplayLabel('dashboard_guru');
            const teacherSession: UserSessionInfo = {
              ...freshSession,
              currentTab: 'dashboard_guru',
              currentTabLabel: teacherTabLabel,
            };
            const teacherUser: User = {
              ...loggedAdmin,
              isOnline: true,
              lastLoginAt: nowIso,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: { [sessionIdRef.current]: teacherSession },
            };
            setCurrentUser(teacherUser);
            setCurrentTab('dashboard_guru');
            setTeacherAccounts((prev) => {
              const prevAcc = prev[teacherId] || {
                id: teacherId,
                teacherId,
                isCustomPassword: false,
              };
              return {
                ...prev,
                [teacherId]: {
                  ...prevAcc,
                  isOnline: true,
                  isSplitScreen: splitCheck.isSplit,
                  currentTab: 'dashboard_guru',
                  currentTabLabel: teacherTabLabel,
                  lastLoginAt: nowIso,
                  lastSeenAt: nowIso,
                  activeSessionId: sessionIdRef.current,
                  activeSessions: {
                    ...(prevAcc.activeSessions || {}),
                    [sessionIdRef.current]: teacherSession,
                  },
                },
              };
            });
            FirestoreService.updateTeacherAccountPresence(teacherId, {
              isOnline: true,
              isSplitScreen: splitCheck.isSplit,
              currentTab: 'dashboard_guru',
              currentTabLabel: teacherTabLabel,
              lastLoginAt: nowIso,
              lastSeenAt: nowIso,
              activeSessionId: sessionIdRef.current,
              activeSessions: {
                [sessionIdRef.current]: teacherSession,
              },
            }).catch(console.warn);
            return;
          }

          const mergedSessions: Record<string, UserSessionInfo> = {
            ...(loggedAdmin.activeSessions || {}),
            [sessionIdRef.current]: freshSession,
          };
          const onlineAdmin: User = {
            ...loggedAdmin,
            isOnline: true,
            isSplitScreen: splitCheck.isSplit || loggedAdmin.isSplitScreen,
            lastLoginAt: nowIso,
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            activeSessions: mergedSessions,
          };
          setCurrentUser(onlineAdmin);
          try {
            const docEl = document.documentElement as HTMLElement & {
              webkitRequestFullscreen?: () => Promise<void> | void;
            };
            const docAny = document as Document & {
              webkitFullscreenElement?: Element | null;
            };
            if (!document.fullscreenElement && !docAny.webkitFullscreenElement) {
              if (docEl.requestFullscreen) {
                docEl.requestFullscreen().catch(() => {});
              } else if (docEl.webkitRequestFullscreen) {
                Promise.resolve(docEl.webkitRequestFullscreen()).catch(() => {});
              }
            }
          } catch {
            // Ignore browser/iframe fullscreen restrictions
          }
          setUsers((prev) =>
            prev.some((u) => u.id === onlineAdmin.id)
              ? prev.map((u) => (u.id === onlineAdmin.id ? onlineAdmin : u))
              : [...prev, onlineAdmin]
          );
          if (onlineAdmin.role === 'walas' && getUserAllowedMenus(onlineAdmin).has('walas')) {
            setCurrentTab('walas');
          } else {
            setCurrentTab('dashboard');
          }
          FirestoreService.updateUserPresence(onlineAdmin.id, {
            isOnline: true,
            isSplitScreen: Boolean(onlineAdmin.isSplitScreen),
            lastLoginAt: nowIso,
            lastSeenAt: nowIso,
            activeSessionId: sessionIdRef.current,
            activeSessions: {
              [sessionIdRef.current]: freshSession,
            },
          }).catch(console.warn);

          const summary = getUserPresenceSummary(onlineAdmin, onlineAdmin.id);
          if (summary.isMultiLogin) {
            lastMultiLoginRef.current = true;
            emitPresenceAlert(
              onlineAdmin,
              'login_ganda',
              `${onlineAdmin.name} login di ${summary.activeSessionCount} tempat sekaligus.`,
              { activeSessionCount: summary.activeSessionCount, force: true }
            );
          }
          if (splitCheck.isSplit) {
            lastSplitRef.current = true;
            emitPresenceAlert(
              onlineAdmin,
              'membagi_layar',
              `${onlineAdmin.name} masuk dalam mode membagi layar (${splitCheck.screenInfo}).`,
              { screenInfo: splitCheck.screenInfo, force: true }
            );
          }
        }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-slate-100 flex flex-col font-sans">
      {quotaWarningBanner}
      {/* Top Navbar */}
      <Navbar
        currentUser={currentUser}
        apiConfig={apiConfig}
        isDesktopSidebarOpen={isDesktopSidebarOpen}
        onToggleDesktopSidebar={() => setIsDesktopSidebarOpen((prev) => !prev)}
        onToggleSidebarMobile={() => setIsMobileSidebarOpen((prev) => !prev)}
        onOpenScanner={() => setCurrentTab('scanner')}
        onOpenSync={() => setCurrentTab('sync')}
        onOpenExamSettings={() => setCurrentTab('pengaturan_ujian')}
        onLogout={handleLogout}
        canScan={canAccessTab('scanner')}
        profilePhotoUrl={currentProfilePhotoUrl}
      />

      {/* Super Admin Real-Time Supervision Popup Banner */}
      {isSuperAdmin && livePopupAlert && (
        <div className="fixed bottom-4 right-4 z-50 max-w-md w-[calc(100%-2rem)] bg-white border-2 border-amber-400 rounded-2xl shadow-2xl p-4 space-y-2.5 animate-fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div
                className={`p-2 rounded-xl text-white shrink-0 ${
                  livePopupAlert.type === 'membagi_layar'
                    ? 'bg-amber-500'
                    : livePopupAlert.type === 'login_ganda' ||
                      livePopupAlert.type === 'keluar_aplikasi'
                    ? 'bg-rose-600'
                    : livePopupAlert.type === 'buat_tab_baru'
                    ? 'bg-orange-600'
                    : livePopupAlert.type === 'pindah_tab'
                    ? 'bg-indigo-600'
                    : livePopupAlert.type === 'keluar_browser' || livePopupAlert.type === 'logout'
                    ? 'bg-slate-700'
                    : 'bg-emerald-600'
                }`}
              >
                {livePopupAlert.type === 'membagi_layar' ? (
                  <SplitSquareHorizontal className="w-4 h-4" />
                ) : livePopupAlert.type === 'login_ganda' ? (
                  <MonitorSmartphone className="w-4 h-4" />
                ) : livePopupAlert.type === 'buat_tab_baru' ? (
                  <PlusSquare className="w-4 h-4" />
                ) : livePopupAlert.type === 'keluar_aplikasi' ? (
                  <AlertOctagon className="w-4 h-4" />
                ) : livePopupAlert.type === 'pindah_tab' ? (
                  <ArrowLeftRight className="w-4 h-4" />
                ) : livePopupAlert.type === 'keluar_browser' || livePopupAlert.type === 'logout' ? (
                  <LogOutIcon className="w-4 h-4" />
                ) : (
                  <ShieldAlert className="w-4 h-4" />
                )}
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                  Notifikasi Kontrol Admin
                  {unreadAlertsCount > 1 ? ` · ${unreadAlertsCount} Baru` : ''}
                </p>
                <p className="text-xs font-bold text-slate-900">{livePopupAlert.userName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setDismissedAlertIds((prev) => new Set([...prev, livePopupAlert.id]))
              }
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-700 leading-snug">{livePopupAlert.message}</p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] text-slate-400 font-mono">
              {new Date(livePopupAlert.createdAt).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
              {livePopupAlert.deviceLabel ? ` · ${livePopupAlert.deviceLabel}` : ''}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleMarkAlertsRead}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
              >
                Tandai Dibaca
              </button>
              <button
                type="button"
                onClick={() => {
                  setDismissedAlertIds((prev) => new Set([...prev, livePopupAlert.id]));
                  setCurrentTab('akses');
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
              >
                Buka Kontrol Admin
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-1 w-full">
        {/* Left Sidebar */}
        <Sidebar
          currentTab={effectiveTab}
          onTabChange={(tab) => setCurrentTab(tab)}
          currentUser={currentUser}
          studentPortalConfig={studentPortalConfig}
          studentAccount={currentStudentAccount}
          teacherPortalConfig={teacherPortalConfig}
          teacherAccount={currentTeacherAccount}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          isDesktopOpen={isDesktopSidebarOpen}
          onToggleDesktop={() => setIsDesktopSidebarOpen((prev) => !prev)}
          totalAlpaToday={totalAlpaToday}
          pendingUsersCount={pendingUsersCount}
          unreadAlertsCount={unreadAlertsCount}
          pinnedAnnouncementsCount={announcements.filter((a) => a.isPinned).length}
          activeExamsCount={exams.filter((e) => e.examCategory !== 'remedial' && e.status === 'aktif').length}
          activeRemedialExamsCount={exams.filter((e) => e.examCategory === 'remedial' && e.status === 'aktif').length}
          liveExamAlertsCount={
            examAttempts.filter(
              (a) => a.status === 'terkunci' || (a.violationsCount || 0) > 0
            ).length
          }
          menuOrder={menuOrderConfig.menuOrder}
          onSaveMenuOrder={isSuperAdmin ? handleSaveMenuOrder : undefined}
          profilePhotoUrl={currentProfilePhotoUrl}
        />

        {/* Main Content Area */}
        <main
          className={`flex-1 ${
            isDesktopSidebarOpen ? 'lg:pl-64' : 'lg:pl-0'
          } p-4 md:p-6 lg:p-8 w-full transition-[padding] duration-200`}
        >
          {!isSuperAdmin && allowedMenus.size === 0 && (
            <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl bg-white border border-slate-200 shadow-sm text-center space-y-2">
              <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
              <h2 className="text-lg font-extrabold text-slate-900">Semua Menu Dinonaktifkan</h2>
              <p className="text-xs text-slate-500">
                Saat ini seluruh menu untuk akun Anda dinonaktifkan oleh Super Admin. Silakan hubungi pengelola sekolah untuk mengaktifkan akses menu.
              </p>
            </div>
          )}

          {effectiveTab === 'dashboard_siswa' && canAccessTab('dashboard_siswa') && (
            <StudentDashboardView
              currentUser={currentUser}
              student={
                students.find((s) => s.id === currentUser.studentId) || null
              }
              studentAccount={
                currentUser.studentId ? studentAccounts[currentUser.studentId] : undefined
              }
              attendanceRecords={academicRecords}
              categories={categories}
              portalConfig={studentPortalConfig}
              personalAnnouncement={
                currentUser.studentId
                  ? studentPersonalAnnouncements[currentUser.studentId] || null
                  : null
              }
              semesterRanks={semesterRanks}
              schoolClasses={schoolClasses}
              remedialRecords={remedialRecords}
              remedialConfig={remedialConfig}
              activeRemedialExamsCount={exams.filter((e) => e.examCategory === 'remedial' && e.status === 'aktif').length}
              onOpenExam={canAccessTab('ujian') ? () => setCurrentTab('ujian') : undefined}
              onOpenRemedialExam={canAccessTab('ujian_remedial') ? () => setCurrentTab('ujian_remedial') : undefined}
              onOpenRanking={
                canAccessTab('ranking_semester')
                  ? () => setCurrentTab('ranking_semester')
                  : undefined
              }
              onOpenSubjectRecap={
                canAccessTab('rekap_mapel') ? () => setCurrentTab('rekap_mapel') : undefined
              }
              onOpenProfile={
                canAccessTab('profil_siswa') ? () => setCurrentTab('profil_siswa') : undefined
              }
              onOpenRemedial={
                canAccessTab('remedial') ? () => setCurrentTab('remedial') : undefined
              }
            />
          )}

          {effectiveTab === 'profil_siswa' && canAccessTab('profil_siswa') && (
            <StudentProfileView
              student={students.find((s) => s.id === currentUser.studentId) || null}
              studentAccount={
                currentUser.studentId ? studentAccounts[currentUser.studentId] : undefined
              }
              portalConfig={studentPortalConfig}
              availableClasses={availableClasses}
              onChangePassword={handleStudentChangePassword}
              onUpdateOwnProfile={handleStudentUpdateOwnProfile}
            />
          )}

          {effectiveTab === 'ranking_semester' && canAccessTab('ranking_semester') && (
            <SemesterRankingView
              currentUser={currentUser}
              students={students}
              schoolClasses={schoolClasses}
              semesterRanks={semesterRanks}
              onSaveRank={handleSaveSemesterRank}
              onBatchSaveRanks={handleBatchSaveSemesterRanks}
              onDeleteRank={handleDeleteSemesterRank}
            />
          )}

          {effectiveTab === 'dashboard_guru' && canAccessTab('dashboard_guru') && (
            <TeacherDashboardView
              currentUser={currentUser}
              teacher={currentTeacher}
              teacherAccount={currentTeacherAccount}
              portalConfig={teacherPortalConfig}
              subjectRecords={subjectAttendanceRecords}
              assignedSubjects={assignedTeacherSubjects}
              onChangePassword={handleTeacherChangePassword}
              onUpdateOwnProfile={handleTeacherUpdateOwnProfile}
              onRequestAdminAccess={handleRequestTeacherAdminAccess}
              onOpenPresensiMapel={
                canAccessTab('presensi_mapel')
                  ? () => setCurrentTab('presensi_mapel')
                  : undefined
              }
              onOpenRekapMapel={
                canAccessTab('rekap_mapel') ? () => setCurrentTab('rekap_mapel') : undefined
              }
              onOpenAdminDashboard={
                canAccessTab('dashboard') ? () => setCurrentTab('dashboard') : undefined
              }
            />
          )}

          {effectiveTab === 'presensi_mapel' && canAccessTab('presensi_mapel') && (
            <TeacherSubjectAttendanceView
              assignedSubjects={assignedTeacherSubjects}
              students={students}
              subjectRecords={subjectAttendanceRecords}
              currentUserName={currentUser.name}
              isSuperAdmin={isSuperAdmin}
              examSubjects={examSubjects}
              schoolClasses={schoolClasses}
              onAddAttendance={handleAddAttendance}
              onBatchAddAttendance={handleBatchAddAttendance}
              onDeleteRecord={handleDeleteRecord}
              onOpenSubjectRecap={
                canAccessTab('rekap_mapel') ? () => setCurrentTab('rekap_mapel') : undefined
              }
            />
          )}

          {effectiveTab === 'rekap_mapel' && canAccessTab('rekap_mapel') && (
            currentUser.role === 'siswa' ? (
              <StudentSubjectRecapView
                student={students.find((s) => s.id === currentUser.studentId) || null}
                subjectRecords={subjectAttendanceRecords}
                teachers={teachers}
                examSubjects={examSubjects}
                schoolClasses={schoolClasses}
                remedialRecords={remedialRecords}
                remedialConfig={remedialConfig}
              />
            ) : (
              <MonthlyRecapMatrix
                students={students}
                records={subjectAttendanceRecords}
                categories={assignedSubjectCategories}
                letterhead={letterhead}
                onUpdateLetterhead={handleUpdateLetterhead}
                userRole={currentUser.role}
                subjectMode
                subjectOwnerName={currentTeacher?.name || currentUser.name}
                assignedSubjectNames={assignedTeacherSubjects}
                examSubjects={examSubjects}
                schoolClasses={schoolClasses}
              />
            )
          )}

          {effectiveTab === 'remedial' && canAccessTab('remedial') && (
            currentUser.role === 'siswa' ? (
              <StudentRemedialView
                student={students.find((s) => s.id === currentUser.studentId) || null}
                records={remedialRecords}
                config={remedialConfig}
                examSubjects={examSubjects}
                schoolClasses={schoolClasses}
                teachers={teachers}
              />
            ) : (
              <RemedialView
                currentUser={currentUser}
                assignedSubjects={assignedTeacherSubjects}
                examSubjects={examSubjects}
                teachers={teachers}
                students={students}
                schoolClasses={schoolClasses}
                records={remedialRecords}
                config={remedialConfig}
                isSuperAdmin={isSuperAdmin}
                onSaveRecord={handleSaveRemedialRecord}
                onBatchSaveRecords={handleBatchSaveRemedialRecords}
                onDeleteRecord={handleDeleteRemedialRecord}
                onDeleteRecordsBulk={handleDeleteRemedialRecordsBulk}
                onSaveConfig={handleSaveRemedialConfig}
              />
            )
          )}

          {(effectiveTab === 'pengaturan_ujian' ||
            effectiveTab === 'ujian' ||
            effectiveTab === 'ujian_soal' ||
            effectiveTab === 'ujian_pantau' ||
            effectiveTab === 'ujian_rekap') &&
            canAccessTab(effectiveTab) && (
              <ExamPortalView
                activeSection={
                  effectiveTab as
                    | 'pengaturan_ujian'
                    | 'ujian'
                    | 'ujian_soal'
                    | 'ujian_pantau'
                    | 'ujian_rekap'
                }
                currentUser={currentUser}
                users={users}
                teachers={teachers}
                examSubjects={examSubjects}
                studentAccounts={studentAccounts}
                questions={examQuestions}
                exams={exams}
                attempts={examAttempts}
                students={students}
                availableClasses={availableClasses}
                schoolClasses={schoolClasses}
                letterhead={letterhead}
                studentPortalConfig={studentPortalConfig}
                onSaveExamSubject={handleSaveExamSubject}
                onDeleteExamSubject={handleDeleteExamSubject}
                onSaveQuestion={handleSaveExamQuestion}
                onBatchSaveQuestions={handleBatchSaveExamQuestions}
                onDeleteQuestion={handleDeleteExamQuestion}
                onSaveExam={handleSaveExam}
                onDeleteExam={handleDeleteExam}
                onSaveAttempt={handleSaveExamAttempt}
                onDeleteAttempt={handleDeleteExamAttempt}
                onUpdateUser={handleUpdateUser}
                onSaveStudentPortalConfig={handleSaveStudentPortalConfig}
                onStudentActivityChange={handleStudentExamActivity}
              />
            )}

          {effectiveTab === 'ujian_remedial' && canAccessTab('ujian_remedial') && (
            currentUser.role === 'siswa' ? (
              <StudentExamRunner
                currentUser={currentUser}
                student={students.find((s) => s.id === currentUser.studentId) || null}
                exams={exams.filter((e) => e.examCategory === 'remedial')}
                examSubjects={examSubjects}
                schoolClasses={schoolClasses}
                questions={examQuestions}
                attempts={examAttempts}
                examCategory="remedial"
                onSaveAttempt={handleSaveExamAttempt}
                onActivityChange={handleStudentExamActivity}
              />
            ) : (
              <RemedialExamView
                currentUser={currentUser}
                teachers={teachers}
                examSubjects={examSubjects}
                schoolClasses={schoolClasses}
                studentPortalConfig={studentPortalConfig}
                questions={examQuestions}
                exams={exams}
                attempts={examAttempts}
                students={students}
                availableClasses={availableClasses}
                letterhead={letterhead}
                remedialRecords={remedialRecords}
                remedialConfig={remedialConfig}
                onSaveQuestion={handleSaveExamQuestion}
                onBatchSaveQuestions={handleBatchSaveExamQuestions}
                onDeleteQuestion={handleDeleteExamQuestion}
                onSaveExam={handleSaveExam}
                onDeleteExam={handleDeleteExam}
                onSaveAttempt={handleSaveExamAttempt}
                onDeleteAttempt={handleDeleteExamAttempt}
                onSaveStudentPortalConfig={handleSaveStudentPortalConfig}
              />
            )
          )}

          {effectiveTab === 'dashboard' && canAccessTab('dashboard') && (
            <DashboardView
              students={students}
              categories={categories}
              attendanceRecords={academicRecords}
              announcements={announcements}
              currentUser={currentUser}
              onNavigate={(tab) => setCurrentTab(tab)}
              onQuickScan={() => setCurrentTab('scanner')}
              onManualAttendance={() => isSuperAdmin && setIsManualModalOpen(true)}
              onOpenAbsentInput={(cls) => {
                if (!canAccessTab('izin_sakit_alpa')) return;
                setAbsentClassFilter(cls || 'all');
                setCurrentTab('izin_sakit_alpa');
              }}
              onQuickMarkAbsent={handleQuickMarkAbsent}
              onSyncApi={() => isSuperAdmin && setCurrentTab('sync')}
              onSendWhatsApp={handleSendSingleWhatsApp}
              onSelectClassFilter={(cls) => {
                setSelectedClassFilter(cls);
                setCurrentTab('presensi');
              }}
            />
          )}

          {effectiveTab === 'walas' && canAccessTab('walas') && (
            <WalasView
              currentUser={currentUser}
              students={students}
              categories={categories}
              attendanceRecords={academicRecords}
              schoolClasses={schoolClasses}
              semesterRanks={canAccessTab('ranking_semester') ? semesterRanks : undefined}
              onSaveSemesterRank={
                canAccessTab('ranking_semester') ? handleSaveSemesterRank : undefined
              }
              onBatchSaveSemesterRanks={
                canAccessTab('ranking_semester') ? handleBatchSaveSemesterRanks : undefined
              }
              onDeleteSemesterRank={
                canAccessTab('ranking_semester') ? handleDeleteSemesterRank : undefined
              }
              onAddAttendance={handleAddAttendance}
              onSendWhatsApp={handleSendSingleWhatsApp}
              onNavigateRekap={
                canAccessTab('rekap') ? () => setCurrentTab('rekap') : undefined
              }
            />
          )}

          {effectiveTab === 'scanner' && canAccessTab('scanner') && (
            <QrScannerView
              students={students}
              categories={categories.filter((c) => c.isActive)}
              attendanceRecords={academicRecords}
              onAddAttendance={handleAddAttendance}
              currentUserRole={currentUser.name}
            />
          )}

          {effectiveTab === 'presensi' && canAccessTab('presensi') && (
            <AttendanceTable
              records={academicRecords}
              students={students}
              categories={categories}
              currentUserId={currentUser.name}
              userRole={currentUser.role}
              initialClassFilter={selectedClassFilter}
              onAddRecord={handleAddAttendance}
              onBulkImportRecords={isSuperAdmin ? handleBulkImportAttendance : undefined}
              onUpdateStatus={handleUpdateStatus}
              onDeleteRecord={handleDeleteRecord}
              onDeleteRecordsBulk={isSuperAdmin ? handleDeleteRecordsBulk : undefined}
              onSendWhatsApp={handleSendSingleWhatsApp}
              onClearAttendance={isSuperAdmin ? handleClearAllAttendance : undefined}
              onOpenAbsentInput={
                canAccessTab('izin_sakit_alpa')
                  ? () => {
                      setAbsentClassFilter(selectedClassFilter || 'all');
                      setCurrentTab('izin_sakit_alpa');
                    }
                  : undefined
              }
            />
          )}

          {effectiveTab === 'organisasi' && canAccessTab('organisasi') && (
            <OrganizationAttendanceView
              organizations={organizations}
              students={students}
              attendanceRecords={attendanceRecords}
              currentUserName={currentUser.name}
              isSuperAdmin={isSuperAdmin}
              onSaveOrganization={handleSaveOrganization}
              onDeleteOrganization={handleDeleteOrganization}
              onAddAttendance={handleAddAttendance}
              onBatchAddAttendance={handleBatchAddAttendance}
              onDeleteAttendanceRecord={isSuperAdmin ? handleDeleteRecord : undefined}
            />
          )}

          {effectiveTab === 'izin_sakit_alpa' && canAccessTab('izin_sakit_alpa') && (
            <AbsentInputView
              students={students}
              categories={categories}
              attendanceRecords={academicRecords}
              currentUserId={currentUser.name}
              initialClassFilter={absentClassFilter}
              onAddRecord={handleAddAttendance}
              onBatchAddRecords={handleBatchAddAttendance}
              onUpdateStatus={handleUpdateStatus}
              onDeleteRecord={handleDeleteRecord}
              onSendWhatsApp={handleSendSingleWhatsApp}
            />
          )}

          {effectiveTab === 'rekap' && canAccessTab('rekap') && (
            <MonthlyRecapMatrix
              students={students}
              records={academicRecords}
              categories={categories}
              letterhead={letterhead}
              onUpdateLetterhead={handleUpdateLetterhead}
              userRole={currentUser.role}
              lockedClassId={currentUser.role === 'walas' ? currentUser.assignedClassId : undefined}
            />
          )}

          {effectiveTab === 'pengumuman' && canAccessTab('pengumuman') && (
            <AnnouncementsView
              announcements={announcements}
              currentUser={currentUser}
              availableClasses={availableClasses}
              onSaveAnnouncement={handleSaveAnnouncement}
              onDeleteAnnouncement={handleDeleteAnnouncement}
            />
          )}

          {effectiveTab === 'database' && canAccessTab('database') && (
            <DatabaseManagerView
              students={students}
              attendanceRecords={academicRecords}
              categories={categories}
              users={users}
              uploads={uploads}
              currentUser={currentUser}
              onBulkImportStudents={handleBulkImportStudents}
              onBulkImportAttendance={handleBulkImportAttendance}
              onCreateSharedNote={handleCreateSharedNote}
              onDeleteUploadBatch={handleDeleteUploadBatch}
              schoolName={letterhead.schoolName}
              backupData={backupDataBundle}
              remedialDefaultKkm={remedialConfig.defaultPassingGrade}
              gsheetsConfig={gsheetsConfig}
              onUpdateGsheetsConfig={(next) => {
                setGsheetsConfig(next);
                saveGoogleSheetsConfig(next);
                FirestoreService.saveGsheetsConfig(next).catch(console.warn);
              }}
              onRestoreBackup={handleRestoreBackupPayload}
              onPruneWebcamSnapshots={handlePruneWebcamSnapshots}
              onRefreshPermanentData={handleRefreshPermanentData}
            />
          )}

          {isSuperAdmin && effectiveTab === 'siswa' && (
            <StudentList
              students={students}
              availableClasses={availableClasses}
              schoolClasses={schoolClasses}
              users={users}
              letterhead={letterhead}
              attendanceRecords={academicRecords}
              studentAccounts={studentAccounts}
              examAttempts={examAttempts}
              exams={exams}
              studentMonitoringEnabled={studentMonitoringEnabled}
              activityRecordingEnabled={activityRecordingEnabled}
              onToggleStudentMonitoring={handleToggleStudentMonitoring}
              onAddStudent={handleAddStudent}
              onUpdateStudent={handleUpdateStudent}
              onBulkUpdateStudents={handleBulkUpdateStudents}
              onChangeClassWalas={handleChangeClassWalas}
              onDeleteStudent={handleDeleteStudent}
              onDeleteStudentsBulk={handleDeleteStudentsBulk}
              onGraduateStudents={handleGraduateStudents}
              onBulkImport={handleBulkImportStudents}
              userRole={currentUser.role}
            />
          )}

          {isSuperAdmin && effectiveTab === 'guru' && (
            <TeacherManagerView
              teachers={teachers}
              teacherAccounts={teacherAccounts}
              portalConfig={teacherPortalConfig}
              availableClasses={availableClasses}
              examSubjects={examSubjects}
              letterhead={letterhead}
              isSuperAdmin={isSuperAdmin}
              onAddTeacher={handleAddTeacher}
              onUpdateTeacher={handleUpdateTeacher}
              onBulkUpdateTeachers={handleBulkUpdateTeachers}
              onDeleteTeacher={handleDeleteTeacher}
              onDeleteTeachersBulk={handleDeleteTeachersBulk}
              onBulkImportTeachers={handleBulkImportTeachers}
              onSaveTeacherAccount={handleSaveTeacherAccount}
              onSaveTeacherPortalConfig={handleSaveTeacherPortalConfig}
            />
          )}

          {effectiveTab === 'kelas' && canAccessTab('kelas') && (
            <ClassManagerView
              schoolClasses={schoolClasses}
              students={students}
              users={users}
              onSaveClass={handleSaveSchoolClass}
              onDeleteClass={handleDeleteSchoolClass}
              onChangeClassWalas={handleChangeClassWalas}
              onGraduateStudents={handleGraduateStudents}
              onPromoteStudentsToClass={handlePromoteStudentsToClass}
            />
          )}

          {effectiveTab === 'mata_pelajaran' && canAccessTab('mata_pelajaran') && (
            <SubjectManagerView
              examSubjects={examSubjects}
              teachers={teachers}
              users={users}
              availableClasses={availableClasses}
              schoolClasses={schoolClasses}
              currentUser={currentUser}
              onSaveSubject={handleSaveExamSubject}
              onDeleteSubject={handleDeleteExamSubject}
            />
          )}

          {effectiveTab === 'kategori' && canAccessTab('kategori') && (
            <CategoryManager
              categories={categories}
              onAddCategory={handleAddCategory}
              onUpdateCategory={handleUpdateCategory}
              onDeleteCategory={handleDeleteCategory}
              userRole={currentUser.role}
            />
          )}

          {effectiveTab === 'notifikasi' && canAccessTab('notifikasi') && (
            <ParentNotificationCenter
              students={students}
              records={academicRecords}
              categories={categories}
              notifications={notifications}
              onSendBatchNotification={handleSendBatchWhatsApp}
              onSendSingleNotification={handleSendSingleWhatsApp}
            />
          )}

          {effectiveTab === 'student_admin' && canAccessTab('student_admin') && (
            <StudentAccountManagerView
              students={students}
              studentAccounts={studentAccounts}
              portalConfig={studentPortalConfig}
              isSuperAdmin={isSuperAdmin}
              onSaveStudentAccount={handleSaveStudentAccount}
              onSavePortalConfig={handleSaveStudentPortalConfig}
              onUpdateStudent={handleUpdateStudent}
            />
          )}

          {effectiveTab === 'student_announcements' && canAccessTab('student_announcements') && (
            <StudentAnnouncementManagerView
              students={students}
              portalConfig={studentPortalConfig}
              personalAnnouncements={studentPersonalAnnouncements}
              currentUserName={currentUser.name}
              onSavePortalConfig={handleSaveStudentPortalConfig}
              onSavePersonalAnnouncement={handleSavePersonalAnnouncement}
              onBatchSavePersonalAnnouncements={handleBatchSavePersonalAnnouncements}
              onDeletePersonalAnnouncement={handleDeletePersonalAnnouncement}
            />
          )}

          {isSuperAdmin && effectiveTab === 'sync' && (
            <ApiConfigView
              config={apiConfig}
              logs={syncLogs}
              students={students}
              attendance={academicRecords}
              onSaveConfig={(cfg) => setApiConfig(cfg)}
              onSyncComplete={(cfg) => {
                setApiConfig(cfg);
                setSyncLogs(StorageService.getSyncLogs());
              }}
            />
          )}

          {isSuperAdmin && effectiveTab === 'akses' && (
            <UserManagement
              users={users}
              students={students}
              teachers={teachers}
              availableClasses={availableClasses}
              attendanceRecords={academicRecords}
              currentUser={currentUser}
              presenceAlerts={monitoredPresenceAlerts}
              proctorSoundEnabled={proctorSoundEnabled}
              adminNotificationsEnabled={adminNotificationsEnabled}
              activityRecordingEnabled={activityRecordingEnabled}
              onToggleProctorSound={handleToggleProctorSound}
              onToggleAdminNotifications={handleToggleAdminNotifications}
              onToggleActivityRecording={handleToggleActivityRecording}
              onMarkAlertsRead={handleMarkAlertsRead}
              onClearAlerts={handleClearAlerts}
              onAddUser={handleAddUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onApproveTeacherAdmin={handleApproveTeacherAdmin}
              onDeleteStudentsByClass={handleDeleteStudentsByClass}
              onClearAllStudents={handleClearAllStudents}
              onResetSystemData={handleResetSystemData}
              onClearAttendance={handleClearAllAttendance}
              menuOrder={menuOrderConfig.menuOrder}
              onSaveMenuOrder={isSuperAdmin ? handleSaveMenuOrder : undefined}
            />
          )}
        </main>
      </div>

      {/* Manual Attendance Modal (Super Admin only) */}
      {isSuperAdmin && isManualModalOpen && (
        <ManualAttendanceModal
          students={students}
          categories={categories.filter((c) => c.isActive)}
          currentUserId={currentUser.name}
          onSaveRecord={handleAddAttendance}
          onClose={() => setIsManualModalOpen(false)}
        />
      )}
    </div>
  );
}
