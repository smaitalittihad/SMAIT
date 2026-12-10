export const FIRESTORE_DAILY_LIMITS = {
  READ_UNITS: 50_000,
  WRITE_UNITS: 40_000,
  REALTIME_UNITS: 50_000,
  STORAGE_KB: 1_048_576, // 1 GiB
} as const;

const STORAGE_KEY = 'alittihad_firestore_quota_stats_v1';

export interface FirestoreDailyQuotaStats {
  pacificDate: string;
  readUnits: number;
  writeUnits: number;
  realtimeUnits: number;
  readOps: number;
  writeOps: number;
  realtimeEvents: number;
  bytesRead: number;
  bytesWritten: number;
  quotaExceededOnServer: boolean;
  quotaExceededAt?: string;
  lastQuotaPath?: string;
  lastUpdatedAt: string;
}

export function getPacificQuotaDateKey(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().split('T')[0];
  }
}

export function getPacificResetCountdown(now: Date = new Date()): {
  hoursLeft: number;
  minutesLeft: number;
  resetLabelWib: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0') % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    const minutesElapsed = hour * 60 + minute;
    const minutesRemaining = Math.max(1, 24 * 60 - minutesElapsed);
    const hoursLeft = Math.floor(minutesRemaining / 60);
    const minutesLeft = minutesRemaining % 60;

    // Check if Pacific Daylight Time (PDT, UTC-7 -> 14:00 WIB) or PST (UTC-8 -> 15:00 WIB)
    const tzName =
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles',
        timeZoneName: 'short',
      })
        .formatToParts(now)
        .find((p) => p.type === 'timeZoneName')?.value || '';
    const resetLabelWib = tzName.includes('PDT') ? '14:00 WIB' : '15:00 WIB';
    return { hoursLeft, minutesLeft, resetLabelWib };
  } catch {
    return { hoursLeft: 0, minutesLeft: 0, resetLabelWib: '15:00 WIB' };
  }
}

function createEmptyStats(pacificDate: string): FirestoreDailyQuotaStats {
  return {
    pacificDate,
    readUnits: 0,
    writeUnits: 0,
    realtimeUnits: 0,
    readOps: 0,
    writeOps: 0,
    realtimeEvents: 0,
    bytesRead: 0,
    bytesWritten: 0,
    quotaExceededOnServer: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

function loadStats(): FirestoreDailyQuotaStats {
  const todayPacific = getPacificQuotaDateKey();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FirestoreDailyQuotaStats>;
        if (parsed.pacificDate === todayPacific) {
          return {
            ...createEmptyStats(todayPacific),
            ...parsed,
            pacificDate: todayPacific,
          };
        }
      }
    }
  } catch {
    // Ignore storage read error
  }
  return createEmptyStats(todayPacific);
}

let currentStats: FirestoreDailyQuotaStats = loadStats();
const quotaStatsListeners = new Set<(stats: FirestoreDailyQuotaStats) => void>();

function persistAndNotify(): void {
  currentStats = {
    ...currentStats,
    lastUpdatedAt: new Date().toISOString(),
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentStats));
    }
  } catch {
    // Ignore storage write error
  }
  quotaStatsListeners.forEach((cb) => {
    try {
      cb(currentStats);
    } catch {
      // Ignore subscriber error
    }
  });
}

function ensureCurrentPacificDay(): void {
  const todayPacific = getPacificQuotaDateKey();
  if (currentStats.pacificDate !== todayPacific) {
    currentStats = createEmptyStats(todayPacific);
  }
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function estimateDocumentBytes(data: unknown): number {
  if (data === undefined || data === null) return 64;
  try {
    const str = typeof data === 'string' ? data : JSON.stringify(data);
    const payloadBytes = utf8Encoder ? utf8Encoder.encode(str).length : str.length;
    return Math.max(64, payloadBytes + 64);
  } catch {
    return 256;
  }
}

export function getFirestoreQuotaStats(): FirestoreDailyQuotaStats {
  ensureCurrentPacificDay();
  return currentStats;
}

export function subscribeFirestoreQuotaStats(
  listener: (stats: FirestoreDailyQuotaStats) => void
): () => void {
  quotaStatsListeners.add(listener);
  listener(getFirestoreQuotaStats());
  return () => {
    quotaStatsListeners.delete(listener);
  };
}

export function recordFirestoreReadDocs(docsData: unknown[]): void {
  ensureCurrentPacificDay();
  if (docsData.length === 0) {
    currentStats.readUnits += 1;
    currentStats.readOps += 1;
    currentStats.bytesRead += 64;
    persistAndNotify();
    return;
  }
  let units = 0;
  let totalBytes = 0;
  for (const item of docsData) {
    const bytes = estimateDocumentBytes(item);
    totalBytes += bytes;
    units += Math.max(1, Math.ceil(bytes / 4096));
  }
  currentStats.readUnits += units;
  currentStats.readOps += docsData.length;
  currentStats.bytesRead += totalBytes;
  persistAndNotify();
}

export function recordFirestoreRealtimeChanges(docsData: unknown[], isInitialLoad: boolean): void {
  ensureCurrentPacificDay();
  if (isInitialLoad) {
    recordFirestoreReadDocs(docsData);
    return;
  }
  if (docsData.length === 0) return;
  let units = 0;
  let totalBytes = 0;
  for (const item of docsData) {
    const bytes = estimateDocumentBytes(item);
    totalBytes += bytes;
    units += Math.max(1, Math.ceil(bytes / 4096));
  }
  currentStats.realtimeUnits += units;
  currentStats.realtimeEvents += docsData.length;
  currentStats.bytesRead += totalBytes;
  persistAndNotify();
}

export function recordFirestoreWriteDocs(docsData: unknown[]): void {
  if (docsData.length === 0) return;
  ensureCurrentPacificDay();
  let units = 0;
  let totalBytes = 0;
  for (const item of docsData) {
    const bytes = estimateDocumentBytes(item);
    totalBytes += bytes;
    units += Math.max(1, Math.ceil(bytes / 1024));
  }
  currentStats.writeUnits += units;
  currentStats.writeOps += docsData.length;
  currentStats.bytesWritten += totalBytes;
  persistAndNotify();
}

export function recordFirestoreDeleteDocs(count: number = 1): void {
  if (count <= 0) return;
  ensureCurrentPacificDay();
  currentStats.writeUnits += count;
  currentStats.writeOps += count;
  currentStats.bytesWritten += count * 64;
  persistAndNotify();
}

export function markFirestoreQuotaExceededHit(path?: string | null): void {
  ensureCurrentPacificDay();
  currentStats.quotaExceededOnServer = true;
  currentStats.quotaExceededAt = new Date().toISOString();
  if (path) {
    currentStats.lastQuotaPath = path;
  }
  persistAndNotify();
}

export function resetLocalFirestoreQuotaStats(): void {
  currentStats = createEmptyStats(getPacificQuotaDateKey());
  persistAndNotify();
}
