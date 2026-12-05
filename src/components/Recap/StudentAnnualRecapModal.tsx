import { useMemo, useState } from 'react';
import { Student, AttendanceRecord, LetterheadConfig } from '../../types';
import { ExportService, parseYmd } from '../../services/exportService';
import { SchoolLogo } from '../common/SchoolLogo';
import {
  X,
  Printer,
  Calendar,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';

interface StudentAnnualRecapModalProps {
  student: Student | null;
  records: AttendanceRecord[];
  letterhead: LetterheadConfig;
  selectedCategoryId?: string;
  onClose: () => void;
}

export function StudentAnnualRecapModal({
  student,
  records,
  letterhead,
  selectedCategoryId = 'all',
  onClose,
}: StudentAnnualRecapModalProps) {
  const now = new Date();
  const defaultStartYear = now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const [startYear, setStartYear] = useState<number>(defaultStartYear);

  const academicYear = `${startYear}/${startYear + 1}`;

  const academicMonths = useMemo(
    () => [
      { name: 'Juli', monthNumber: 7, year: startYear },
      { name: 'Agustus', monthNumber: 8, year: startYear },
      { name: 'September', monthNumber: 9, year: startYear },
      { name: 'Oktober', monthNumber: 10, year: startYear },
      { name: 'November', monthNumber: 11, year: startYear },
      { name: 'Desember', monthNumber: 12, year: startYear },
      { name: 'Januari', monthNumber: 1, year: startYear + 1 },
      { name: 'Februari', monthNumber: 2, year: startYear + 1 },
      { name: 'Maret', monthNumber: 3, year: startYear + 1 },
      { name: 'April', monthNumber: 4, year: startYear + 1 },
      { name: 'Mei', monthNumber: 5, year: startYear + 1 },
      { name: 'Juni', monthNumber: 6, year: startYear + 1 },
    ],
    [startYear]
  );

  const studentRecords = useMemo(() => {
    if (!student) return [];
    return records.filter(
      (r) =>
        r.studentId === student.id &&
        (selectedCategoryId === 'all' || r.categoryId === selectedCategoryId)
    );
  }, [records, student, selectedCategoryId]);

  const monthlyData = useMemo(() => {
    return academicMonths.map((m) => {
      const monthRecs = studentRecords.filter((r) => {
        const ymd = parseYmd(r.date);
        return ymd ? ymd.year === m.year && ymd.month === m.monthNumber : false;
      });

      const hadir = monthRecs.filter((r) => r.status === 'hadir').length;
      const terlambat = monthRecs.filter((r) => r.status === 'terlambat').length;
      const izin = monthRecs.filter((r) => r.status === 'izin').length;
      const sakit = monthRecs.filter((r) => r.status === 'sakit').length;
      const alpa = monthRecs.filter((r) => r.status === 'alpa').length;

      const totalDays = hadir + terlambat + izin + sakit + alpa;
      const presentDays = hadir + terlambat;
      const percent = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 0;

      return {
        monthName: `${m.name} ${m.year}`,
        monthNumber: m.monthNumber,
        hadir,
        terlambat,
        izin,
        sakit,
        alpa,
        totalDays,
        percent,
      };
    });
  }, [academicMonths, studentRecords]);

  const totals = useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    let totalDays = 0;

    monthlyData.forEach((m) => {
      hadir += m.hadir;
      terlambat += m.terlambat;
      izin += m.izin;
      sakit += m.sakit;
      alpa += m.alpa;
      totalDays += m.totalDays;
    });

    const present = hadir + terlambat;
    const percent = totalDays > 0 ? Math.round((present / totalDays) * 100) : 0;

    return { hadir, terlambat, izin, sakit, alpa, totalDays, percent };
  }, [monthlyData]);

  if (!student) return null;

  const handleExportPdf = () => {
    ExportService.exportSingleStudentYearPdf(student, monthlyData, academicYear, letterhead);
  };

  const handleExportExcel = () => {
    ExportService.exportSingleStudentYearToExcel(student, monthlyData, academicYear, letterhead);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-b border-slate-100 bg-slate-50 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                Transkrip Presensi Tahunan Santri (1 Tahun Ajaran)
              </h3>
              <p className="text-xs text-slate-500">
                Tahun Ajaran {academicYear} • {letterhead.schoolName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={startYear}
              onChange={(e) => setStartYear(Number(e.target.value))}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              {[2024, 2025, 2026].map((y) => (
                <option key={y} value={y}>
                  TA {y}/{y + 1}
                </option>
              ))}
            </select>

            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-xs rounded-xl border border-emerald-200 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Export Excel</span>
            </button>

            <button
              onClick={handleExportPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-amber-300" />
              <span>Export PDF Kop Resmi</span>
            </button>

            <button
              onClick={() => window.print()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              title="Print"
            >
              <Printer className="w-4 h-4 text-slate-600" />
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition ml-1 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Official Letterhead Preview */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center relative overflow-hidden">
            <div className="flex items-center justify-center gap-3 mb-1">
              <SchoolLogo size="sm" />
              <div>
                <h4 className="text-xs uppercase font-extrabold text-emerald-900 tracking-wider">
                  {letterhead.yayasanName}
                </h4>
                <h3 className="text-base font-black text-emerald-700 tracking-tight">
                  {letterhead.schoolName}
                </h3>
              </div>
            </div>
            <p className="text-[11px] font-serif italic text-amber-700 font-semibold">
              Motto: "{letterhead.motto}"
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {letterhead.address} • Telp: {letterhead.phone} • Website: {letterhead.website}
            </p>
          </div>

          {/* Student Profile Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-800 to-teal-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-white/10 text-white border border-white/20 flex items-center justify-center font-bold text-xl shadow-inner">
                {student.name.charAt(0)}
              </div>
              <div>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-400 text-emerald-950 uppercase">
                  Kelas {student.classId}
                </span>
                <h2 className="text-lg font-black text-white leading-tight mt-1">
                  {student.name}
                </h2>
                <p className="text-xs text-emerald-200 font-mono mt-0.5">
                  NIS: {student.nis} | NISN: {student.nisn}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right border-t sm:border-t-0 sm:border-l border-white/10 pt-2 sm:pt-0 sm:pl-4 text-xs space-y-1">
              <p className="text-emerald-300">Wali: <span className="font-bold text-white">{student.parentName}</span></p>
              <p className="text-emerald-300 font-mono">WA: <span className="font-bold text-white">{student.parentPhone}</span></p>
              <p className="text-[11px] text-emerald-200">
                Status:{' '}
                <b className="text-amber-300 uppercase">
                  {student.status === 'lulus'
                    ? `Sudah Lulus${student.graduationYear ? ` (${student.graduationYear})` : ''}`
                    : student.status}
                </b>
              </p>
            </div>
          </div>

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-center">
              <span className="text-[10px] uppercase font-bold text-emerald-700">Total Hadir</span>
              <p className="text-xl font-black text-emerald-900 mt-0.5 tabular-nums">{totals.hadir}</p>
              <span className="text-[10px] text-emerald-600 font-medium">Hari</span>
            </div>

            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-center">
              <span className="text-[10px] uppercase font-bold text-amber-700">Terlambat</span>
              <p className="text-xl font-black text-amber-900 mt-0.5 tabular-nums">{totals.terlambat}</p>
              <span className="text-[10px] text-amber-600 font-medium">Kali</span>
            </div>

            <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 text-center">
              <span className="text-[10px] uppercase font-bold text-blue-700">Izin</span>
              <p className="text-xl font-black text-blue-900 mt-0.5 tabular-nums">{totals.izin}</p>
              <span className="text-[10px] text-blue-600 font-medium">Hari</span>
            </div>

            <div className="p-3 bg-purple-50 rounded-xl border border-purple-200 text-center">
              <span className="text-[10px] uppercase font-bold text-purple-700">Sakit</span>
              <p className="text-xl font-black text-purple-900 mt-0.5 tabular-nums">{totals.sakit}</p>
              <span className="text-[10px] text-purple-600 font-medium">Hari</span>
            </div>

            <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-center">
              <span className="text-[10px] uppercase font-bold text-rose-700">Alpa</span>
              <p className="text-xl font-black text-rose-900 mt-0.5 tabular-nums">{totals.alpa}</p>
              <span className="text-[10px] text-rose-600 font-medium">Hari</span>
            </div>

            <div className="p-3 bg-slate-900 text-white rounded-xl text-center">
              <span className="text-[10px] uppercase font-bold text-amber-400">% Kehadiran</span>
              <p className="text-xl font-black text-white mt-0.5 tabular-nums">{totals.percent}%</p>
              <span className="text-[10px] text-emerald-300 font-bold">1 Tahun Ajaran</span>
            </div>
          </div>

          {/* Table of Monthly Breakdown */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-3 bg-slate-100 border-b border-slate-200 font-bold text-xs text-slate-700 flex justify-between items-center">
              <span>Rincian Kehadiran per Bulan (Juli s/d Juni · Data Real-Time Database)</span>
              <span className="font-mono text-[11px] text-slate-500">Semester Ganjil &amp; Genap</span>
            </div>

            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-3 text-center">No</th>
                  <th className="p-3">Bulan</th>
                  <th className="p-3 text-center">Hadir (H)</th>
                  <th className="p-3 text-center">Terlambat (T)</th>
                  <th className="p-3 text-center">Izin (I)</th>
                  <th className="p-3 text-center">Sakit (S)</th>
                  <th className="p-3 text-center">Alpa (A)</th>
                  <th className="p-3 text-center">Total Input</th>
                  <th className="p-3 text-center">% Kehadiran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {monthlyData.map((m, idx) => (
                  <tr key={m.monthName} className="hover:bg-slate-50/80 transition">
                    <td className="p-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="p-2.5 font-bold text-slate-900">{m.monthName}</td>
                    <td className="p-2.5 text-center font-bold text-emerald-700">{m.hadir}</td>
                    <td className="p-2.5 text-center font-bold text-amber-700">{m.terlambat}</td>
                    <td className="p-2.5 text-center font-bold text-blue-700">{m.izin}</td>
                    <td className="p-2.5 text-center font-bold text-purple-700">{m.sakit}</td>
                    <td className="p-2.5 text-center font-bold text-rose-700">{m.alpa}</td>
                    <td className="p-2.5 text-center font-mono text-slate-600">{m.totalDays}</td>
                    <td className="p-2.5 text-center font-mono font-bold">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] ${
                          m.totalDays === 0
                            ? 'bg-slate-100 text-slate-500'
                            : m.percent >= 90
                            ? 'bg-emerald-100 text-emerald-800'
                            : m.percent >= 75
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {m.percent}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100/90 font-bold border-t-2 border-slate-300 text-slate-900 tabular-nums">
                <tr>
                  <td colSpan={2} className="p-3 text-center font-black">TOTAL AKUMULASI 1 TAHUN</td>
                  <td className="p-3 text-center text-emerald-800 font-black">{totals.hadir}</td>
                  <td className="p-3 text-center text-amber-800 font-black">{totals.terlambat}</td>
                  <td className="p-3 text-center text-blue-800 font-black">{totals.izin}</td>
                  <td className="p-3 text-center text-purple-800 font-black">{totals.sakit}</td>
                  <td className="p-3 text-center text-rose-800 font-black">{totals.alpa}</td>
                  <td className="p-3 text-center font-mono">{totals.totalDays}</td>
                  <td className="p-3 text-center font-mono font-black text-emerald-800 text-sm">
                    {totals.percent}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
          <p className="text-xs text-slate-500">
            Seluruh angka pada transkrip ini dihitung langsung dari data presensi tercatat pada database.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-sm font-semibold transition cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
