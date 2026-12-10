import { User, UserSessionInfo } from '../types';

export const PRESENCE_STALE_MS = 45_000;

export const TAB_DISPLAY_LABELS: Record<string, string> = {
  dashboard: 'Dashboard & Monitoring',
  dashboard_siswa: 'Dashboard Siswa',
  profil_siswa: 'Edit Profil Siswa',
  dashboard_guru: 'Dashboard Guru',
  presensi_mapel: 'Presensi Mata Pelajaran',
  rekap_mapel: 'Rekap Presensi Mapel',
  remedial: 'Remedial & Pelanggaran',
  walas: 'Menu Wali Kelas',
  scanner: 'Pindai QR Code',
  presensi: 'Presensi Harian',
  organisasi: 'Absensi Organisasi (OSIS)',
  izin_sakit_alpa: 'Input Izin / Sakit / Alpa',
  rekap: 'Rekap Bulanan (PDF/XLS)',
  pengumuman: 'Pengumuman & Catatan',
  student_admin: 'Pengaturan Akun Siswa',
  student_announcements: 'Pengumuman Dashboard Siswa',
  database: 'Database & Upload Bersama',
  siswa: 'Pengelolaan Siswa',
  guru: 'Kelola Guru',
  kelas: 'Kelola Kelas & Wali Kelas',
  mata_pelajaran: 'Kelola Mata Pelajaran',
  kategori: 'Kategori & Jadwal Sesi',
  notifikasi: 'Notifikasi Orang Tua',
  ujian: 'Ujian Online & Jadwal',
  ujian_soal: 'Guru & Bank Soal',
  ujian_pantau: 'Pemantauan Ujian & Skor Live',
  ujian_rekap: 'Rekap Hasil Jawaban Ujian',
  ujian_remedial: 'Ujian Remedial',
  pengaturan_ujian: 'Pengaturan Ujian (Pusat)',
  ranking_semester: 'Cek Ranking Semester',
  sync: 'Sinkronisasi API Pusat',
  akses: 'Kontrol & Kelola Admin',
};

export function getTabDisplayLabel(tabId?: string): string {
  if (!tabId) return 'Dashboard & Monitoring';
  return TAB_DISPLAY_LABELS[tabId] || tabId;
}

export interface UserPresenceSummary {
  isOnline: boolean;
  activeSessions: UserSessionInfo[];
  activeSessionCount: number;
  isMultiLogin: boolean;
  isSplitScreen: boolean;
  currentTab?: string;
  currentTabLabel?: string;
}

export function getUserPresenceSummary(
  user: User,
  currentUserId: string,
  nowMs: number = Date.now(),
  currentSessionActiveOverride?: boolean
): UserPresenceSummary {
  const sessionMap = user.activeSessions || {};
  const sessionList = Object.values(sessionMap);

  const activeSessions = sessionList
    .filter((s) => {
      if (!s || !s.isActive) return false;
      if (!s.lastSeenAt) return true;
      const parsed = Date.parse(s.lastSeenAt);
      if (Number.isNaN(parsed)) return true;
      return nowMs - parsed <= PRESENCE_STALE_MS;
    })
    .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));

  if (sessionList.length > 0) {
    const isSelf = user.id === currentUserId;
    const isOnline =
      activeSessions.length > 0 || (isSelf && currentSessionActiveOverride === true);
    const activeSessionCount = Math.max(
      activeSessions.length,
      isSelf && currentSessionActiveOverride === true ? 1 : 0
    );
    const isMultiLogin = activeSessionCount >= 2;
    const isSplitScreen =
      activeSessions.some((s) => s.isSplitScreen === true) ||
      (isOnline && user.isSplitScreen === true);

    const latestActive = activeSessions[0];
    const currentTab = isOnline ? latestActive?.currentTab || user.currentTab : undefined;
    const currentTabLabel = isOnline
      ? latestActive?.currentTabLabel ||
        user.currentTabLabel ||
        (currentTab ? getTabDisplayLabel(currentTab) : undefined)
      : undefined;

    return {
      isOnline,
      activeSessions,
      activeSessionCount,
      isMultiLogin,
      isSplitScreen,
      currentTab,
      currentTabLabel,
    };
  }

  // Fallback for legacy user docs without activeSessions map
  const isSelf = user.id === currentUserId;
  const freshHeartbeat =
    !user.lastSeenAt ||
    Number.isNaN(Date.parse(user.lastSeenAt)) ||
    nowMs - Date.parse(user.lastSeenAt) <= PRESENCE_STALE_MS;
  const isOnline =
    (isSelf && currentSessionActiveOverride === true) ||
    (user.isOnline === true && freshHeartbeat);

  const currentTab = isOnline ? user.currentTab : undefined;
  const currentTabLabel = isOnline
    ? user.currentTabLabel || (currentTab ? getTabDisplayLabel(currentTab) : undefined)
    : undefined;

  return {
    isOnline,
    activeSessions: [],
    activeSessionCount: isOnline ? 1 : 0,
    isMultiLogin: false,
    isSplitScreen: isOnline && user.isSplitScreen === true,
    currentTab,
    currentTabLabel,
  };
}

export function detectSplitScreen(): { isSplit: boolean; screenInfo: string } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { isSplit: false, screenInfo: '' };
  }
  const innerW = window.innerWidth || 0;
  const innerH = window.innerHeight || 0;
  const outerW = window.outerWidth || innerW;
  const outerH = window.outerHeight || innerH;
  const rawAvailW = window.screen?.availWidth || window.screen?.width || innerW;
  const rawAvailH = window.screen?.availHeight || window.screen?.height || innerH;

  // iOS/iPadOS Safari keeps screen.availWidth in portrait even when rotated;
  // normalize expected screen dimensions to match current viewport orientation.
  const isLandscape = innerW > innerH;
  const expectedW = isLandscape ? Math.max(rawAvailW, rawAvailH) : Math.min(rawAvailW, rawAvailH);
  const expectedH = isLandscape ? Math.min(rawAvailW, rawAvailH) : Math.max(rawAvailW, rawAvailH);

  const screenInfo = `${innerW}x${innerH} (Layar ${expectedW}x${expectedH})`;

  if (expectedW <= 0 || expectedH <= 0) {
    return { isSplit: false, screenInfo };
  }

  const activeEl = document.activeElement as HTMLElement | null;
  const activeTag = activeEl?.tagName;
  const isTypingInInput =
    activeTag === 'INPUT' ||
    activeTag === 'TEXTAREA' ||
    activeTag === 'SELECT' ||
    Boolean(activeEl?.isContentEditable);
  const vvHeight = window.visualViewport?.height;
  const isVirtualKeyboardOpen =
    isTypingInInput || (typeof vvHeight === 'number' && innerH > 0 && vvHeight < innerH * 0.78);

  // Desktop / large tablet split-screen check
  if (expectedW >= 900) {
    const narrowWindow = outerW < expectedW * 0.82 || innerW < expectedW * 0.8;
    const shortWindow =
      !isVirtualKeyboardOpen && (outerH < expectedH * 0.72 || innerH < expectedH * 0.65);
    return { isSplit: narrowWindow || shortWindow, screenInfo };
  }

  // Phone / smaller tablet split-screen or floating window check (ignore virtual keyboard shrink)
  const horizontalSplit = innerW < expectedW * 0.82;
  const verticalSplit = !isVirtualKeyboardOpen && innerH < expectedH * 0.68;
  return { isSplit: horizontalSplit || verticalSplit, screenInfo };
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent || '';
  const isIpad =
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isAndroidTablet = isAndroid && !/Mobile/i.test(ua);
  const os = isIpad
    ? 'Tablet iPad'
    : /iPhone|iPod/i.test(ua)
    ? 'HP iPhone'
    : isAndroidTablet
    ? 'Tablet Android'
    : isAndroid
    ? 'HP Android'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Perangkat';
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /SamsungBrowser/i.test(ua)
    ? 'Samsung Browser'
    : /CriOS|Chrome/i.test(ua)
    ? 'Chrome'
    : /FxiOS|Firefox/i.test(ua)
    ? 'Firefox'
    : /Safari/i.test(ua)
    ? 'Safari'
    : 'Browser';
  return `${browser} · ${os}`;
}
