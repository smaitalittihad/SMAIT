import { getLocalDateStr } from './dateUtils';

export const MAX_REGISTRATIONS_PER_DEVICE_PER_DAY = 3;

const DEVICE_ID_STORAGE_KEY = 'alittihad_reg_device_id';
const DEVICE_QUOTA_STORAGE_KEY = 'alittihad_device_reg_quota';
const DEVICE_ID_COOKIE = 'alittihad_reg_device_id';
const DEVICE_QUOTA_COOKIE = 'alittihad_device_reg_count';

function generateDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev-${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    }
  } catch {
    // Fallback below
  }
  return `dev-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const prefix = `${encodeURIComponent(name)}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {
    // Ignore cookie read issues
  }
  return null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  try {
    const secureFlag =
      typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(
      value
    )}; path=/; max-age=31536000; SameSite=Lax${secureFlag}`;
  } catch {
    // Ignore cookie write issues
  }
}

export function getOrCreateRegDeviceId(): string {
  let id: string | null = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      id = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage read failure
  }

  if (!id) {
    id = readCookie(DEVICE_ID_COOKIE);
  }

  if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    id = generateDeviceId();
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    }
  } catch {
    // Ignore localStorage write failure
  }
  writeCookie(DEVICE_ID_COOKIE, id);
  return id;
}

export function readLocalDailyRegistrations(today: string = getLocalDateStr()): {
  deviceId: string;
  date: string;
  count: number;
} {
  const deviceId = getOrCreateRegDeviceId();
  let storageCount = 0;
  let cookieCount = 0;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(DEVICE_QUOTA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { date?: string; count?: number };
        if (parsed?.date === today && typeof parsed.count === 'number' && parsed.count >= 0) {
          storageCount = parsed.count;
        }
      }
    }
  } catch {
    // Ignore malformed JSON
  }

  const cookieRaw = readCookie(DEVICE_QUOTA_COOKIE);
  if (cookieRaw) {
    const [cookieDate, cookieNumStr] = cookieRaw.split('|');
    const parsedNum = Number(cookieNumStr);
    if (cookieDate === today && Number.isFinite(parsedNum) && parsedNum >= 0) {
      cookieCount = parsedNum;
    }
  }

  return {
    deviceId,
    date: today,
    count: Math.max(storageCount, cookieCount),
  };
}

export function writeLocalDailyRegistrations(
  deviceId: string,
  today: string,
  count: number
): void {
  const safeCount = Math.max(0, Math.floor(count));
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        DEVICE_QUOTA_STORAGE_KEY,
        JSON.stringify({ deviceId, date: today, count: safeCount })
      );
    }
  } catch {
    // Ignore localStorage write failure
  }
  writeCookie(DEVICE_QUOTA_COOKIE, `${today}|${safeCount}`);
}
