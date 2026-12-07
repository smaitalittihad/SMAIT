import { useState, useMemo, useEffect } from 'react';
import {
  AttendanceCategory,
  AttendanceRecord,
  SharedAnnouncement,
  Student,
  User,
} from '../../types';
import { getLocalDateStr } from '../../utils/dateUtils';
import { getUserAllowedMenus } from '../../utils/permissions';
import { StatCard } from './StatCard';
import { PrayerTracker } from './PrayerTracker';
import { ClassOverview } from './ClassOverview';
import { LiveFeed } from './LiveFeed';
import {
  Users,
  CheckCircle,
  Clock,
  HeartPulse,
  AlertTriangle,
  QrCode,
  FileSpreadsheet,
  Sparkles,
  Calendar,
  UserMinus,
  Hourglass,
  CheckSquare,
  GraduationCap,
  Megaphone,
  Pin,
  SlidersHorizontal,
} from 'lucide-react';

interface DashboardViewProps {
  students: Student[];
  categories: AttendanceCategory[];
  attendanceRecords: AttendanceRecord[];
  announcements?: SharedAnnouncement[];
  currentUser: User;
  onNavigate: (tab: string) => void;
  onQuickScan: () => void;
  onManualAttendance: () => void;
  onOpenAbsentInput?: (classId?: string) => void;
  onQuickMarkAbsent?: (
    student: Student,
    status: 'izin' | 'sakit' | 'alpa',
    categoryId?: string
  ) => void;
  onSyncApi: () => void;
  onSendWhatsApp: (record: AttendanceRecord) => void;
  onSelectClassFilter?: (className: string) => void;
}

export function DashboardView({
  students,
  categories,
  attendanceRecords,
  announcements = [],
  currentUser,
  onNavigate,
  onQuickScan,
  onManualAttendance,
  onOpenAbsentInput,
  onQuickMarkAbsent,
  onSendWhatsApp,
  onSelectClassFilter,
}: DashboardViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const isWalas = currentUser.role === 'walas';
  const walasClassId = isWalas ? currentUser.assignedClassId : undefined;
  const allowedMenus = useMemo(() => getUserAllowedMenus(currentUser), [currentUser]);
  const canAbsentInput = isSuperAdmin || allowedMenus.has('izin_sakit_alpa') || isWalas;
  const canNotifications = isSuperAdmin || allowedMenus.has('notifikasi');
  const localToday = getLocalDateStr();

  // Monitoring date defaults to today (local time), auto-syncs whenever records change
  const [monitoringDate, setMonitoringDate] = useState<string>(localToday);
  // Default 'all' aggregates ALL sessions on that day so Dashboard immediately reflects today's activity!
  const [selectedSessionId, setSelectedSessionId] = useState<string>('all');

  // Keep monitoringDate updated when calendar day rolls over at midnight
  useEffect(() => {
    const interval = setInterval(() => {
      const currentLocal = getLocalDateStr();
      setMonitoringDate((prev) => (prev === localToday && prev !== currentLocal ? currentLocal : prev));
    }, 60_000);
    return () => clearInterval(interval);
  }, [localToday]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories]
  );

  const activeMonitoringCat =
    selectedSessionId === 'all'
      ? null
      : categories.find((c) => c.id === selectedSessionId) || null;

  const scopedStudents = useMemo(
    () => (walasClassId ? students.filter((s) => s.classId === walasClassId) : students),
    [students, walasClassId]
  );

  const scopedRecords = useMemo(() => {
    if (!walasClassId) return attendanceRecords;
    const ids = new Set(scopedStudents.map((s) => s.id));
    return attendanceRecords.filter((r) => r.classId === walasClassId || ids.has(r.studentId));
  }, [attendanceRecords, walasClassId, scopedStudents]);

  const activeStudents = useMemo(
    () => scopedStudents.filter((s) => s.status === 'aktif'),
    [scopedStudents]
  );
  const totalStudents = activeStudents.length;

  const dayRecords = useMemo(() => {
    return scopedRecords.filter((r) => r.date === monitoringDate);
  }, [scopedRecords, monitoringDate]);

  // Metrics for selected date & session (when 'all', tracks unique students present/late/absent on that day + total logs)
  const metrics = useMemo(() => {
    const targetRecs = activeMonitoringCat
      ? dayRecords.filter((r) => r.categoryId === activeMonitoringCat.id)
      : dayRecords;

    if (activeMonitoringCat) {
      const byStudent = new Map<string, AttendanceRecord>();
      targetRecs.forEach((r) => {
        if (!byStudent.has(r.studentId)) byStudent.set(r.studentId, r);
      });

      let hadir = 0;
      let terlambat = 0;
      let izin = 0;
      let sakit = 0;
      let alpa = 0;

      byStudent.forEach((r) => {
        if (r.status === 'hadir') hadir++;
        else if (r.status === 'terlambat') terlambat++;
        else if (r.status === 'izin') izin++;
        else if (r.status === 'sakit') sakit++;
        else if (r.status === 'alpa') alpa++;
      });

      return {
        totalLogs: targetRecs.length,
        hadirTotal: hadir + terlambat,
        hadir,
        terlambat,
        izinSakit: izin + sakit,
        alpa,
        belumAbsen: Math.max(0, totalStudents - byStudent.size),
      };
    }

    // 'all' sessions mode: aggregate across all sessions on monitoringDate
    const recordedStudentIds = new Set(targetRecs.map((r) => r.studentId));
    const hadirStudents = new Set(
      targetRecs.filter((r) => r.status === 'hadir').map((r) => r.studentId)
    );
    const lateStudents = new Set(
      targetRecs.filter((r) => r.status === 'terlambat').map((r) => r.studentId)
    );
    const enteredStudents = new Set(
      targetRecs
        .filter((r) => r.status === 'hadir' || r.status === 'terlambat')
        .map((r) => r.studentId)
    );
    const izinSakitCount = targetRecs.filter(
      (r) => r.status === 'izin' || r.status === 'sakit'
    ).length;
    const alpaCount = targetRecs.filter((r) => r.status === 'alpa').length;

    return {
      totalLogs: targetRecs.length,
      hadirTotal: enteredStudents.size,
      hadir: hadirStudents.size,
      terlambat: lateStudents.size,
      izinSakit: izinSakitCount,
      alpa: alpaCount,
      belumAbsen: Math.max(0, totalStudents - recordedStudentIds.size),
    };
  }, [activeMonitoringCat, dayRecords, totalStudents]);

  // Per-session detailed summary for ALL sessions (shows Hadir, Terlambat, Izin/Sakit/Alpa, Belum Absen on monitoringDate)
  const perSessionSummary = useMemo(() => {
    const list = categories.length > 0 ? activeCategories : categories;
    return list.map((cat) => {
      const catRecs = dayRecords.filter((r) => r.categoryId === cat.id);
      const uniqueIds = new Set(catRecs.map((r) => r.studentId));
      const tepatWaktuCount = catRecs.filter((r) => r.status === 'hadir').length;
      const terlambatCount = catRecs.filter((r) => r.status === 'terlambat').length;
      const masukTotal = tepatWaktuCount + terlambatCount;
      const absentMarkedCount = catRecs.filter(
        (r) => r.status === 'izin' || r.status === 'sakit' || r.status === 'alpa'
      ).length;
      const belumAbsenCount = Math.max(0, totalStudents - uniqueIds.size);
      return {
        category: cat,
        tepatWaktuCount,
        terlambatCount,
        masukTotal,
        absentMarkedCount,
        belumAbsenCount,
        percent: totalStudents > 0 ? Math.round((uniqueIds.size / totalStudents) * 100) : 0,
      };
    });
  }, [activeCategories, categories, dayRecords, totalStudents]);

  const formattedMonitoringDate = useMemo(() => {
    const [y, m, d] = monitoringDate.split('-').map(Number);
    if (!y || !m || !d) return monitoringDate;
    return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [monitoringDate]);

  const classCount = useMemo(
    () => new Set(activeStudents.map((s) => s.classId)).size,
    [activeStudents]
  );

  const pinnedAnnouncements = useMemo(() => {
    return announcements
      .filter((a) => {
        if (!a.isPinned) return false;
        if (walasClassId && a.targetClassId && a.targetClassId !== 'all' && a.targetClassId !== walasClassId) {
          return false;
        }
        return true;
      })
      .slice(0, 2);
  }, [announcements, walasClassId]);

  return (
    <div className="space-y-6">
      {/* Top Welcome & Quick Actions Bar */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950 p-6 md:p-8 text-white shadow-xl border border-emerald-700/60">
        <div className="absolute -right-10 -bottom-10 w-64 h-64 rounded-full border-[24px] border-emerald-500/10 pointer-events-none" />
        <div className="absolute right-40 top-0 w-32 h-32 rounded-full bg-amber-400/10 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-200 flex-wrap">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Portal Presensi Digital SMA IT AL ITTIHAD</span>
              {walasClassId && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-amber-200 font-bold">
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Wali Kelas: {walasClassId}</span>
                </span>
              )}
            </div>

            <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight">
              Ahlan Wa Sahlan, {currentUser.name.split(',')[0]}!
            </h1>

            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-emerald-300 font-medium">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-amber-300" />
                <span>{formattedMonitoringDate}</span>
              </div>
              <span className="text-emerald-500">·</span>
              <span className="font-mono text-amber-300 font-bold">
                {dayRecords.length} catatan presensi tercatat hari ini
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {allowedMenus.has('walas') && (
              <button
                type="button"
                onClick={() => onNavigate('walas')}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-emerald-950 font-bold text-xs sm:text-sm shadow-lg shadow-amber-400/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <GraduationCap className="w-4 h-4 text-emerald-950" />
                <span>{walasClassId ? `Menu Walas (${walasClassId})` : 'Menu Wali Kelas'}</span>
              </button>
            )}

            {allowedMenus.has('scanner') && (
              <button
                type="button"
                onClick={onQuickScan}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-emerald-950 font-bold text-xs sm:text-sm shadow-lg shadow-amber-400/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-emerald-950" />
                <span>Scan QR Code</span>
              </button>
            )}

            {allowedMenus.has('izin_sakit_alpa') && (
              <button
                type="button"
                onClick={() => (onOpenAbsentInput ? onOpenAbsentInput(walasClassId || 'all') : onNavigate('izin_sakit_alpa'))}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-semibold text-xs sm:text-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <UserMinus className="w-4 h-4 text-amber-300" />
                <span>Input Izin / Sakit / Alpa</span>
              </button>
            )}

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('pengaturan_ujian')}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-amber-300 hover:bg-amber-200 text-emerald-950 font-extrabold text-xs sm:text-sm shadow-lg shadow-amber-400/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4 text-emerald-950" />
                <span>Pengaturan Ujian</span>
              </button>
            )}

            {isSuperAdmin && (
              <button
                type="button"
                onClick={onManualAttendance}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-xs sm:text-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-emerald-300" />
                <span>Absen Manual</span>
              </button>
            )}

            {allowedMenus.has('rekap') && (
              <button
                type="button"
                onClick={() => onNavigate('rekap')}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-xs sm:text-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-amber-300" />
                <span>Rekap Bulanan</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Monitoring Rombel & Pratinjau (Tepat di bawah Kop Dashboard) */}
      <div className="w-full">
        <ClassOverview
          students={scopedStudents}
          categories={categories}
          attendanceRecords={scopedRecords}
          todayDateStr={monitoringDate}
          externalCategoryId={selectedSessionId}
          onSelectClass={(cls) => {
            if (allowedMenus.has('presensi')) {
              if (onSelectClassFilter) onSelectClassFilter(cls);
              onNavigate('presensi');
            } else if (allowedMenus.has('walas')) {
              onNavigate('walas');
            }
          }}
          onOpenAbsentInput={
            allowedMenus.has('izin_sakit_alpa')
              ? onOpenAbsentInput
              : allowedMenus.has('walas')
              ? () => onNavigate('walas')
              : undefined
          }
          onQuickMarkAbsent={canAbsentInput ? onQuickMarkAbsent : undefined}
          onSendWhatsApp={canNotifications ? onSendWhatsApp : undefined}
        />
      </div>

      {/* Pinned Shared Announcements Strip (shown when at least one announcement is pinned) */}
      {pinnedAnnouncements.length > 0 && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950 uppercase tracking-wider">
              <Megaphone className="w-4 h-4 text-amber-700" />
              <span>Pengumuman &amp; Catatan Disematkan</span>
            </div>
            {allowedMenus.has('pengumuman') && (
              <button
                type="button"
                onClick={() => onNavigate('pengumuman')}
                className="text-xs font-bold text-emerald-800 hover:underline cursor-pointer"
              >
                Buka Semua Pengumuman →
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pinnedAnnouncements.map((ann) => (
              <div
                key={ann.id}
                className="bg-white p-3 rounded-xl border border-amber-200/90 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                    <Pin className="w-3 h-3 text-emerald-700 shrink-0" />
                    <span>{ann.title}</span>
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                    {ann.authorName}
                  </span>
                </div>
                <p className="text-[11px] text-slate-700 line-clamp-2 whitespace-pre-line">
                  {ann.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Session Mandatory Monitoring Selector & Date Filter */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-emerald-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pemantauan Kehadiran Per Sesi ({monitoringDate === localToday ? 'Hari Ini' : monitoringDate})
              </h2>
              <p className="text-[11px] text-slate-500">
                Pilih tanggal atau klik kartu sesi di bawah untuk memantau siswa masuk, terlambat, dan belum absen pada sesi tersebut.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={monitoringDate}
              onChange={(e) => setMonitoringDate(e.target.value || localToday)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {monitoringDate !== localToday && (
              <button
                type="button"
                onClick={() => setMonitoringDate(localToday)}
                className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold cursor-pointer hover:bg-emerald-100"
              >
                Hari Ini
              </button>
            )}
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Semua Sesi Hari Ini ({dayRecords.length} scan)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.startTime} - {c.endTime})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {/* All Sessions Summary Card */}
          <button
            type="button"
            onClick={() => setSelectedSessionId('all')}
            className={`p-3 rounded-xl border text-left transition cursor-pointer tabular-nums ${
              selectedSessionId === 'all'
                ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500'
                : 'bg-slate-50/70 hover:bg-slate-100 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-slate-900">Semua Sesi Hari Ini</span>
              <span className="text-[10px] font-mono font-bold text-emerald-700">
                {dayRecords.length} log
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Gabungan seluruh jadwal sesi</p>
            <div className="mt-2 flex items-center justify-between text-[11px] font-mono">
              <span className="font-bold text-emerald-700">
                {dayRecords.filter((r) => r.status === 'hadir').length} Tepat Waktu
              </span>
              <span className="font-bold text-amber-700">
                {dayRecords.filter((r) => r.status === 'terlambat').length} Terlambat
              </span>
            </div>
          </button>

          {perSessionSummary.map(
            ({ category, tepatWaktuCount, terlambatCount, masukTotal, belumAbsenCount, absentMarkedCount }) => {
              const isSelected = selectedSessionId === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => setSelectedSessionId(category.id)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer tabular-nums ${
                    isSelected
                      ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500'
                      : 'bg-slate-50/70 hover:bg-slate-100 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900 truncate">
                      {category.name}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-emerald-700 shrink-0">
                      {masukTotal}/{totalStudents}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    {category.startTime} - {category.endTime} WIB
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono flex-wrap gap-1">
                    <span className="font-bold text-emerald-700">{tepatWaktuCount} Masuk</span>
                    <span className="font-bold text-amber-700">{terlambatCount} Telat</span>
                    <span className="font-semibold text-slate-500">{belumAbsenCount} Belum</span>
                  </div>
                  {absentMarkedCount > 0 && (
                    <p className="text-[10px] text-purple-700 mt-0.5 font-mono font-semibold">
                      {absentMarkedCount} Izin/Sakit/Alpa
                    </p>
                  )}
                </button>
              );
            }
          )}
        </div>
      </div>

      {/* Primary Key Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard
          title="Total Siswa Aktif"
          count={totalStudents}
          icon={<Users className="w-5 h-5" />}
          colorClass="text-emerald-700"
          bgLightClass="bg-emerald-50"
          borderClass="border-emerald-200"
          subtext={walasClassId ? `Rombel Kelas ${walasClassId}` : `Terdaftar di ${classCount} Rombel Kelas`}
          onClick={isSuperAdmin ? () => onNavigate('siswa') : allowedMenus.has('walas') ? () => onNavigate('walas') : undefined}
        />

        <StatCard
          title={`Sudah Masuk (${activeMonitoringCat?.code || 'Hari Ini'})`}
          count={metrics.hadirTotal}
          total={totalStudents}
          icon={<CheckCircle className="w-5 h-5" />}
          colorClass="text-emerald-600"
          bgLightClass="bg-emerald-50"
          borderClass="border-emerald-200"
          subtext={`${metrics.hadir} tepat waktu · ${metrics.terlambat} telat`}
          onClick={() => onNavigate(allowedMenus.has('presensi') ? 'presensi' : allowedMenus.has('walas') ? 'walas' : 'dashboard')}
        />

        <StatCard
          title={`Terlambat (${activeMonitoringCat?.code || 'Hari Ini'})`}
          count={metrics.terlambat}
          total={totalStudents}
          icon={<Clock className="w-5 h-5" />}
          colorClass="text-amber-600"
          bgLightClass="bg-amber-50"
          borderClass="border-amber-200"
          subtext="Siswa scan melewati jam mulai"
          onClick={() => onNavigate(allowedMenus.has('presensi') ? 'presensi' : allowedMenus.has('walas') ? 'walas' : 'dashboard')}
        />

        <StatCard
          title={`Belum Absen (${activeMonitoringCat?.code || 'Hari Ini'})`}
          count={metrics.belumAbsen}
          total={totalStudents}
          icon={<Hourglass className="w-5 h-5" />}
          colorClass="text-amber-700"
          bgLightClass="bg-amber-50"
          borderClass="border-amber-200"
          subtext={canAbsentInput ? 'Klik untuk input Izin/Sakit/Alpa' : 'Belum tercatat pada sesi ini'}
          onClick={() =>
            allowedMenus.has('izin_sakit_alpa')
              ? onOpenAbsentInput
                ? onOpenAbsentInput(walasClassId || 'all')
                : onNavigate('izin_sakit_alpa')
              : allowedMenus.has('walas')
              ? onNavigate('walas')
              : onNavigate('presensi')
          }
        />

        <StatCard
          title="Izin & Sakit"
          count={metrics.izinSakit}
          total={totalStudents}
          icon={<HeartPulse className="w-5 h-5" />}
          colorClass="text-purple-600"
          bgLightClass="bg-purple-50"
          borderClass="border-purple-200"
          subtext="Dengan surat / konfirmasi wali"
          onClick={() =>
            allowedMenus.has('izin_sakit_alpa')
              ? onOpenAbsentInput
                ? onOpenAbsentInput(walasClassId || 'all')
                : onNavigate('izin_sakit_alpa')
              : allowedMenus.has('walas')
              ? onNavigate('walas')
              : onNavigate('presensi')
          }
        />

        <StatCard
          title="Alpa / Tanpa Ket."
          count={metrics.alpa}
          total={totalStudents}
          icon={<AlertTriangle className="w-5 h-5" />}
          colorClass="text-rose-600"
          bgLightClass="bg-rose-50"
          borderClass="border-rose-200"
          subtext="Perlu notifikasi WA ke Wali"
          onClick={() =>
            onNavigate(
              canNotifications
                ? 'notifikasi'
                : allowedMenus.has('walas')
                ? 'walas'
                : 'presensi'
            )
          }
        />
      </div>

      {/* Prayer & Ibadah Progress Tracker (Full Width Row) */}
      <div className="w-full">
        <PrayerTracker
          students={scopedStudents}
          categories={categories}
          attendanceRecords={scopedRecords}
          todayDateStr={monitoringDate}
        />
      </div>

      {/* Live Student Check-in / Late / Belum Absen Monitor */}
      <LiveFeed
        records={scopedRecords}
        students={scopedStudents}
        categories={categories}
        selectedDateStr={monitoringDate}
        selectedSessionId={selectedSessionId}
        onSendWhatsApp={canNotifications ? onSendWhatsApp : undefined}
        onQuickMarkAbsent={canAbsentInput ? onQuickMarkAbsent : undefined}
      />
    </div>
  );
}
