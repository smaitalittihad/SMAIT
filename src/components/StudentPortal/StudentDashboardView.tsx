import React, { useState, useMemo } from 'react';
import {
  AttendanceRecord,
  AttendanceCategory,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  SemesterRankRecord,
  Student,
  StudentAccountRecord,
  StudentPersonalAnnouncement,
  StudentPortalConfig,
  User,
} from '../../types';
import {
  MONTH_NAMES_ID,
  computeStudentMonthMatrix,
  parseYmd,
} from '../../services/exportService';
import { extractGradeLevel } from '../Ranking/SemesterRankingView';
import { getUserAllowedMenus } from '../../utils/permissions';
import { hasUploadedPhoto } from '../../utils/imageUtils';
import {
  groupStudentRemedialBySubject,
  hasRemedialViolation,
} from '../../utils/remedial';
import {
  GraduationCap,
  Megaphone,
  Sparkles,
  UserCog,
  AlertCircle,
  Calendar,
  Trophy,
  BookMarked,
  ClipboardList,
  AlertTriangle,
} from 'lucide-react';

interface StudentDashboardViewProps {
  currentUser: User;
  student: Student | null;
  studentAccount?: StudentAccountRecord;
  attendanceRecords: AttendanceRecord[];
  categories: AttendanceCategory[];
  portalConfig: StudentPortalConfig;
  personalAnnouncement?: StudentPersonalAnnouncement | null;
  semesterRanks?: SemesterRankRecord[];
  schoolClasses?: SchoolClass[];
  remedialRecords?: RemedialRecord[];
  remedialConfig?: RemedialConfig;
  activeRemedialExamsCount?: number;
  onOpenExam?: () => void;
  onOpenRemedialExam?: () => void;
  onOpenRanking?: () => void;
  onOpenSubjectRecap?: () => void;
  onOpenProfile?: () => void;
  onOpenRemedial?: () => void;
}

export function StudentDashboardView({
  currentUser,
  student,
  studentAccount,
  attendanceRecords,
  categories,
  portalConfig,
  personalAnnouncement,
  semesterRanks = [],
  schoolClasses = [],
  remedialRecords = [],
  remedialConfig = { defaultPassingGrade: 75, subjectPassingGrades: {} },
  activeRemedialExamsCount = 0,
  onOpenExam,
  onOpenRemedialExam,
  onOpenRanking,
  onOpenSubjectRecap,
  onOpenProfile,
  onOpenRemedial,
}: StudentDashboardViewProps) {
  const now = new Date();
  const allowedMenus = useMemo(
    () => getUserAllowedMenus(currentUser, portalConfig, studentAccount),
    [currentUser, portalConfig, studentAccount]
  );
  const canOpenExam = allowedMenus.has('ujian') && Boolean(onOpenExam);
  const canOpenRemedialExam = allowedMenus.has('ujian_remedial') && Boolean(onOpenRemedialExam);
  const canOpenRanking = allowedMenus.has('ranking_semester');
  const canOpenSubjectRecap = allowedMenus.has('rekap_mapel') && Boolean(onOpenSubjectRecap);
  const canOpenProfile = allowedMenus.has('profil_siswa') && Boolean(onOpenProfile);
  const canOpenRemedial = allowedMenus.has('remedial') && Boolean(onOpenRemedial);

  const myRemedialGroups = useMemo(
    () => groupStudentRemedialBySubject(remedialRecords, student, remedialConfig),
    [remedialRecords, student, remedialConfig]
  );
  const totalRemedialNeeded = useMemo(
    () => myRemedialGroups.reduce((acc, g) => acc + g.remedialCount, 0),
    [myRemedialGroups]
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // STRICT PRIVACY: filter records exclusively for this student ID
  const myRecords = useMemo(() => {
    const targetId = student?.id || currentUser.studentId;
    if (!targetId) return [];
    return attendanceRecords.filter((r) => r.studentId === targetId);
  }, [attendanceRecords, student?.id, currentUser.studentId]);

  const myFilteredRecords = useMemo(() => {
    return myRecords.filter((r) => {
      const ymd = parseYmd(r.date);
      if (!ymd) return false;
      if (ymd.year !== selectedYear || ymd.month !== selectedMonth) return false;
      if (selectedCategory !== 'all' && r.categoryId !== selectedCategory) return false;
      return true;
    });
  }, [myRecords, selectedYear, selectedMonth, selectedCategory]);

  const monthComputation = useMemo(() => {
    if (!student) return null;
    const [comp] = computeStudentMonthMatrix(
      [student],
      myRecords,
      selectedYear,
      selectedMonth,
      selectedCategory
    );
    return comp || null;
  }, [student, myRecords, selectedYear, selectedMonth, selectedCategory]);

  if (!student) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
        <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Data Siswa Tidak Ditemukan</h2>
        <p className="text-xs text-slate-500">
          Akun Anda tidak terhubung ke data siswa aktif. Silakan hubungi admin sekolah.
        </p>
      </div>
    );
  }

  const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
  const hasGlobalAnnouncement = Boolean(
    portalConfig.globalAnnouncementContent && portalConfig.globalAnnouncementContent.trim()
  );
  const hasPersonalAnnouncement = Boolean(
    personalAnnouncement && personalAnnouncement.content.trim()
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950 text-white p-6 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className={`w-14 h-14 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 ${
              hasUploadedPhoto(student.photoUrl)
                ? 'bg-white/15 border border-white/25'
                : 'bg-white/10 border border-dashed border-white/30'
            }`}
          >
            {hasUploadedPhoto(student.photoUrl) ? (
              <img
                src={student.photoUrl}
                alt={student.name}
                className="w-full h-full object-cover"
              />
            ) : null}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
                Dashboard Siswa
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/15 text-emerald-100 text-[11px] font-bold">
                Kelas {student.classId}
              </span>
            </div>
            <h2 className="text-xl font-black mt-1">{student.name}</h2>
            <p className="text-xs text-emerald-200 font-mono">
              NIS: {student.nis} · NISN: {student.nisn || '-'} · Wali: {student.parentName}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
          {canOpenProfile && onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              <UserCog className="w-4 h-4 text-emerald-300" />
              <span>Edit Profil</span>
            </button>
          )}
          {canOpenSubjectRecap && onOpenSubjectRecap && (
            <button
              type="button"
              onClick={onOpenSubjectRecap}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              <BookMarked className="w-4 h-4 text-emerald-300" />
              <span>Rekap Mapel</span>
            </button>
          )}
          {canOpenRanking && onOpenRanking && (
            <button
              type="button"
              onClick={onOpenRanking}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              <Trophy className="w-4 h-4 text-amber-300" />
              <span>Cek Ranking Semester</span>
            </button>
          )}
          {canOpenRemedial && onOpenRemedial && (
            <button
              type="button"
              onClick={onOpenRemedial}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              <ClipboardList className="w-4 h-4 text-rose-300" />
              <span>Data Remedial</span>
              {totalRemedialNeeded > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                  {totalRemedialNeeded}
                </span>
              )}
            </button>
          )}
          {canOpenExam && onOpenExam && (
            <button
              type="button"
              onClick={onOpenExam}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              Buka Ujian Online
            </button>
          )}
          {canOpenRemedialExam && onOpenRemedialExam && (
            <button
              type="button"
              onClick={onOpenRemedialExam}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition cursor-pointer shrink-0"
            >
              <span>Buka Ujian Remedial</span>
              {activeRemedialExamsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-white text-rose-700 text-[10px] font-extrabold tabular-nums">
                  {activeRemedialExamsCount}
                </span>
              )}
            </button>
          )}
          <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-2.5 text-xs space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-200 font-semibold">
              <GraduationCap className="w-4 h-4 text-amber-300" />
              <span>Akses Data Pribadi Terkunci</span>
            </div>
            <p className="text-[11px] text-emerald-100/80">
              Anda hanya dapat melihat riwayat presensi &amp; informasi milik Anda sendiri.
            </p>
          </div>
        </div>
      </div>

      {/* Semester Ranking Quick Card (Large Numeral or Belum) - hidden if ranking_semester is disabled */}
      {canOpenRanking && (() => {
        const myRanks = semesterRanks
          .filter((r) => r.studentId === student.id)
          .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        const latestRank = myRanks[0] || null;
        const level = extractGradeLevel(student.classId, schoolClasses);

        return (
          <div className="bg-white p-5 rounded-2xl border border-emerald-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 uppercase tracking-wider">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span>Peringkat Ujian Semester</span>
              </div>
              <p className="text-xs text-slate-600">
                {latestRank
                  ? `Periode Semester ${latestRank.semester} · TA ${latestRank.academicYear}`
                  : `Kelas ${student.classId} · Angkatan ${level}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="px-5 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center min-w-[130px]">
                <p className="text-[10px] font-extrabold uppercase text-emerald-700">
                  Ranking Kelas
                </p>
                {latestRank?.rankKelas ? (
                  <p className="text-4xl font-black text-emerald-900 tabular-nums leading-tight">
                    #{latestRank.rankKelas}
                  </p>
                ) : (
                  <p className="text-xl font-black text-amber-700 uppercase mt-1">Belum</p>
                )}
              </div>

              <div className="px-5 py-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-center min-w-[130px]">
                <p className="text-[10px] font-extrabold uppercase text-indigo-700">
                  Ranking Angkatan
                </p>
                {latestRank?.rankAngkatan ? (
                  <p className="text-4xl font-black text-indigo-950 tabular-nums leading-tight">
                    #{latestRank.rankAngkatan}
                  </p>
                ) : (
                  <p className="text-xl font-black text-amber-700 uppercase mt-1">Belum</p>
                )}
              </div>

              {onOpenRanking && (
                <button
                  type="button"
                  onClick={onOpenRanking}
                  className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  Lihat Detail Ranking
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Per-Subject Remedial & Violations Quick Card */}
      {allowedMenus.has('remedial') && myRemedialGroups.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                <ClipboardList className="w-4 h-4 text-rose-600" />
                <span>Data Remedial &amp; Pelanggaran Per Mata Pelajaran</span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan nilai dan catatan pelanggaran terbaru per mata pelajaran yang sudah diinput guru.
              </p>
            </div>
            {onOpenRemedial && (
              <button
                type="button"
                onClick={onOpenRemedial}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                Lihat Detail Per Mapel
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {myRemedialGroups.map((group) => {
              const latest = group.records[0];
              const isRemedial = group.remedialCount > 0;
              const hasViol = latest ? hasRemedialViolation(latest.violation) : false;
              return (
                <div
                  key={group.subjectKey}
                  className={`p-3.5 rounded-xl border ${
                    isRemedial
                      ? 'bg-rose-50/60 border-rose-200'
                      : 'bg-emerald-50/50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {group.subjectName}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        Batas Lulus: <span className="font-mono font-bold">{group.passingGrade}</span>
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                        isRemedial
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isRemedial ? 'Remedial' : 'Lulus'}
                    </span>
                  </div>
                  {latest && (
                    <div className="mt-2.5 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        Nilai:{' '}
                        <span
                          className={`font-mono font-black tabular-nums ${
                            latest.score >= group.passingGrade
                              ? 'text-emerald-700'
                              : 'text-rose-600'
                          }`}
                        >
                          {latest.score}
                        </span>
                      </span>
                      {hasViol ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-medium truncate">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{latest.violation}</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Tanpa pelanggaran</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Announcements Strip: Global + Personal */}
      {(hasGlobalAnnouncement || hasPersonalAnnouncement) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {hasGlobalAnnouncement && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-900 font-extrabold text-xs uppercase tracking-wider">
                  <Megaphone className="w-4 h-4 text-amber-600" />
                  <span>{portalConfig.globalAnnouncementTitle || 'Pengumuman Sekolah untuk Siswa'}</span>
                </div>
                {portalConfig.globalAnnouncementUpdatedAt && (
                  <span className="text-[10px] text-amber-700 font-mono">
                    {new Date(portalConfig.globalAnnouncementUpdatedAt).toLocaleDateString('id-ID')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                {portalConfig.globalAnnouncementContent}
              </p>
            </div>
          )}

          {hasPersonalAnnouncement && personalAnnouncement && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-900 font-extrabold text-xs uppercase tracking-wider">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  <span>{personalAnnouncement.title || 'Catatan / Nilai Pribadi Ananda'}</span>
                </div>
                <span className="text-[10px] text-emerald-700 font-mono">
                  Khusus {student.name}
                </span>
              </div>
              <p className="text-xs text-slate-900 font-medium whitespace-pre-line leading-relaxed">
                {personalAnnouncement.content}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Attendance Filter + Own KPIs */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-700" />
              <span>Rekap Kehadiran Pribadi ({MONTH_NAMES_ID[selectedMonth - 1]} {selectedYear})</span>
            </h3>
            <p className="text-xs text-slate-500">
              Tanggal kosong menandakan belum ada input presensi pada tanggal tersebut.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            >
              {MONTH_NAMES_ID.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            >
              {[2024, 2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            >
              <option value="all">Semua Kegiatan &amp; Sesi</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {monthComputation && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                <span className="text-[10px] font-bold uppercase text-emerald-700">Hadir (H)</span>
                <p className="text-xl font-black text-emerald-900">{monthComputation.hadir}</p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-center">
                <span className="text-[10px] font-bold uppercase text-amber-700">Terlambat (T)</span>
                <p className="text-xl font-black text-amber-900">{monthComputation.terlambat}</p>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-center">
                <span className="text-[10px] font-bold uppercase text-blue-700">Izin (I)</span>
                <p className="text-xl font-black text-blue-900">{monthComputation.izin}</p>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-center">
                <span className="text-[10px] font-bold uppercase text-purple-700">Sakit (S)</span>
                <p className="text-xl font-black text-purple-900">{monthComputation.sakit}</p>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-center">
                <span className="text-[10px] font-bold uppercase text-rose-700">Alpa (A)</span>
                <p className="text-xl font-black text-rose-900">{monthComputation.alpa}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-900 text-white text-center">
                <span className="text-[10px] font-bold uppercase text-amber-400">% Hadir</span>
                <p className="text-xl font-black">{monthComputation.percent}%</p>
              </div>
            </div>

            {/* 1-31 Daily Strip */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    {Array.from({ length: 31 }).map((_, idx) => (
                      <th key={idx + 1} className="p-1.5 min-w-[26px] border-r border-slate-200">
                        {idx + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {Array.from({ length: 31 }).map((_, idx) => {
                      const day = idx + 1;
                      const code = day <= daysInMonth ? monthComputation.dayMap[day]?.code || '' : '';
                      const cls =
                        code === 'H'
                          ? 'bg-emerald-600 text-white font-bold'
                          : code === 'T'
                          ? 'bg-amber-500 text-white font-bold'
                          : code === 'I'
                          ? 'bg-blue-600 text-white font-bold'
                          : code === 'S'
                          ? 'bg-purple-600 text-white font-bold'
                          : code === 'A'
                          ? 'bg-rose-600 text-white font-bold'
                          : 'bg-white';
                      return (
                        <td key={day} className={`p-1.5 font-mono border-r border-slate-100 ${cls}`}>
                          {code}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Attendance History Detail */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>Riwayat Presensi Bulan {MONTH_NAMES_ID[selectedMonth - 1]}</span>
            <span className="font-mono text-slate-500">{myFilteredRecords.length} Catatan</span>
          </div>
          {myFilteredRecords.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Belum ada catatan presensi pada bulan ini.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-2.5">Tanggal</th>
                    <th className="p-2.5">Waktu</th>
                    <th className="p-2.5">Sesi / Kegiatan</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {myFilteredRecords.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="p-2.5 font-mono font-semibold text-slate-800">{rec.date}</td>
                      <td className="p-2.5 font-mono text-slate-600">{rec.time} WIB</td>
                      <td className="p-2.5 font-semibold text-slate-800">{rec.categoryName}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            rec.status === 'hadir'
                              ? 'bg-emerald-100 text-emerald-800'
                              : rec.status === 'terlambat'
                              ? 'bg-amber-100 text-amber-800'
                              : rec.status === 'izin'
                              ? 'bg-blue-100 text-blue-800'
                              : rec.status === 'sakit'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-500">{rec.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
