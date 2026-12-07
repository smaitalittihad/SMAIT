import { useState, useMemo, useEffect } from 'react';
import {
  AttendanceCategory,
  AttendanceRecord,
  AttendanceStatus,
  SchoolClass,
  SemesterRankRecord,
  Student,
  User,
} from '../../types';
import { getLocalDateStr } from '../../utils/dateUtils';
import { getUserAllowedMenus } from '../../utils/permissions';
import { ExportService } from '../../services/exportService';
import { SemesterRankingView } from '../Ranking/SemesterRankingView';
import {
  GraduationCap,
  Users,
  CheckCircle,
  Clock,
  HeartPulse,
  HelpCircle,
  UserX,
  Hourglass,
  Search,
  Calendar,
  Send,
  FileSpreadsheet,
  ArrowLeftRight,
  AlertCircle,
  Trophy,
} from 'lucide-react';

interface WalasViewProps {
  currentUser: User;
  students: Student[];
  categories: AttendanceCategory[];
  attendanceRecords: AttendanceRecord[];
  schoolClasses?: SchoolClass[];
  semesterRanks?: SemesterRankRecord[];
  onSaveSemesterRank?: (record: SemesterRankRecord) => Promise<void>;
  onBatchSaveSemesterRanks?: (records: SemesterRankRecord[]) => Promise<void>;
  onDeleteSemesterRank?: (id: string) => Promise<void>;
  onAddAttendance: (record: Omit<AttendanceRecord, 'id'>) => void;
  onSendWhatsApp: (record: AttendanceRecord) => void;
  onNavigateRekap?: () => void;
}

export function WalasView({
  currentUser,
  students,
  categories,
  attendanceRecords,
  schoolClasses = [],
  semesterRanks = [],
  onSaveSemesterRank,
  onBatchSaveSemesterRanks,
  onDeleteSemesterRank,
  onAddAttendance,
  onSendWhatsApp,
  onNavigateRekap,
}: WalasViewProps) {
  const [walasSection, setWalasSection] = useState<'presensi' | 'ranking'>('presensi');
  const isSuperAdmin = currentUser.role === 'super_admin';
  const canAccessRanking =
    isSuperAdmin || getUserAllowedMenus(currentUser).has('ranking_semester');
  useEffect(() => {
    if (!canAccessRanking && walasSection === 'ranking') {
      setWalasSection('presensi');
    }
  }, [canAccessRanking, walasSection]);
  const localToday = getLocalDateStr();

  const classes = useMemo(
    () =>
      Array.from(
        new Set(students.filter((s) => s.status === 'aktif').map((s) => s.classId))
      ).sort(),
    [students]
  );

  // For walas role with an assigned class, strictly lock to their class; Super Admin can switch classes
  const isLockedToClass = !isSuperAdmin && Boolean(currentUser.assignedClassId);
  const [selectedClass, setSelectedClass] = useState<string>(
    currentUser.assignedClassId || classes[0] || ''
  );

  const activeClass = isLockedToClass
    ? currentUser.assignedClassId || ''
    : selectedClass && classes.includes(selectedClass)
    ? selectedClass
    : currentUser.assignedClassId || classes[0] || '';

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories]
  );
  const defaultCat =
    activeCategories.find((c) => c.code === 'PAGI') || activeCategories[0] || categories[0];

  const [selectedDate, setSelectedDate] = useState<string>(localToday);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(defaultCat?.id || 'all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterView, setFilterView] = useState<'semua' | 'hadir' | 'tidak_hadir'>('semua');
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const classStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .filter((s) => s.status === 'aktif' && s.classId === activeClass)
      .filter((s) => {
        if (!q) return true;
        return s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, activeClass, searchQuery]);

  const classAllActiveStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif' && s.classId === activeClass),
    [students, activeClass]
  );

  const targetCategory =
    selectedCategoryId === 'all'
      ? defaultCat
      : categories.find((c) => c.id === selectedCategoryId) || defaultCat;

  const classRecordsOnDate = useMemo(() => {
    const ids = new Set(classAllActiveStudents.map((s) => s.id));
    return attendanceRecords.filter(
      (r) =>
        ids.has(r.studentId) &&
        r.date === selectedDate &&
        (selectedCategoryId === 'all' || r.categoryId === selectedCategoryId)
    );
  }, [attendanceRecords, classAllActiveStudents, selectedDate, selectedCategoryId]);

  const recordByStudentId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    classRecordsOnDate.forEach((r) => {
      if (!map.has(r.studentId)) map.set(r.studentId, r);
    });
    return map;
  }, [classRecordsOnDate]);

  const stats = useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    let belum = 0;

    classAllActiveStudents.forEach((s) => {
      const rec = recordByStudentId.get(s.id);
      if (!rec) {
        belum++;
        return;
      }
      if (rec.status === 'hadir') hadir++;
      else if (rec.status === 'terlambat') terlambat++;
      else if (rec.status === 'izin') izin++;
      else if (rec.status === 'sakit') sakit++;
      else if (rec.status === 'alpa') alpa++;
    });

    const total = classAllActiveStudents.length;
    const masukTotal = hadir + terlambat;
    const pct = total > 0 ? Math.round((masukTotal / total) * 100) : 0;

    return { total, hadir, terlambat, masukTotal, izin, sakit, alpa, belum, pct };
  }, [classAllActiveStudents, recordByStudentId]);

  const displayedStudents = useMemo(() => {
    if (filterView === 'semua') return classStudents;
    return classStudents.filter((s) => {
      const rec = recordByStudentId.get(s.id);
      const isPresent = rec && (rec.status === 'hadir' || rec.status === 'terlambat');
      return filterView === 'hadir' ? Boolean(isPresent) : !isPresent;
    });
  }, [classStudents, filterView, recordByStudentId]);

  const handleMarkStatus = (student: Student, status: AttendanceStatus) => {
    if (!targetCategory) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const customNote = noteInputs[student.id]?.trim();
    const defaultNote =
      status === 'hadir'
        ? 'Dicatat Wali Kelas'
        : status === 'izin'
        ? 'Izin (Wali Kelas)'
        : status === 'sakit'
        ? 'Sakit (Wali Kelas)'
        : status === 'alpa'
        ? 'Alpa (Wali Kelas)'
        : 'Terlambat';

    onAddAttendance({
      studentId: student.id,
      studentNis: student.nis,
      studentName: student.name,
      classId: student.classId,
      categoryId: targetCategory.id,
      categoryName: targetCategory.name,
      date: selectedDate,
      time: timeStr,
      status,
      notes: customNote || defaultNote,
      method: 'manual',
      verifiedBy: `${currentUser.name} (Walas)`,
      notifiedParent: false,
    });

    setToastMsg(`Status ${student.name} diperbarui menjadi ${status.toUpperCase()}.`);
    setTimeout(() => setToastMsg(null), 3000);
  };

  if (!isSuperAdmin && !currentUser.assignedClassId) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-amber-200 shadow-sm text-center space-y-3">
        <AlertCircle className="w-10 h-10 mx-auto text-amber-500" />
        <h2 className="text-lg font-bold text-slate-900">Kelas Binaan Belum Ditentukan</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Akun Wali Kelas Anda belum dihubungkan ke kelas tertentu. Hubungi Super Admin untuk menetapkan <b>Kelas Binaan</b> pada menu Pengaturan &amp; Kelola Admin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-teal-900 to-slate-900 text-white p-6 rounded-3xl shadow-lg border border-emerald-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-bold text-amber-300">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Menu Khusus Wali Kelas (Walas)</span>
          </div>
          <h2 className="text-2xl font-extrabold mt-2">
            Monitoring &amp; Presensi Kelas {activeClass || '-'}
          </h2>
          <p className="text-xs text-emerald-200 mt-1">
            Pantau kehadiran siswa di kelas Anda secara real-time, catat izin/sakit/alpa, dan ekspor rekap kelas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isLockedToClass && classes.length > 0 && (
            <select
              value={activeClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="px-3 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold shadow-xs"
            >
              {classes.map((c) => (
                <option key={c} value={c}>
                  Kelas {c}
                </option>
              ))}
            </select>
          )}

          {onNavigateRekap && (
            <button
              type="button"
              onClick={onNavigateRekap}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-amber-300" />
              <span>Buka Rekap Bulanan</span>
            </button>
          )}

          <button
            type="button"
            disabled={classRecordsOnDate.length === 0}
            onClick={() =>
              ExportService.exportAttendanceToExcel(
                classRecordsOnDate,
                `Presensi_Walas_Kelas_${activeClass.replace(/\s+/g, '_')}`
              )
            }
            className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-emerald-950 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Ekspor Excel Kelas Ini</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher: Presensi vs Input Ranking Ujian Semester */}
      {canAccessRanking &&
        onSaveSemesterRank &&
        onBatchSaveSemesterRanks &&
        onDeleteSemesterRank && (
        <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 gap-1">
          <button
            type="button"
            onClick={() => setWalasSection('presensi')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              walasSection === 'presensi'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Monitoring &amp; Presensi Kelas</span>
          </button>
          <button
            type="button"
            onClick={() => setWalasSection('ranking')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              walasSection === 'ranking'
                ? 'bg-amber-500 text-emerald-950 shadow-xs font-black'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Input Ranking Ujian Semester</span>
          </button>
        </div>
      )}

      {canAccessRanking &&
      walasSection === 'ranking' &&
      onSaveSemesterRank &&
      onBatchSaveSemesterRanks &&
      onDeleteSemesterRank ? (
        <SemesterRankingView
          currentUser={currentUser}
          students={students}
          schoolClasses={schoolClasses}
          semesterRanks={semesterRanks}
          onSaveRank={onSaveSemesterRank}
          onBatchSaveRanks={onBatchSaveSemesterRanks}
          onDeleteRank={onDeleteSemesterRank}
          initialSubTab="input_kelas"
          embeddedInWalas
        />
      ) : (
        <>
          {toastMsg && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{toastMsg}</span>
            </div>
          )}

      {/* Class KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Siswa</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</p>
          <p className="text-[11px] text-slate-400">Kelas {activeClass}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-emerald-700 font-semibold">
            <span>Sudah Hadir</span>
            <CheckCircle className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{stats.masukTotal}</p>
          <p className="text-[11px] text-emerald-600 font-bold">{stats.pct}% kehadiran</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-amber-700 font-semibold">
            <span>Terlambat</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{stats.terlambat}</p>
          <p className="text-[11px] text-slate-400">Lewat jam mulai</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-amber-700 font-semibold">
            <span>Belum Absen</span>
            <Hourglass className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{stats.belum}</p>
          <p className="text-[11px] text-slate-400">Belum tercatat</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-purple-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-purple-700 font-semibold">
            <span>Izin &amp; Sakit</span>
            <HeartPulse className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-extrabold text-purple-700 mt-1">
            {stats.izin + stats.sakit}
          </p>
          <p className="text-[11px] text-slate-400">
            {stats.izin} Izin · {stats.sakit} Sakit
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-rose-700 font-semibold">
            <span>Alpa</span>
            <UserX className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">{stats.alpa}</p>
          <p className="text-[11px] text-slate-400">Tanpa keterangan</p>
        </div>
      </div>

      {/* Filters & View Swap */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-emerald-700" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || localToday)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            />
          </div>

          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950"
          >
            <option value="all">Semua Sesi Hari Ini</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setFilterView('semua')}
              className={`px-3 py-1 rounded-lg cursor-pointer transition ${
                filterView === 'semua'
                  ? 'bg-white text-emerald-800 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              Semua ({classAllActiveStudents.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterView('hadir')}
              className={`px-3 py-1 rounded-lg cursor-pointer transition ${
                filterView === 'hadir'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              Hadir ({stats.masukTotal})
            </button>
            <button
              type="button"
              onClick={() => setFilterView('tidak_hadir')}
              className={`px-3 py-1 rounded-lg cursor-pointer transition flex items-center gap-1 ${
                filterView === 'tidak_hadir'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>Belum / Tidak Hadir ({classAllActiveStudents.length - stats.masukTotal})</span>
            </button>
          </div>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama atau NIS siswa..."
            className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
          />
        </div>
      </div>

      {/* Student Roster Table for Walas Class */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
              <tr>
                <th className="py-3 px-4">No</th>
                <th className="py-3 px-3">Nama Siswa &amp; NIS</th>
                <th className="py-3 px-3">Status Hari Ini</th>
                <th className="py-3 px-3">Catatan / Keterangan</th>
                <th className="py-3 px-4 text-right">Ubah Status / Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    Tidak ada data siswa untuk ditampilkan pada filter ini.
                  </td>
                </tr>
              ) : (
                displayedStudents.map((student, idx) => {
                  const rec = recordByStudentId.get(student.id);
                  return (
                    <tr key={student.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">{student.name}</p>
                        <p className="text-[10px] font-mono text-slate-400">
                          NIS: {student.nis} · {student.parentName} ({student.parentPhone})
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        {rec ? (
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={`inline-block w-fit px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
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
                            <span className="text-[10px] font-mono text-slate-400">
                              {rec.time} WIB · {rec.categoryName}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                            <HelpCircle className="w-3.5 h-3.5" />
                            <span>Belum Absen</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={noteInputs[student.id] ?? rec?.notes ?? ''}
                          onChange={(e) =>
                            setNoteInputs((prev) => ({
                              ...prev,
                              [student.id]: e.target.value,
                            }))
                          }
                          placeholder="Tulis keterangan izin/sakit..."
                          className="w-full min-w-[160px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px]"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          {(['hadir', 'izin', 'sakit', 'alpa'] as AttendanceStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => handleMarkStatus(student, st)}
                              className={`px-2 py-1 rounded text-[11px] font-bold capitalize transition cursor-pointer ${
                                rec?.status === st
                                  ? 'bg-emerald-700 text-white shadow-2xs'
                                  : st === 'izin'
                                  ? 'bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white'
                                  : st === 'sakit'
                                  ? 'bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white'
                                  : st === 'alpa'
                                  ? 'bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white'
                                  : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white'
                              }`}
                            >
                              {st}
                            </button>
                          ))}

                          {rec && rec.status !== 'hadir' && (
                            <button
                              type="button"
                              onClick={() => onSendWhatsApp(rec)}
                              title="Tandai / Kirim Notifikasi WA Wali"
                              className="p-1.5 rounded bg-slate-100 hover:bg-emerald-100 text-emerald-700 border border-slate-200 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
