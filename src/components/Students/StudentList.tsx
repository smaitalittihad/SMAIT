import { useState, useMemo, useEffect } from 'react';
import {
  Student,
  LetterheadConfig,
  AttendanceRecord,
  StudentAccountRecord,
  ExamAttempt,
  ExamConfig,
} from '../../types';
import { ExportService } from '../../services/exportService';
import { isStudentAccountOnline } from '../StudentPortal/StudentAccountManagerView';
import { PRESENCE_STALE_MS, getTabDisplayLabel } from '../../utils/presence';
import { StudentFormModal } from './StudentFormModal';
import { BulkImportModal } from './BulkImportModal';
import { StudentIdCardModal } from '../Scanner/StudentIdCardModal';
import { BulkQrPrintModal } from '../Scanner/BulkQrPrintModal';
import { StudentAnnualRecapModal } from '../Recap/StudentAnnualRecapModal';
import {
  Users,
  UserPlus,
  FileSpreadsheet,
  QrCode,
  Search,
  Download,
  Trash2,
  Edit3,
  Phone,
  Printer,
  Calendar,
  GraduationCap,
  X,
  Radio,
  Eye,
  Power,
  SplitSquareHorizontal,
  MonitorSmartphone,
  FileCheck2,
  Clock,
} from 'lucide-react';

interface StudentListProps {
  students: Student[];
  availableClasses?: string[];
  letterhead: LetterheadConfig;
  attendanceRecords: AttendanceRecord[];
  studentAccounts?: Record<string, StudentAccountRecord>;
  examAttempts?: ExamAttempt[];
  exams?: ExamConfig[];
  studentMonitoringEnabled?: boolean;
  activityRecordingEnabled?: boolean;
  onToggleStudentMonitoring?: (enabled: boolean) => Promise<void> | void;
  onAddStudent: (data: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>) => void;
  onUpdateStudent: (id: string, data: Partial<Student>) => void;
  onDeleteStudent: (id: string) => void;
  onDeleteStudentsBulk?: (ids: string[]) => void;
  onGraduateStudents?: (
    studentIds: string[],
    graduationYear: string,
    graduationNote: string
  ) => Promise<void> | void;
  onBulkImport: (students: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[], fileName?: string) => void;
  userRole: string;
}

export function StudentList({
  students,
  availableClasses = [],
  letterhead,
  attendanceRecords,
  studentAccounts = {},
  examAttempts = [],
  exams = [],
  studentMonitoringEnabled = true,
  activityRecordingEnabled = true,
  onToggleStudentMonitoring,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onDeleteStudentsBulk,
  onGraduateStudents,
  onBulkImport,
  userRole,
}: StudentListProps) {
  const isSuperAdmin = userRole === 'super_admin';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedGender, setSelectedGender] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isBulkPrintOpen, setIsBulkPrintOpen] = useState(false);
  const [viewingCardStudent, setViewingCardStudent] = useState<Student | null>(null);
  const [viewingYearStudent, setViewingYearStudent] = useState<Student | null>(null);

  const [isBulkGradModalOpen, setIsBulkGradModalOpen] = useState(false);
  const [bulkGradYear, setBulkGradYear] = useState(() => String(new Date().getFullYear()));
  const [bulkGradNote, setBulkGradNote] = useState(
    () => `Lulus Tahun ${new Date().getFullYear()}`
  );
  const [monitorSearch, setMonitorSearch] = useState('');
  const [monitorClassFilter, setMonitorClassFilter] = useState('all');
  const [monitorOnlyExam, setMonitorOnlyExam] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  // Extract unique classes merged with configured classes
  const classes = useMemo(() => {
    const clsSet = new Set<string>(availableClasses.filter(Boolean));
    students.forEach((s) => {
      if (s.classId) clsSet.add(s.classId);
    });
    return Array.from(clsSet).sort();
  }, [students, availableClasses]);

  const activeCount = useMemo(
    () => students.filter((s) => s.status === 'aktif').length,
    [students]
  );
  const graduatedCount = useMemo(
    () => students.filter((s) => s.status === 'lulus').length,
    [students]
  );

  const filteredStudents = useMemo(() => {
    return students.filter((student) => {
      const matchSearch =
        student.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        student.nis.includes(searchQuery) ||
        student.nisn.includes(searchQuery) ||
        student.parentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (student.graduationNote || '').toLowerCase().includes(searchQuery.toLowerCase());

      const matchClass = selectedClass === 'all' || student.classId === selectedClass;
      const matchGender = selectedGender === 'all' || student.gender === selectedGender;
      const matchStatus = selectedStatus === 'all' || student.status === selectedStatus;

      return matchSearch && matchClass && matchGender && matchStatus;
    });
  }, [students, searchQuery, selectedClass, selectedGender, selectedStatus]);

  const examById = useMemo(() => {
    const map = new Map<string, ExamConfig>();
    exams.forEach((ex) => map.set(ex.id, ex));
    return map;
  }, [exams]);

  const activeExamAttemptByStudentId = useMemo(() => {
    const map = new Map<string, ExamAttempt>();
    examAttempts.forEach((att) => {
      if (att.status === 'sedang_mengerjakan' || att.status === 'online') {
        const prev = map.get(att.studentId);
        if (!prev || (att.updatedAt || '') > (prev.updatedAt || '')) {
          map.set(att.studentId, att);
        }
      }
    });
    return map;
  }, [examAttempts]);

  const activeOnlineStudents = useMemo(() => {
    if (!studentMonitoringEnabled) return [];
    const list: Array<{
      student: Student;
      account: StudentAccountRecord;
      activeSessions: NonNullable<StudentAccountRecord['activeSessions']>[string][];
      currentTabLabel: string;
      openedDetail: string;
      isSplitScreen: boolean;
      isExamActive: boolean;
      lastSeenAt?: string;
    }> = [];

    students.forEach((s) => {
      if (s.status !== 'aktif') return;
      const acc = studentAccounts[s.id];
      if (!isStudentAccountOnline(acc, nowMs)) return;

      const rawSessions = Object.values(acc?.activeSessions || {});
      const activeSessions = rawSessions
        .filter((sess) => {
          if (!sess || !sess.isActive) return false;
          if (!sess.lastSeenAt) return true;
          const parsed = Date.parse(sess.lastSeenAt);
          return Number.isNaN(parsed) ? true : nowMs - parsed <= PRESENCE_STALE_MS;
        })
        .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));

      const latestSess = activeSessions[0];
      const currentTabId = latestSess?.currentTab || acc?.currentTab || 'dashboard_siswa';
      const currentTabLabel =
        latestSess?.currentTabLabel ||
        acc?.currentTabLabel ||
        getTabDisplayLabel(currentTabId);

      const liveAttempt = activeExamAttemptByStudentId.get(s.id);
      const liveAttemptExam = liveAttempt ? examById.get(liveAttempt.examId) : undefined;
      const attemptFallbackDetail =
        currentTabId === 'ujian' && liveAttempt
          ? `Mengerjakan Ujian: ${liveAttemptExam?.subject || 'Ujian'}${
              liveAttemptExam?.title ? ` — ${liveAttemptExam.title}` : ''
            }${
              liveAttempt.currentQuestionNumber
                ? ` (Soal No. ${liveAttempt.currentQuestionNumber})`
                : ''
            }`
          : '';

      const openedDetail =
        latestSess?.currentPageDetail ||
        acc?.currentPageDetail ||
        attemptFallbackDetail ||
        (currentTabId === 'dashboard_siswa'
          ? 'Beranda Siswa, Presensi & Biodata'
          : currentTabId === 'ranking_semester'
          ? 'Melihat Ranking Semester'
          : currentTabLabel);

      const isSplitScreen =
        activeSessions.some((sess) => sess.isSplitScreen) || Boolean(acc?.isSplitScreen);

      const isExamActive =
        currentTabId === 'ujian' || Boolean(liveAttempt);

      list.push({
        student: s,
        account: acc,
        activeSessions,
        currentTabLabel,
        openedDetail,
        isSplitScreen,
        isExamActive,
        lastSeenAt: latestSess?.lastSeenAt || acc?.lastSeenAt,
      });
    });

    return list.sort((a, b) => a.student.name.localeCompare(b.student.name));
  }, [
    studentMonitoringEnabled,
    students,
    studentAccounts,
    nowMs,
    activeExamAttemptByStudentId,
    examById,
  ]);

  const filteredOnlineStudents = useMemo(() => {
    const q = monitorSearch.trim().toLowerCase();
    return activeOnlineStudents.filter((item) => {
      if (monitorClassFilter !== 'all' && item.student.classId !== monitorClassFilter) {
        return false;
      }
      if (monitorOnlyExam && !item.isExamActive) return false;
      if (!q) return true;
      return (
        item.student.name.toLowerCase().includes(q) ||
        item.student.nis.toLowerCase().includes(q) ||
        item.student.classId.toLowerCase().includes(q) ||
        item.openedDetail.toLowerCase().includes(q) ||
        item.currentTabLabel.toLowerCase().includes(q)
      );
    });
  }, [activeOnlineStudents, monitorSearch, monitorClassFilter, monitorOnlyExam]);

  const allFilteredSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedIds.has(s.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const next = new Set(selectedIds);
      filteredStudents.forEach((s) => next.delete(s.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      filteredStudents.forEach((s) => next.add(s.id));
      setSelectedIds(next);
    }
  };

  const toggleSelectOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (window.confirm(`Hapus ${ids.length} santri terpilih beserta log presensinya dari database bersama?`)) {
      if (onDeleteStudentsBulk) {
        onDeleteStudentsBulk(ids);
      } else {
        ids.forEach((id) => onDeleteStudent(id));
      }
      setSelectedIds(new Set());
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm text-center space-y-2">
        <Users className="w-10 h-10 mx-auto text-slate-300" />
        <h2 className="text-lg font-bold text-slate-900">Akses Pengelolaan Siswa Dibatasi</h2>
        <p className="text-xs text-slate-500">
          Hanya Super Admin yang dapat mengelola nama siswa dan datanya.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header & Action Buttons */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase font-extrabold tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
            Master Data Siswa • {letterhead.schoolName}
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-1">Pengelolaan Data & Kartu Presensi QR</h2>
          <p className="text-slate-500 text-xs mt-0.5">
            Total {students.length} santri terdaftar (Aktif: <b>{activeCount}</b> · Sudah Lulus:{' '}
            <b className="text-indigo-700">{graduatedCount}</b>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <button
                type="button"
                onClick={() => setIsBulkGradModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
              >
                <GraduationCap className="w-4 h-4" />
                <span>Tandai Lulus ({selectedIds.size})</span>
              </button>
              <button
                onClick={handleBulkDelete}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Terpilih ({selectedIds.size})</span>
              </button>
            </>
          )}

          {/* Cetak QR Massal */}
          <button
            onClick={() => setIsBulkPrintOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-emerald-950 font-bold text-xs rounded-xl shadow-xs transition active:scale-95 cursor-pointer"
            title="Cetak Seluruh Kartu QR Siswa dalam Format Kisi A4"
          >
            <Printer className="w-4 h-4 text-emerald-950" />
            <span>Cetak QR Massal</span>
          </button>

          <button
            onClick={() => ExportService.exportStudentsToExcel(students)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition cursor-pointer"
            title="Download Excel Siswa"
          >
            <Download className="w-4 h-4 text-emerald-700" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={() => setIsBulkModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-xs rounded-xl border border-emerald-200 transition cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Upload Excel Massal</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah Siswa</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-4 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama siswa, NIS, NISN, atau keterangan..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">Semua Rombel Kelas</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                Kelas {cls}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={selectedGender}
            onChange={(e) => setSelectedGender(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">Semua Gender</option>
            <option value="L">Ikhwan (L)</option>
            <option value="P">Akhwat (P)</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">Semua Status</option>
            <option value="aktif">Aktif Belajar</option>
            <option value="lulus">Sudah Lulus</option>
            <option value="nonaktif">Non-aktif / Cuti</option>
            <option value="mutasi">Mutasi / Pindah</option>
          </select>
        </div>

        <div className="md:col-span-1 text-right">
          <span className="text-xs text-slate-500 font-medium">
            <b>{filteredStudents.length}</b> santri
          </span>
        </div>
      </div>

      {/* Student Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/80 text-slate-700 text-xs font-bold uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-3 text-center w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                    title="Pilih semua baris tampil"
                  />
                </th>
                <th className="py-3.5 px-3 text-center">No</th>
                <th className="py-3.5 px-4">Nama Siswa & NIS</th>
                <th className="py-3.5 px-4">Kelas</th>
                <th className="py-3.5 px-4">JK</th>
                <th className="py-3.5 px-4">Orang Tua / Wali</th>
                <th className="py-3.5 px-4">WhatsApp Wali</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-center">Aksi, Kartu & Transkrip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredStudents.map((student, idx) => (
                <tr key={student.id} className={`hover:bg-slate-50/70 transition ${selectedIds.has(student.id) ? 'bg-rose-50/40' : ''}`}>
                  <td className="py-3 px-3 text-center">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(student.id)}
                      onChange={() => toggleSelectOne(student.id)}
                      className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                    />
                  </td>
                  <td className="py-3 px-3 text-center text-xs font-mono text-slate-400">
                    {idx + 1}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs flex-shrink-0">
                        {student.name.charAt(0)}
                      </div>
                      <div>
                        <p className="font-bold text-slate-900 leading-tight">{student.name}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                          NIS: {student.nis} | NISN: {student.nisn}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200">
                      {student.classId}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs font-semibold">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        student.gender === 'L'
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-pink-50 text-pink-700'
                      }`}
                    >
                      {student.gender === 'L' ? 'L (Ikhwan)' : 'P (Akhwat)'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs font-medium text-slate-800">
                    {student.parentName}
                  </td>
                  <td className="py-3 px-4">
                    <a
                      href={`https://api.whatsapp.com/send?phone=${student.parentPhone.replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      <Phone className="w-3 h-3 text-emerald-600" />
                      <span>{student.parentPhone}</span>
                    </a>
                  </td>
                  <td className="py-3 px-4 text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                          student.status === 'aktif'
                            ? 'bg-emerald-100 text-emerald-800'
                            : student.status === 'lulus'
                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                            : student.status === 'mutasi'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {student.status === 'lulus' && <GraduationCap className="w-3 h-3" />}
                        <span>
                          {student.status === 'lulus'
                            ? `Sudah Lulus${student.graduationYear ? ` (${student.graduationYear})` : ''}`
                            : student.status}
                        </span>
                      </span>
                      {student.status === 'lulus' && student.graduationNote && (
                        <span className="text-[10px] text-indigo-700 font-medium max-w-[160px] truncate">
                          {student.graduationNote}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {/* Transkrip 1 Tahun Ajaran Button */}
                      <button
                        onClick={() => setViewingYearStudent(student)}
                        title="Lihat Transkrip Kehadiran 1 Tahun Ajaran"
                        className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition"
                      >
                        <Calendar className="w-4 h-4" />
                      </button>

                      {/* Kartu QR Pelajar */}
                      <button
                        onClick={() => setViewingCardStudent(student)}
                        title="Lihat / Cetak Kartu Presensi QR"
                        className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>

                      {/* Edit */}
                      <button
                        onClick={() => setEditingStudent(student)}
                        title="Edit Data Siswa"
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => {
                          if (window.confirm(`Hapus data santri ${student.name} dari database?`)) {
                            onDeleteStudent(student.id);
                          }
                        }}
                        title="Hapus Siswa"
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {filteredStudents.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <Users className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium text-sm">Belum ada data siswa yang sesuai.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Live Active Student & Open-Page Monitoring Panel (Toggleable ON/OFF) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                studentMonitoringEnabled
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-200 text-slate-500'
              }`}
            >
              <Eye className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Pemantauan Siswa Aktif &amp; Halaman yang Dibuka
                </h3>
                {studentMonitoringEnabled ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <Radio className="w-3 h-3 text-emerald-600 animate-pulse" />
                    <span>{activeOnlineStudents.length} Siswa Online</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-600">
                    <span>Dinonaktifkan</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Pantau siswa yang sedang login di portal beserta menu, halaman, dan soal ujian yang sedang dibuka secara real-time.
              </p>
            </div>
          </div>

          {onToggleStudentMonitoring && (
            <button
              type="button"
              onClick={() => onToggleStudentMonitoring(!studentMonitoringEnabled)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                studentMonitoringEnabled
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
              }`}
            >
              <Power
                className={`w-3.5 h-3.5 ${
                  studentMonitoringEnabled ? 'text-emerald-600' : 'text-slate-500'
                }`}
              />
              <span>
                Pemantauan: {studentMonitoringEnabled ? 'Aktif (Klik Matikan)' : 'Nonaktif (Klik Hidupkan)'}
              </span>
            </button>
          )}
        </div>

        {!studentMonitoringEnabled ? (
          <div className="p-8 text-center space-y-3">
            <Power className="w-9 h-9 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-700">
                Pemantauan Siswa Aktif Dinonaktifkan
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Pelacakan menu dan halaman yang dibuka siswa sedang dimatikan. Aktifkan kembali kapan saja melalui tombol di kanan atas panel ini.
              </p>
            </div>
            {onToggleStudentMonitoring && (
              <button
                type="button"
                onClick={() => onToggleStudentMonitoring(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Aktifkan Pemantauan Siswa</span>
              </button>
            )}
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            {!activityRecordingEnabled && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900">
                Catatan: Perekaman log aktivitas di Kelola Admin saat ini dimatikan, namun status siswa online dan halaman yang sedang dibuka tetap dipantau di sini selama fitur ini Aktif.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={monitorSearch}
                  onChange={(e) => setMonitorSearch(e.target.value)}
                  placeholder="Cari nama siswa, NIS, atau halaman yang dibuka..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="md:col-span-4">
                <select
                  value={monitorClassFilter}
                  onChange={(e) => setMonitorClassFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="all">Semua Kelas ({activeOnlineStudents.length} aktif)</option>
                  {classes.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setMonitorOnlyExam((v) => !v)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    monitorOnlyExam
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>{monitorOnlyExam ? 'Semua Halaman' : 'Filter Menu Ujian'}</span>
                </button>
              </div>
            </div>

            {filteredOnlineStudents.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 space-y-1.5">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">
                  {activeOnlineStudents.length === 0
                    ? 'Belum ada siswa yang sedang aktif membuka portal saat ini.'
                    : 'Tidak ada siswa aktif yang cocok dengan filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Siswa &amp; Kelas</th>
                      <th className="py-2.5 px-3">Menu &amp; Halaman yang Dibuka</th>
                      <th className="py-2.5 px-3">Perangkat &amp; Sesi</th>
                      <th className="py-2.5 px-3 text-right">Aktif Terakhir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOnlineStudents.map((item) => (
                      <tr key={item.student.id} className="hover:bg-emerald-50/30 transition">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                            <div>
                              <p className="font-bold text-slate-900">{item.student.name}</p>
                              <p className="text-[11px] font-mono text-slate-500">
                                NIS {item.student.nis} · Kelas {item.student.classId}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                  item.isExamActive
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                              >
                                <Eye className="w-3 h-3" />
                                <span>{item.currentTabLabel}</span>
                              </span>
                              {item.isSplitScreen && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  <SplitSquareHorizontal className="w-3 h-3" />
                                  <span>Membagi Layar</span>
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-700 font-medium">
                              Dibuka: <b>{item.openedDetail}</b>
                            </p>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {item.activeSessions.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {item.activeSessions.map((sess) => (
                                <span
                                  key={sess.sessionId}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700"
                                >
                                  <MonitorSmartphone className="w-3 h-3 text-emerald-600" />
                                  <span>{sess.deviceLabel}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Sesi Portal Aktif</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-emerald-600" />
                            <span>
                              {item.lastSeenAt
                                ? new Date(item.lastSeenAt).toLocaleTimeString('id-ID', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                  })
                                : 'Sekarang'}
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Add / Edit */}
      {(isAddModalOpen || editingStudent) && (
        <StudentFormModal
          student={editingStudent}
          classes={classes}
          onSave={(data) => {
            if (editingStudent) {
              onUpdateStudent(editingStudent.id, data);
            } else {
              onAddStudent(data);
            }
            setIsAddModalOpen(false);
            setEditingStudent(null);
          }}
          onClose={() => {
            setIsAddModalOpen(false);
            setEditingStudent(null);
          }}
        />
      )}

      {/* Bulk Excel Import Modal */}
      {isBulkModalOpen && (
        <BulkImportModal
          onImport={(rows, fileName) => {
            onBulkImport(rows, fileName);
            setIsBulkModalOpen(false);
          }}
          onClose={() => setIsBulkModalOpen(false)}
        />
      )}

      {/* Individual Student ID Card Modal */}
      {viewingCardStudent && (
        <StudentIdCardModal
          student={viewingCardStudent}
          letterhead={letterhead}
          onClose={() => setViewingCardStudent(null)}
        />
      )}

      {/* Batch QR Print Modal (Cetak QR Massal) */}
      {isBulkPrintOpen && (
        <BulkQrPrintModal
          students={students}
          letterhead={letterhead}
          initialClass={selectedClass === 'all' ? (classes[0] || 'XII 1') : selectedClass}
          onClose={() => setIsBulkPrintOpen(false)}
        />
      )}

      {/* Single Student 1-Year Academic Transcript Modal */}
      {viewingYearStudent && (
        <StudentAnnualRecapModal
          student={viewingYearStudent}
          records={attendanceRecords}
          letterhead={letterhead}
          onClose={() => setViewingYearStudent(null)}
        />
      )}

      {/* Bulk Graduate Confirmation Modal */}
      {isBulkGradModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-indigo-50">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-indigo-700" />
                <h3 className="font-bold text-indigo-950 text-sm">
                  Tandai {selectedIds.size} Siswa Sudah Lulus
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkGradModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ids = Array.from(selectedIds);
                const yr = bulkGradYear.trim() || String(new Date().getFullYear());
                const note = bulkGradNote.trim() || `Lulus Tahun ${yr}`;
                if (onGraduateStudents) {
                  await onGraduateStudents(ids, yr, note);
                } else {
                  ids.forEach((id) =>
                    onUpdateStudent(id, {
                      status: 'lulus',
                      graduationYear: yr,
                      graduationNote: note,
                    })
                  );
                }
                setSelectedIds(new Set());
                setIsBulkGradModalOpen(false);
              }}
              className="p-5 space-y-4"
            >
              <p className="text-xs text-slate-600">
                Siswa terpilih akan diubah statusnya menjadi <b>Sudah Lulus</b> dengan keterangan alumni berikut:
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tahun Lulus
                </label>
                <input
                  type="text"
                  value={bulkGradYear}
                  onChange={(e) => setBulkGradYear(e.target.value)}
                  placeholder="Contoh: 2026"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan Kelulusan
                </label>
                <input
                  type="text"
                  value={bulkGradNote}
                  onChange={(e) => setBulkGradNote(e.target.value)}
                  placeholder="Contoh: Lulus Angkatan 2026"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBulkGradModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Simpan Status Lulus
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

