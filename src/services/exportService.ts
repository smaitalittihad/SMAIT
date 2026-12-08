import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import {
  AttendanceRecord,
  AttendanceStatus,
  Student,
  LetterheadConfig,
  ExportCustomOptions,
  StudentPersonalAnnouncement,
  ExamConfig,
  ExamQuestion,
  ExamAttempt,
  Teacher,
} from '../types';
import {
  computeHorizontalExamMatrix,
  isQuestionAnswerCorrect,
} from '../components/Exam/examUtils';

export type StudentCardCodeMode = 'both' | 'qr' | 'barcode';

export interface StudentCardVisibleFields {
  schoolHeader: boolean;
  cityLabel: boolean;
  cardSubtitle: boolean;
  photo: boolean;
  studentName: boolean;
  classBadge: boolean;
  nis: boolean;
  nisn: boolean;
  gender: boolean;
  codeLabel: boolean;
  motto: boolean;
  footerNote: boolean;
}

export const DEFAULT_CARD_VISIBLE_FIELDS: StudentCardVisibleFields = {
  schoolHeader: true,
  cityLabel: true,
  cardSubtitle: true,
  photo: true,
  studentName: true,
  classBadge: true,
  nis: true,
  nisn: true,
  gender: true,
  codeLabel: true,
  motto: true,
  footerNote: true,
};

export interface StudentCardPrintOptions {
  codeMode: StudentCardCodeMode;
  schoolTitle: string;
  cardSubtitle: string;
  cityLabel: string;
  mottoText: string;
  footerNote: string;
  visibleFields?: Partial<StudentCardVisibleFields>;
}

export interface TeacherCardVisibleFields {
  schoolHeader: boolean;
  cityLabel: boolean;
  cardSubtitle: boolean;
  teacherName: boolean;
  subjectsBadge: boolean;
  badgeNumber: boolean;
  nip: boolean;
  position: boolean;
  gender: boolean;
  codeLabel: boolean;
  motto: boolean;
}

export const DEFAULT_TEACHER_CARD_VISIBLE_FIELDS: TeacherCardVisibleFields = {
  schoolHeader: true,
  cityLabel: true,
  cardSubtitle: true,
  teacherName: true,
  subjectsBadge: true,
  badgeNumber: true,
  nip: true,
  position: true,
  gender: true,
  codeLabel: true,
  motto: true,
};

export interface TeacherCardPrintOptions {
  codeMode: StudentCardCodeMode;
  schoolTitle: string;
  cardSubtitle: string;
  cityLabel: string;
  mottoText: string;
  visibleFields?: Partial<TeacherCardVisibleFields>;
}

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function parseYmd(dateStr: string): { year: number; month: number; day: number } | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return null;
  return { year, month, day };
}

export function statusToShortCode(status?: AttendanceStatus | string): string {
  switch (status) {
    case 'hadir':
      return 'H';
    case 'terlambat':
      return 'T';
    case 'izin':
      return 'I';
    case 'sakit':
      return 'S';
    case 'alpa':
      return 'A';
    default:
      return '';
  }
}

export interface StudentMonthComputation {
  student: Student;
  dayMap: Record<number, { status: string; code: string; notes?: string }>;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  totalRecorded: number;
  effectivePresent: number;
  percent: number;
}

export function computeStudentMonthMatrix(
  students: Student[],
  records: AttendanceRecord[],
  year: number,
  month: number,
  categoryId: string = 'all'
): StudentMonthComputation[] {
  const daysInMonth = new Date(year, month, 0).getDate();

  return students.map((student) => {
    const studentMonthRecords = records.filter((r) => {
      if (r.studentId !== student.id) return false;
      if (categoryId && categoryId !== 'all' && r.categoryId !== categoryId) return false;
      const ymd = parseYmd(r.date);
      if (!ymd) return false;
      return ymd.year === year && ymd.month === month;
    });

    const dayMap: Record<number, { status: string; code: string; notes?: string }> = {};
    for (let day = 1; day <= 31; day++) {
      if (day > daysInMonth) {
        dayMap[day] = { status: 'none', code: '' };
        continue;
      }
      const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayRec = studentMonthRecords.find((r) => r.date === dayStr);
      if (dayRec) {
        dayMap[day] = {
          status: dayRec.status,
          code: statusToShortCode(dayRec.status),
          notes: dayRec.notes,
        };
      } else {
        dayMap[day] = { status: 'none', code: '' };
      }
    }

    const hadir = studentMonthRecords.filter((r) => r.status === 'hadir').length;
    const terlambat = studentMonthRecords.filter((r) => r.status === 'terlambat').length;
    const izin = studentMonthRecords.filter((r) => r.status === 'izin').length;
    const sakit = studentMonthRecords.filter((r) => r.status === 'sakit').length;
    const alpa = studentMonthRecords.filter((r) => r.status === 'alpa').length;

    const totalRecorded = hadir + terlambat + izin + sakit + alpa;
    const effectivePresent = hadir + terlambat;
    const percent = totalRecorded > 0 ? Math.round((effectivePresent / totalRecorded) * 100) : 0;

    return {
      student,
      dayMap,
      hadir,
      terlambat,
      izin,
      sakit,
      alpa,
      totalRecorded,
      effectivePresent,
      percent,
    };
  });
}

function resolveStudentsForExport(
  students: Student[],
  className?: string,
  selectedStudentIds?: string[]
): Student[] {
  let list = students;
  if (className && className !== 'all' && className !== 'Semua Kelas') {
    list = list.filter((s) => s.classId === className);
  }
  if (selectedStudentIds && selectedStudentIds.length > 0) {
    const idSet = new Set(selectedStudentIds);
    list = list.filter((s) => idSet.has(s.id));
  }
  return list;
}

function drawLandscapeKop(
  doc: jsPDF,
  title: string,
  subtitle: string,
  letterhead?: LetterheadConfig
) {
  const yayasan = letterhead?.yayasanName || 'YAYASAN KESATUAN PENDIDIKAN ISLAM AL ITTIHAD';
  const school = letterhead?.schoolName || 'SMA IT AL ITTIHAD';
  const motto = letterhead?.motto || 'Alquran Akhlak Prestasi';
  const npsn = letterhead?.npsn || '10404435';
  const nss = letterhead?.nss || '304096008035';
  const accreditation = letterhead?.accreditation || 'A (Unggul)';
  const address =
    letterhead?.address ||
    'Kompleks Chevron Rumbai, Lembah Damai, Rumbai Pesisir, Pekanbaru, Riau 28265';
  const phone = letterhead?.phone || '(0761) 51522';
  const email = letterhead?.email || 'info@alittihad.sch.id';
  const website = letterhead?.website || 'www.smaitalittihad.sch.id';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(6, 95, 70);
  doc.text(yayasan.toUpperCase(), 148.5, 11, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(4, 120, 87);
  doc.text(school.toUpperCase(), 148.5, 17, { align: 'center' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(180, 83, 9);
  doc.text(`Motto: "${motto}"`, 148.5, 21.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Akreditasi: "${accreditation}" | NSS: ${nss} | NPSN: ${npsn}`, 148.5, 25.5, {
    align: 'center',
  });
  doc.text(address, 148.5, 29, { align: 'center' });
  doc.text(`Website: ${website} | Email: ${email} | Telp: ${phone}`, 148.5, 32.5, {
    align: 'center',
  });

  doc.setDrawColor(4, 120, 87);
  doc.setLineWidth(1.1);
  doc.line(10, 35, 287, 35);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.4);
  doc.line(10, 36.4, 287, 36.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text(title, 148.5, 42, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(subtitle, 148.5, 46.5, { align: 'center' });
}

function drawLandscapeSignatures(doc: jsPDF, letterhead?: LetterheadConfig) {
  const school = letterhead?.schoolName || 'SMA IT AL ITTIHAD';
  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;
  const sigStart = lastY + 8;
  if (sigStart + 32 > 198) {
    doc.addPage();
  }
  const sigY = sigStart + 32 > 198 ? 18 : sigStart;
  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text('Mengetahui,', 36, sigY);
  doc.text('Koordinator Kesiswaan & Ibadah', 36, sigY + 4.5);
  doc.text(school, 36, sigY + 9);
  doc.setFont('helvetica', 'bold');
  doc.text(letterhead?.counselorName || 'Ustadz Ahmad Fauzi, Lc.', 36, sigY + 26);
  doc.setFont('helvetica', 'normal');
  doc.text(letterhead?.counselorNiy || 'NIY. 201208 1 042', 36, sigY + 30);

  doc.text(`Pekanbaru, ${todayFormatted}`, 215, sigY);
  doc.text('Kepala Sekolah', 215, sigY + 4.5);
  doc.text(school, 215, sigY + 9);
  doc.setFont('helvetica', 'bold');
  doc.text(letterhead?.headmasterName || 'Alkis Saputra, S.Pd., M.Kom.', 215, sigY + 26);
  doc.setFont('helvetica', 'normal');
  doc.text(letterhead?.headmasterNip || 'NIP. 19880530 201101 1 008', 215, sigY + 30);
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ExportService = {
  /**
   * Export daily/filtered attendance records to Excel with customizable columns
   */
  exportAttendanceToExcel(
    records: AttendanceRecord[],
    title: string = 'Rekap_Presensi_SMA_IT_AL_ITTIHAD',
    options?: Partial<ExportCustomOptions>
  ) {
    const data = records.map((r, index) => {
      const row: Record<string, string | number> = {
        No: index + 1,
        Tanggal: r.date,
        Waktu: r.time,
      };

      if (options?.includeNis !== false) row['NIS'] = r.studentNis;
      row['Nama Siswa'] = r.studentName;
      if (options?.includeClass !== false) row['Kelas'] = r.classId;
      row['Kategori Sesi'] = r.categoryName;
      row['Status'] = r.status.toUpperCase();
      row['Metode Absensi'] = r.method === 'qr_scan' ? 'Scan QR Code' : 'Input Manual';
      if (options?.includeNotes !== false) row['Keterangan'] = r.notes || '';
      row['Petugas'] = r.verifiedBy;

      return row;
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Presensi');
    XLSX.writeFile(workbook, `${title}_${new Date().toISOString().split('T')[0]}.xlsx`);
  },

  /**
   * Generate Monthly Attendance Matrix (Dates 1-31 x Students) Excel Blob
   * Empty dates are strictly blank (''), matching filtered category & selected students.
   */
  createMonthlyMatrixExcelBlob(
    students: Student[],
    records: AttendanceRecord[],
    year: number,
    month: number,
    className?: string,
    _categoryName?: string,
    letterhead?: LetterheadConfig,
    categoryId: string = 'all',
    selectedStudentIds?: string[],
    customLabel?: string
  ): { blob: Blob; fileName: string } {
    const targetStudents = resolveStudentsForExport(students, className, selectedStudentIds);
    const computed = computeStudentMonthMatrix(targetStudents, records, year, month, categoryId);

    const rows: Record<string, string | number>[] = computed.map((item, index) => {
      const rowObj: Record<string, string | number> = {
        No: index + 1,
        NIS: item.student.nis,
        'Nama Siswa': item.student.name,
        Kelas: item.student.classId,
      };

      for (let day = 1; day <= 31; day++) {
        rowObj[`Tgl ${day}`] = item.dayMap[day]?.code || '';
      }

      rowObj['Hadir (H)'] = item.hadir;
      rowObj['Terlambat (T)'] = item.terlambat;
      rowObj['Izin (I)'] = item.izin;
      rowObj['Sakit (S)'] = item.sakit;
      rowObj['Alpa (A)'] = item.alpa;
      rowObj['Total Hadir'] = item.effectivePresent;
      rowObj['% Kehadiran'] = item.totalRecorded > 0 ? `${item.percent}%` : '0%';

      return rowObj;
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, `Rekap ${MONTH_NAMES_ID[month - 1]}`);

    const scopeSuffix =
      customLabel ||
      (selectedStudentIds && selectedStudentIds.length === 1 && targetStudents[0]
        ? targetStudents[0].name.replace(/\s+/g, '_')
        : selectedStudentIds && selectedStudentIds.length > 0
        ? `${selectedStudentIds.length}_Siswa_Terpilih`
        : className && className !== 'all'
        ? className.replace(/\s+/g, '_')
        : 'Semua_Kelas');

    const fileName = `Rekap_${(letterhead?.schoolName || 'SMAIT').replace(/\s+/g, '_')}_${
      MONTH_NAMES_ID[month - 1]
    }_${year}_${scopeSuffix}.xlsx`;
    const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    return { blob, fileName };
  },

  /**
   * Export Monthly Attendance Matrix (Dates 1-31 x Students) to Excel
   */
  exportMonthlyMatrixToExcel(
    students: Student[],
    records: AttendanceRecord[],
    year: number,
    month: number,
    className?: string,
    categoryName?: string,
    letterhead?: LetterheadConfig,
    categoryId: string = 'all',
    selectedStudentIds?: string[],
    customLabel?: string
  ) {
    const { blob, fileName } = this.createMonthlyMatrixExcelBlob(
      students,
      records,
      year,
      month,
      className,
      categoryName,
      letterhead,
      categoryId,
      selectedStudentIds,
      customLabel
    );
    triggerBlobDownload(blob, fileName);
  },

  /**
   * Generate Official PDF Attendance Recap Blob with dates 1-31 + totals (blank '' when empty)
   */
  createMonthlyRecapPdfBlob(
    students: Student[],
    records: AttendanceRecord[],
    year: number,
    month: number,
    className: string = 'Semua Kelas',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig,
    options?: Partial<ExportCustomOptions>,
    categoryId: string = 'all',
    selectedStudentIds?: string[],
    customLabel?: string
  ): { blob: Blob; fileName: string } {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const monthLabel = MONTH_NAMES_ID[month - 1];
    const school = letterhead?.schoolName || 'SMA IT AL ITTIHAD';
    const targetStudents = resolveStudentsForExport(students, className, selectedStudentIds);
    const computed = computeStudentMonthMatrix(targetStudents, records, year, month, categoryId);

    const scopeLabel =
      customLabel ||
      (selectedStudentIds && selectedStudentIds.length === 1 && targetStudents[0]
        ? `${targetStudents[0].name} (${targetStudents[0].classId})`
        : selectedStudentIds && selectedStudentIds.length > 0
        ? `${selectedStudentIds.length} Siswa Terpilih`
        : className);

    drawLandscapeKop(
      doc,
      options?.reportTitle || 'LAPORAN REKAPITULASI KEHADIRAN SISWA BULANAN (TGL 1–31)',
      `Periode: ${monthLabel} ${year}   |   Cakupan: ${scopeLabel}   |   Sesi: ${categoryName}`,
      letterhead
    );

    const tableColumns: { header: string; dataKey: string }[] = [
      { header: 'No', dataKey: 'no' },
      { header: 'Nama Siswa', dataKey: 'name' },
    ];
    if (options?.includeClass !== false) {
      tableColumns.push({ header: 'Kls', dataKey: 'kelas' });
    }
    for (let d = 1; d <= 31; d++) {
      tableColumns.push({ header: String(d), dataKey: `d${d}` });
    }
    if (options?.includeHadir !== false) tableColumns.push({ header: 'H', dataKey: 'hadir' });
    if (options?.includeTerlambat !== false) tableColumns.push({ header: 'T', dataKey: 'terlambat' });
    if (options?.includeIzin !== false) tableColumns.push({ header: 'I', dataKey: 'izin' });
    if (options?.includeSakit !== false) tableColumns.push({ header: 'S', dataKey: 'sakit' });
    if (options?.includeAlpa !== false) tableColumns.push({ header: 'A', dataKey: 'alpa' });
    if (options?.includePercentage !== false) tableColumns.push({ header: '%', dataKey: 'persen' });

    const tableRows = computed.map((item, idx) => {
      const row: Record<string, string | number> = {
        no: idx + 1,
        name: `${item.student.name}\n${item.student.nis}`,
        kelas: item.student.classId,
      };
      for (let d = 1; d <= 31; d++) {
        row[`d${d}`] = item.dayMap[d]?.code || '';
      }
      row.hadir = item.hadir;
      row.terlambat = item.terlambat;
      row.izin = item.izin;
      row.sakit = item.sakit;
      row.alpa = item.alpa;
      row.persen = `${item.percent}%`;
      return row;
    });

    const columnStyles: Record<string, { cellWidth?: number; halign?: 'left' | 'center' | 'right'; fontStyle?: 'normal' | 'bold' }> = {
      no: { cellWidth: 6.5, halign: 'center' },
      name: { cellWidth: 31, halign: 'left' },
      kelas: { cellWidth: 9.5, halign: 'center' },
      hadir: { cellWidth: 5.8, halign: 'center', fontStyle: 'bold' },
      terlambat: { cellWidth: 5.8, halign: 'center', fontStyle: 'bold' },
      izin: { cellWidth: 5.8, halign: 'center', fontStyle: 'bold' },
      sakit: { cellWidth: 5.8, halign: 'center', fontStyle: 'bold' },
      alpa: { cellWidth: 5.8, halign: 'center', fontStyle: 'bold' },
      persen: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
    };
    for (let d = 1; d <= 31; d++) {
      columnStyles[`d${d}`] = { cellWidth: 5.0, halign: 'center' };
    }

    autoTable(doc, {
      startY: 50,
      columns: tableColumns,
      body: tableRows,
      theme: 'grid',
      styles: {
        fontSize: 6,
        cellPadding: 0.7,
        textColor: [30, 41, 59],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 6,
      },
      columnStyles,
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      margin: { left: 8, right: 8 },
    });

    drawLandscapeSignatures(doc, letterhead);

    const fileSuffix =
      customLabel ||
      (selectedStudentIds && selectedStudentIds.length === 1 && targetStudents[0]
        ? targetStudents[0].name.replace(/\s+/g, '_')
        : selectedStudentIds && selectedStudentIds.length > 0
        ? `${selectedStudentIds.length}_Siswa_Terpilih`
        : className.replace(/\s+/g, '_'));
    const fileName = `Laporan_Presensi_${school.replace(/\s+/g, '_')}_${monthLabel}_${year}_${fileSuffix}.pdf`;
    const blob = doc.output('blob');
    return { blob, fileName };
  },

  /**
   * Export Official PDF Attendance Recap with 1-31 columns & totals
   */
  exportMonthlyRecapPdf(
    students: Student[],
    records: AttendanceRecord[],
    year: number,
    month: number,
    className: string = 'Semua Kelas',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig,
    options?: Partial<ExportCustomOptions>,
    categoryId: string = 'all',
    selectedStudentIds?: string[],
    customLabel?: string
  ) {
    const { blob, fileName } = this.createMonthlyRecapPdfBlob(
      students,
      records,
      year,
      month,
      className,
      categoryName,
      letterhead,
      options,
      categoryId,
      selectedStudentIds,
      customLabel
    );
    triggerBlobDownload(blob, fileName);
  },

  /**
   * Generate Excel Blob in Per-Siswa Format (1 student, selected students, per class, or all students)
   */
  createBatchStudentsMonthRangeExcelBlob(
    targetStudents: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    scopeLabel: string = 'Per_Siswa',
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ): { blob: Blob; fileName: string } {
    const workbook = XLSX.utils.book_new();
    const first = periods[0];
    const last = periods[periods.length - 1];
    const rangeLabel =
      first && last
        ? `${MONTH_NAMES_ID[first.month - 1]} ${first.year} s.d. ${MONTH_NAMES_ID[last.month - 1]} ${last.year}`
        : '';

    const sanitizeSheetName = (raw: string, usedNames: Set<string>): string => {
      const cleaned = raw.replace(/[:\\/?*[\]]/g, '').trim() || 'Sheet';
      let base = cleaned.slice(0, 31);
      let candidate = base;
      let counter = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        const suffix = `_${counter}`;
        candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
        counter++;
      }
      usedNames.add(candidate.toLowerCase());
      return candidate;
    };

    const buildStudentSummaryStats = (st: Student) => {
      let totalH = 0;
      let totalT = 0;
      let totalI = 0;
      let totalS = 0;
      let totalA = 0;

      const monthRows: (string | number)[][] = periods.map((p, idx) => {
        const [comp] = computeStudentMonthMatrix([st], records, p.year, p.month, categoryId);
        totalH += comp.hadir;
        totalT += comp.terlambat;
        totalI += comp.izin;
        totalS += comp.sakit;
        totalA += comp.alpa;

        const dayCells: string[] = [];
        for (let d = 1; d <= 31; d++) {
          dayCells.push(comp.dayMap[d]?.code || '');
        }
        return [
          idx + 1,
          `${MONTH_NAMES_ID[p.month - 1]} ${p.year}`,
          ...dayCells,
          comp.hadir,
          comp.terlambat,
          comp.izin,
          comp.sakit,
          comp.alpa,
          comp.effectivePresent,
          comp.totalRecorded > 0 ? `${comp.percent}%` : '0%',
        ];
      });

      const grandRecorded = totalH + totalT + totalI + totalS + totalA;
      const grandPresent = totalH + totalT;
      const grandPercent = grandRecorded > 0 ? Math.round((grandPresent / grandRecorded) * 100) : 0;

      return {
        monthRows,
        totalH,
        totalT,
        totalI,
        totalS,
        totalA,
        grandRecorded,
        grandPresent,
        grandPercent,
      };
    };

    const colHeaderRow = [
      'No',
      'Bulan',
      ...Array.from({ length: 31 }, (_, i) => `Tgl ${i + 1}`),
      'H',
      'T',
      'I',
      'S',
      'A',
      'Total Hadir',
      '% Hadir',
    ];

    const usedSheetNames = new Set<string>();
    const schoolTitle = letterhead?.schoolName || 'SMA IT AL ITTIHAD';

    if (targetStudents.length === 1 && targetStudents[0]) {
      const st = targetStudents[0];
      const stats = buildStudentSummaryStats(st);
      const aoa: (string | number)[][] = [
        [schoolTitle, '', 'REKAPITULASI KEHADIRAN PER-SISWA (TGL 1–31)'],
        [`Nama: ${st.name}`, `NIS: ${st.nis}`, `Kelas: ${st.classId}`, `Periode: ${rangeLabel}`, `Sesi: ${categoryName}`],
        [],
        colHeaderRow,
        ...stats.monthRows,
        [
          '',
          'TOTAL AKUMULASI',
          ...Array.from({ length: 31 }, () => ''),
          stats.totalH,
          stats.totalT,
          stats.totalI,
          stats.totalS,
          stats.totalA,
          stats.grandPresent,
          `${stats.grandPercent}%`,
        ],
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(
        workbook,
        ws,
        sanitizeSheetName(`Rentang ${st.nis}`, usedSheetNames)
      );
      const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([arrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      return {
        blob,
        fileName: `Rekap_Siswa_${st.name.replace(/\s+/g, '_')}_${st.nis}.xlsx`,
      };
    }

    // Sheet 1: Combined Stacked Per-Siswa Format for all selected/class/all students
    const combinedAoa: (string | number)[][] = [
      [`${schoolTitle} — REKAPITULASI KEHADIRAN FORMAT PER-SISWA (TGL 1–31)`],
      [`Cakupan: ${scopeLabel}`, `Periode: ${rangeLabel}`, `Sesi: ${categoryName}`, `Jumlah Siswa: ${targetStudents.length}`],
      [],
    ];

    const summaryRows: Record<string, string | number>[] = [];
    const individualSheets: { name: string; aoa: (string | number)[][] }[] = [];

    targetStudents.forEach((st, sIdx) => {
      const stats = buildStudentSummaryStats(st);

      const studentBanner = [
        `${sIdx + 1}. ${st.name}`,
        `NIS: ${st.nis}`,
        `Kelas: ${st.classId}`,
        `Periode: ${rangeLabel}`,
        `Sesi: ${categoryName}`,
      ];
      const totalRow: (string | number)[] = [
        '',
        'TOTAL AKUMULASI',
        ...Array.from({ length: 31 }, () => ''),
        stats.totalH,
        stats.totalT,
        stats.totalI,
        stats.totalS,
        stats.totalA,
        stats.grandPresent,
        `${stats.grandPercent}%`,
      ];

      combinedAoa.push(studentBanner, colHeaderRow, ...stats.monthRows, totalRow, []);

      summaryRows.push({
        No: sIdx + 1,
        NIS: st.nis,
        'Nama Siswa': st.name,
        Kelas: st.classId,
        Periode: rangeLabel,
        'Hadir (H)': stats.totalH,
        'Terlambat (T)': stats.totalT,
        'Izin (I)': stats.totalI,
        'Sakit (S)': stats.totalS,
        'Alpa (A)': stats.totalA,
        'Total Hadir': stats.grandPresent,
        'Total Hari Terdata': stats.grandRecorded,
        '% Kehadiran': `${stats.grandPercent}%`,
      });

      if (targetStudents.length <= 40) {
        individualSheets.push({
          name: `${sIdx + 1}_${st.nis}_${st.name}`,
          aoa: [
            [schoolTitle, '', 'REKAPITULASI KEHADIRAN PER-SISWA (TGL 1–31)'],
            studentBanner,
            [],
            colHeaderRow,
            ...stats.monthRows,
            totalRow,
          ],
        });
      }
    });

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(combinedAoa),
      sanitizeSheetName('Format Per-Siswa', usedSheetNames)
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(summaryRows),
      sanitizeSheetName('Ringkasan Siswa', usedSheetNames)
    );
    individualSheets.forEach((item) => {
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.aoa_to_sheet(item.aoa),
        sanitizeSheetName(item.name, usedSheetNames)
      );
    });

    const safeScope = scopeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Banyak_Siswa';
    const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    return {
      blob,
      fileName: `Rekap_PerSiswa_${safeScope}_${targetStudents.length}_Siswa.xlsx`,
    };
  },

  /**
   * Export Batch Students (Selected / Class / All) in Per-Siswa Format to Excel
   */
  exportBatchStudentsMonthRangeToExcel(
    targetStudents: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    scopeLabel: string = 'Per_Siswa',
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ) {
    if (targetStudents.length === 0) return;
    const { blob, fileName } = this.createBatchStudentsMonthRangeExcelBlob(
      targetStudents,
      records,
      periods,
      scopeLabel,
      categoryId,
      categoryName,
      letterhead
    );
    triggerBlobDownload(blob, fileName);
  },

  /**
   * Export Single Student Selected Month Range (dates 1-31 per month + totals) to Excel
   */
  exportStudentMonthRangeToExcel(
    student: Student,
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ) {
    this.exportBatchStudentsMonthRangeToExcel(
      [student],
      records,
      periods,
      student.name,
      categoryId,
      categoryName,
      letterhead
    );
  },

  /**
   * Generate Official PDF Blob in Per-Siswa Format (1 page per student with Kop + 1-31 table + totals)
   */
  createBatchStudentsMonthRangePdfBlob(
    targetStudents: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    scopeLabel: string = 'Per_Siswa',
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ): { blob: Blob; fileName: string } {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const first = periods[0];
    const last = periods[periods.length - 1];
    const rangeLabel =
      first && last
        ? `${MONTH_NAMES_ID[first.month - 1]} ${first.year} – ${MONTH_NAMES_ID[last.month - 1]} ${last.year}`
        : '';

    const tableColumns: { header: string; dataKey: string }[] = [
      { header: 'Bulan', dataKey: 'bulan' },
    ];
    for (let d = 1; d <= 31; d++) {
      tableColumns.push({ header: String(d), dataKey: `d${d}` });
    }
    tableColumns.push(
      { header: 'H', dataKey: 'hadir' },
      { header: 'T', dataKey: 'terlambat' },
      { header: 'I', dataKey: 'izin' },
      { header: 'S', dataKey: 'sakit' },
      { header: 'A', dataKey: 'alpa' },
      { header: '%', dataKey: 'persen' }
    );

    const columnStyles: Record<
      string,
      { cellWidth?: number; halign?: 'left' | 'center' | 'right'; fontStyle?: 'normal' | 'bold' }
    > = {
      bulan: { cellWidth: 24, halign: 'left', fontStyle: 'bold' },
      hadir: { cellWidth: 6.2, halign: 'center', fontStyle: 'bold' },
      terlambat: { cellWidth: 6.2, halign: 'center', fontStyle: 'bold' },
      izin: { cellWidth: 6.2, halign: 'center', fontStyle: 'bold' },
      sakit: { cellWidth: 6.2, halign: 'center', fontStyle: 'bold' },
      alpa: { cellWidth: 6.2, halign: 'center', fontStyle: 'bold' },
      persen: { cellWidth: 9.5, halign: 'center', fontStyle: 'bold' },
    };
    for (let d = 1; d <= 31; d++) {
      columnStyles[`d${d}`] = { cellWidth: 5.5, halign: 'center' };
    }

    targetStudents.forEach((student, idx) => {
      if (idx > 0) {
        doc.addPage();
      }

      drawLandscapeKop(
        doc,
        'REKAPITULASI KEHADIRAN PER SISWA (RENTANG BULAN · TGL 1–31)',
        `Nama: ${student.name} (NIS: ${student.nis} · Kelas: ${student.classId})   |   Periode: ${rangeLabel}   |   Sesi: ${categoryName}`,
        letterhead
      );

      let totalH = 0;
      let totalT = 0;
      let totalI = 0;
      let totalS = 0;
      let totalA = 0;

      const tableRows: Record<string, string | number>[] = periods.map((p) => {
        const [comp] = computeStudentMonthMatrix([student], records, p.year, p.month, categoryId);
        totalH += comp.hadir;
        totalT += comp.terlambat;
        totalI += comp.izin;
        totalS += comp.sakit;
        totalA += comp.alpa;

        const row: Record<string, string | number> = {
          bulan: `${MONTH_NAMES_ID[p.month - 1].slice(0, 3)} ${p.year}`,
        };
        for (let d = 1; d <= 31; d++) {
          row[`d${d}`] = comp.dayMap[d]?.code || '';
        }
        row.hadir = comp.hadir;
        row.terlambat = comp.terlambat;
        row.izin = comp.izin;
        row.sakit = comp.sakit;
        row.alpa = comp.alpa;
        row.persen = `${comp.percent}%`;
        return row;
      });

      const grandRecorded = totalH + totalT + totalI + totalS + totalA;
      const grandPresent = totalH + totalT;
      const grandPercent = grandRecorded > 0 ? Math.round((grandPresent / grandRecorded) * 100) : 0;

      const totalRow: Record<string, string | number> = { bulan: 'TOTAL' };
      for (let d = 1; d <= 31; d++) totalRow[`d${d}`] = '';
      totalRow.hadir = totalH;
      totalRow.terlambat = totalT;
      totalRow.izin = totalI;
      totalRow.sakit = totalS;
      totalRow.alpa = totalA;
      totalRow.persen = `${grandPercent}%`;
      tableRows.push(totalRow);

      autoTable(doc, {
        startY: 50,
        columns: tableColumns,
        body: tableRows,
        theme: 'grid',
        styles: {
          fontSize: 6.2,
          cellPadding: 0.8,
          textColor: [30, 41, 59],
          valign: 'middle',
        },
        headStyles: {
          fillColor: [6, 95, 70],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          halign: 'center',
          fontSize: 6.2,
        },
        columnStyles,
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 8, right: 8 },
      });

      drawLandscapeSignatures(doc, letterhead);
    });

    const fileName =
      targetStudents.length === 1 && targetStudents[0]
        ? `Rekap_Rentang_${targetStudents[0].name.replace(/\s+/g, '_')}_${targetStudents[0].nis}.pdf`
        : `Rekap_PerSiswa_${scopeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${targetStudents.length}_Siswa.pdf`;

    const blob = doc.output('blob');
    return { blob, fileName };
  },

  /**
   * Export Batch Students (Selected / Class / All) in Per-Siswa Format to PDF
   */
  exportBatchStudentsMonthRangePdf(
    targetStudents: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    scopeLabel: string = 'Per_Siswa',
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ) {
    if (targetStudents.length === 0) return;
    const { blob, fileName } = this.createBatchStudentsMonthRangePdfBlob(
      targetStudents,
      records,
      periods,
      scopeLabel,
      categoryId,
      categoryName,
      letterhead
    );
    triggerBlobDownload(blob, fileName);
  },

  /**
   * Export Per-Student Selected Month Range (dates 1-31 per month + totals) to PDF
   */
  exportStudentMonthRangePdf(
    student: Student,
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    categoryId: string = 'all',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig
  ) {
    this.exportBatchStudentsMonthRangePdf(
      [student],
      records,
      periods,
      student.name,
      categoryId,
      categoryName,
      letterhead
    );
  },

  /**
   * Export Multi-Month (Semester / Annual) Excel Workbook:
   * - Sheet 1: Ringkasan Total Semester/Tahunan per siswa
   * - Sheet 2..N: Matriks Tgl 1-31 per bulan (blank '' if no data)
   */
  exportPeriodMatrixToExcel(
    students: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    periodTitle: string,
    className?: string,
    categoryId: string = 'all',
    selectedStudentIds?: string[]
  ) {
    const targetStudents = resolveStudentsForExport(students, className, selectedStudentIds);
    const workbook = XLSX.utils.book_new();

    const summaryAccumulator = new Map<
      string,
      { student: Student; h: number; t: number; i: number; s: number; a: number }
    >();
    targetStudents.forEach((st) => {
      summaryAccumulator.set(st.id, { student: st, h: 0, t: 0, i: 0, s: 0, a: 0 });
    });

    const monthlySheets: { name: string; rows: Record<string, string | number>[] }[] = [];

    periods.forEach((p) => {
      const compList = computeStudentMonthMatrix(targetStudents, records, p.year, p.month, categoryId);
      const monthRows = compList.map((item, idx) => {
        const acc = summaryAccumulator.get(item.student.id);
        if (acc) {
          acc.h += item.hadir;
          acc.t += item.terlambat;
          acc.i += item.izin;
          acc.s += item.sakit;
          acc.a += item.alpa;
        }
        const rowObj: Record<string, string | number> = {
          No: idx + 1,
          NIS: item.student.nis,
          'Nama Siswa': item.student.name,
          Kelas: item.student.classId,
        };
        for (let day = 1; day <= 31; day++) {
          rowObj[`Tgl ${day}`] = item.dayMap[day]?.code || '';
        }
        rowObj['Hadir (H)'] = item.hadir;
        rowObj['Terlambat (T)'] = item.terlambat;
        rowObj['Izin (I)'] = item.izin;
        rowObj['Sakit (S)'] = item.sakit;
        rowObj['Alpa (A)'] = item.alpa;
        rowObj['Total Hadir'] = item.effectivePresent;
        rowObj['% Kehadiran'] = item.totalRecorded > 0 ? `${item.percent}%` : '0%';
        return rowObj;
      });
      const sheetName = `${MONTH_NAMES_ID[p.month - 1].slice(0, 3)} ${p.year}`.slice(0, 31);
      monthlySheets.push({ name: sheetName, rows: monthRows });
    });

    const summaryRows = Array.from(summaryAccumulator.values()).map((acc, idx) => {
      const totalRec = acc.h + acc.t + acc.i + acc.s + acc.a;
      const present = acc.h + acc.t;
      const pct = totalRec > 0 ? Math.round((present / totalRec) * 100) : 0;
      return {
        No: idx + 1,
        NIS: acc.student.nis,
        'Nama Siswa': acc.student.name,
        Kelas: acc.student.classId,
        Periode: periodTitle,
        'Hadir (H)': acc.h,
        'Terlambat (T)': acc.t,
        'Izin (I)': acc.i,
        'Sakit (S)': acc.s,
        'Alpa (A)': acc.a,
        'Total Hadir': present,
        'Total Hari Terdata': totalRec,
        '% Kehadiran': `${pct}%`,
      };
    });

    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'Ringkasan Total');
    monthlySheets.forEach((ms) => {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(ms.rows), ms.name);
    });

    const safeTitle = periodTitle.replace(/[^a-zA-Z0-9_-]+/g, '_');
    XLSX.writeFile(workbook, `Rekap_${safeTitle}.xlsx`);
  },

  /**
   * Export Multi-Month (Semester / Annual) PDF including Summary + Monthly 1-31 Matrices
   */
  exportPeriodMatrixPdf(
    students: Student[],
    records: AttendanceRecord[],
    periods: { year: number; month: number }[],
    periodTitle: string,
    className: string = 'Semua Kelas',
    categoryName: string = 'Semua Sesi',
    letterhead?: LetterheadConfig,
    categoryId: string = 'all',
    selectedStudentIds?: string[]
  ) {
    const targetStudents = resolveStudentsForExport(students, className, selectedStudentIds);
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const accMap = new Map<
      string,
      { student: Student; h: number; t: number; i: number; s: number; a: number }
    >();
    targetStudents.forEach((st) => accMap.set(st.id, { student: st, h: 0, t: 0, i: 0, s: 0, a: 0 }));

    const perMonthComputed = periods.map((p) => {
      const list = computeStudentMonthMatrix(targetStudents, records, p.year, p.month, categoryId);
      list.forEach((item) => {
        const acc = accMap.get(item.student.id);
        if (acc) {
          acc.h += item.hadir;
          acc.t += item.terlambat;
          acc.i += item.izin;
          acc.s += item.sakit;
          acc.a += item.alpa;
        }
      });
      return { period: p, list };
    });

    // Page 1: Summary totals across semester/year
    drawLandscapeKop(
      doc,
      `RINGKASAN REKAPITULASI KEHADIRAN — ${periodTitle.toUpperCase()}`,
      `Rombel: ${className}   |   Sesi: ${categoryName}   |   Jumlah Siswa: ${targetStudents.length}`,
      letterhead
    );

    const summaryCols = [
      { header: 'No', dataKey: 'no' },
      { header: 'NIS', dataKey: 'nis' },
      { header: 'Nama Siswa', dataKey: 'name' },
      { header: 'Kelas', dataKey: 'kelas' },
      { header: 'Hadir (H)', dataKey: 'h' },
      { header: 'Terlambat (T)', dataKey: 't' },
      { header: 'Izin (I)', dataKey: 'i' },
      { header: 'Sakit (S)', dataKey: 's' },
      { header: 'Alpa (A)', dataKey: 'a' },
      { header: 'Total Hadir', dataKey: 'totalHadir' },
      { header: '% Hadir', dataKey: 'persen' },
    ];
    const summaryRows = Array.from(accMap.values()).map((acc, idx) => {
      const rec = acc.h + acc.t + acc.i + acc.s + acc.a;
      const present = acc.h + acc.t;
      const pct = rec > 0 ? Math.round((present / rec) * 100) : 0;
      return {
        no: idx + 1,
        nis: acc.student.nis,
        name: acc.student.name,
        kelas: acc.student.classId,
        h: acc.h,
        t: acc.t,
        i: acc.i,
        s: acc.s,
        a: acc.a,
        totalHadir: present,
        persen: `${pct}%`,
      };
    });

    autoTable(doc, {
      startY: 50,
      columns: summaryCols,
      body: summaryRows,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 1.8, textColor: [30, 41, 59] },
      headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], halign: 'center' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 10, right: 10 },
    });

    // Subsequent pages: per-month 1-31 matrix
    const matCols: { header: string; dataKey: string }[] = [
      { header: 'No', dataKey: 'no' },
      { header: 'Nama Siswa', dataKey: 'name' },
      { header: 'Kls', dataKey: 'kelas' },
    ];
    for (let d = 1; d <= 31; d++) matCols.push({ header: String(d), dataKey: `d${d}` });
    matCols.push(
      { header: 'H', dataKey: 'h' },
      { header: 'T', dataKey: 't' },
      { header: 'I', dataKey: 'i' },
      { header: 'S', dataKey: 's' },
      { header: 'A', dataKey: 'a' },
      { header: '%', dataKey: 'pct' }
    );

    const matColStyles: Record<string, { cellWidth?: number; halign?: 'left' | 'center' }> = {
      no: { cellWidth: 6.5, halign: 'center' },
      name: { cellWidth: 31, halign: 'left' },
      kelas: { cellWidth: 9.5, halign: 'center' },
      h: { cellWidth: 5.8, halign: 'center' },
      t: { cellWidth: 5.8, halign: 'center' },
      i: { cellWidth: 5.8, halign: 'center' },
      s: { cellWidth: 5.8, halign: 'center' },
      a: { cellWidth: 5.8, halign: 'center' },
      pct: { cellWidth: 9, halign: 'center' },
    };
    for (let d = 1; d <= 31; d++) matColStyles[`d${d}`] = { cellWidth: 5.0, halign: 'center' };

    perMonthComputed.forEach(({ period, list }) => {
      doc.addPage();
      drawLandscapeKop(
        doc,
        `MATRIKS KEHADIRAN BULAN ${MONTH_NAMES_ID[period.month - 1].toUpperCase()} ${period.year}`,
        `${periodTitle}   |   Rombel: ${className}   |   Sesi: ${categoryName}`,
        letterhead
      );
      const rows = list.map((item, idx) => {
        const r: Record<string, string | number> = {
          no: idx + 1,
          name: item.student.name,
          kelas: item.student.classId,
        };
        for (let d = 1; d <= 31; d++) r[`d${d}`] = item.dayMap[d]?.code || '';
        r.h = item.hadir;
        r.t = item.terlambat;
        r.i = item.izin;
        r.s = item.sakit;
        r.a = item.alpa;
        r.pct = `${item.percent}%`;
        return r;
      });
      autoTable(doc, {
        startY: 50,
        columns: matCols,
        body: rows,
        theme: 'grid',
        styles: { fontSize: 6, cellPadding: 0.7, textColor: [30, 41, 59] },
        headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], halign: 'center', fontSize: 6 },
        columnStyles: matColStyles,
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 8, right: 8 },
      });
    });

    drawLandscapeSignatures(doc, letterhead);
    const safeTitle = periodTitle.replace(/[^a-zA-Z0-9_-]+/g, '_');
    doc.save(`Laporan_${safeTitle}.pdf`);
  },

  /**
   * Export Single Student Academic Year Attendance Transcript to Excel
   */
  exportSingleStudentYearToExcel(
    student: Student,
    monthlyBreakdown: {
      monthName: string;
      monthNumber: number;
      hadir: number;
      terlambat: number;
      izin: number;
      sakit: number;
      alpa: number;
      totalDays: number;
      percent: number;
    }[],
    academicYear: string,
    _letterhead?: LetterheadConfig
  ) {
    const data = monthlyBreakdown.map((m, idx) => ({
      No: idx + 1,
      Bulan: m.monthName,
      'Hadir (H)': m.hadir,
      'Terlambat (T)': m.terlambat,
      'Izin (I)': m.izin,
      'Sakit (S)': m.sakit,
      'Alpa (A)': m.alpa,
      'Total Hari': m.totalDays,
      '% Kehadiran': `${m.percent}%`,
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, `Transkrip ${student.nis}`);
    XLSX.writeFile(
      workbook,
      `Transkrip_Presensi_Tahunan_${student.name.replace(/\s+/g, '_')}_${academicYear.replace(
        '/',
        '-'
      )}.xlsx`
    );
  },

  /**
   * Export Master Student List to Excel
   */
  exportStudentsToExcel(students: Student[]) {
    const data = students.map((s, idx) => ({
      No: idx + 1,
      NIS: s.nis,
      NISN: s.nisn,
      'Nama Lengkap': s.name,
      'Jenis Kelamin': s.gender === 'L' ? 'Laki-laki' : 'Perempuan',
      Kelas: s.classId,
      'Nama Orang Tua / Wali': s.parentName,
      'No. WhatsApp Wali': s.parentPhone,
      Alamat: s.address || '-',
      'Kode QR': (s.nis || s.qrCodeData || '').trim(),
      Status: s.status === 'lulus' ? 'SUDAH LULUS' : s.status.toUpperCase(),
      'Tahun Lulus': s.status === 'lulus' ? s.graduationYear || '-' : '-',
      'Keterangan Kelulusan': s.status === 'lulus' ? s.graduationNote || '-' : '-',
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Siswa');
    XLSX.writeFile(
      workbook,
      `Data_Siswa_SMA_IT_AL_ITTIHAD_${new Date().toISOString().split('T')[0]}.xlsx`
    );
  },

  /**
   * Generate Blank Sample Excel for Bulk Import
   */
  downloadBulkImportTemplate() {
    const sampleData = [
      {
        NIS: '242510119',
        NISN: '0071234599',
        'Nama Siswa': 'Fathan Robbani',
        'Jenis Kelamin (L/P)': 'L',
        Kelas: 'XII 1',
        'Nama Orang Tua': 'H. Robbani',
        'No WhatsApp Ortu': '081234567890',
        Alamat: 'Pekanbaru, Riau',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Siswa');
    XLSX.writeFile(workbook, 'Template_Import_Siswa_SMAIT_AlIttihad.xlsx');
  },

  /**
   * Export Master Teacher List to Excel
   */
  exportTeachersToExcel(teachers: Teacher[]) {
    const data = teachers.map((t, idx) => ({
      No: idx + 1,
      'No Badge': t.badgeNumber,
      'NIP / NIY': t.nip || '-',
      'Nama Guru': t.name,
      'Jenis Kelamin': t.gender === 'L' ? 'Laki-laki' : 'Perempuan',
      'Mata Pelajaran yang Diampu': (t.subjects || []).join(', ') || '-',
      'Jabatan / Tugas': t.position || '-',
      'Kelas Binaan': t.assignedClassId || '-',
      'No. HP / WhatsApp': t.phone || '-',
      Email: t.email || '-',
      Alamat: t.address || '-',
      Status: t.status.toUpperCase(),
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Guru');
    XLSX.writeFile(
      workbook,
      `Data_Guru_SMA_IT_AL_ITTIHAD_${new Date().toISOString().split('T')[0]}.xlsx`
    );
  },

  /**
   * Download Sample Excel for Bulk Import Teachers
   */
  downloadTeacherBulkImportTemplate() {
    const sampleData = [
      {
        'No Badge': 'GR-1001',
        'NIP / NIY': '199004122018011002',
        'Nama Guru': 'Ustadz Muhammad Yusuf, S.Pd.',
        'Jenis Kelamin (L/P)': 'L',
        'Mata Pelajaran yang Diampu': 'Matematika, Informatika',
        'Jabatan / Tugas': 'Guru Mapel & Wali Kelas',
        'Kelas Binaan': 'X 1',
        'No WhatsApp': '081234567890',
        Email: 'yusuf@alittihad.sch.id',
        Alamat: 'Pekanbaru, Riau',
        Status: 'aktif',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Guru');
    XLSX.writeFile(workbook, 'Template_Import_Guru_SMAIT_AlIttihad.xlsx');
  },

  /**
   * Download pre-filled Excel template for per-student personal announcements / grades
   */
  downloadStudentAnnouncementTemplate(
    students: Student[],
    personalAnnouncements: Record<string, StudentPersonalAnnouncement> = {}
  ) {
    const rows =
      students.length > 0
        ? students.map((s) => {
            const existing = personalAnnouncements[s.id];
            return {
              NIS: s.nis,
              'Nama Siswa': s.name,
              Kelas: s.classId,
              'Judul Pengumuman': existing?.title || 'Informasi Nilai & Catatan Wali',
              'Isi Pengumuman / Nilai Pribadi': existing?.content || '',
            };
          })
        : [
            {
              NIS: '242510001',
              'Nama Siswa': 'Contoh Siswa',
              Kelas: 'XII 1',
              'Judul Pengumuman': 'Nilai Ujian Tengah Semester',
              'Isi Pengumuman / Nilai Pribadi':
                'Tahfidz: 92, Matematika: 88. Pertahankan prestasi ananda.',
            },
          ];

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Pengumuman Siswa');
    XLSX.writeFile(workbook, 'Template_Pengumuman_Pribadi_Siswa.xlsx');
  },

  /**
   * Export Single Student Academic Year Attendance Report to PDF
   */
  exportSingleStudentYearPdf(
    student: Student,
    monthlyBreakdown: {
      monthName: string;
      monthNumber: number;
      hadir: number;
      terlambat: number;
      izin: number;
      sakit: number;
      alpa: number;
      totalDays: number;
      percent: number;
    }[],
    academicYear: string,
    letterhead?: LetterheadConfig
  ) {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const yayasan = letterhead?.yayasanName || 'YAYASAN KESATUAN PENDIDIKAN ISLAM AL ITTIHAD';
    const school = letterhead?.schoolName || 'SMA IT AL ITTIHAD';
    const motto = letterhead?.motto || 'Alquran Akhlak Prestasi';
    const address =
      letterhead?.address || 'Kompleks Chevron Rumbai, Lembah Damai, Pekanbaru, Riau';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(6, 95, 70);
    doc.text(yayasan.toUpperCase(), 105, 14, { align: 'center' });

    doc.setFontSize(15);
    doc.setTextColor(4, 120, 87);
    doc.text(school.toUpperCase(), 105, 20, { align: 'center' });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text(`Motto: "${motto}"`, 105, 25, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(address, 105, 29, { align: 'center' });

    doc.setDrawColor(4, 120, 87);
    doc.setLineWidth(1.2);
    doc.line(14, 33, 196, 33);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.4);
    doc.line(14, 34.5, 196, 34.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(30, 41, 59);
    doc.text('TRANSKRIP REKAPITULASI KEHADIRAN SISWA TAHUNAN', 105, 42, { align: 'center' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Tahun Ajaran ${academicYear}`, 105, 47, { align: 'center' });

    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, 52, 182, 24, 2, 2, 'FD');

    doc.setFontSize(9);
    doc.text('Nama Siswa', 20, 58);
    doc.text(`:  ${student.name}`, 55, 58);
    doc.text('NIS / NISN', 20, 64);
    doc.text(`:  ${student.nis} / ${student.nisn}`, 55, 64);
    doc.text('Kelas / Rombel', 20, 70);
    doc.text(`:  ${student.classId}`, 55, 70);

    doc.text('Nama Wali', 120, 58);
    doc.text(`:  ${student.parentName}`, 148, 58);
    doc.text('WhatsApp Wali', 120, 64);
    doc.text(`:  ${student.parentPhone}`, 148, 64);
    doc.text('Status Siswa', 120, 70);
    doc.text(
      `:  ${
        student.status === 'lulus'
          ? `SUDAH LULUS${student.graduationYear ? ` (${student.graduationYear})` : ''}`
          : student.status.toUpperCase()
      }`,
      148,
      70
    );

    const columns = [
      { header: 'No', dataKey: 'no' },
      { header: 'Bulan', dataKey: 'bulan' },
      { header: 'Hadir (H)', dataKey: 'hadir' },
      { header: 'Terlambat (T)', dataKey: 'terlambat' },
      { header: 'Izin (I)', dataKey: 'izin' },
      { header: 'Sakit (S)', dataKey: 'sakit' },
      { header: 'Alpa (A)', dataKey: 'alpa' },
      { header: '% Kehadiran', dataKey: 'persen' },
    ];

    let sumHadir = 0;
    let sumTerlambat = 0;
    let sumIzin = 0;
    let sumSakit = 0;
    let sumAlpa = 0;

    const rows: Record<string, string | number>[] = monthlyBreakdown.map((m, idx) => {
      sumHadir += m.hadir;
      sumTerlambat += m.terlambat;
      sumIzin += m.izin;
      sumSakit += m.sakit;
      sumAlpa += m.alpa;

      return {
        no: idx + 1,
        bulan: m.monthName,
        hadir: m.hadir,
        terlambat: m.terlambat,
        izin: m.izin,
        sakit: m.sakit,
        alpa: m.alpa,
        persen: `${m.percent}%`,
      };
    });

    const totalDaysRecorded = sumHadir + sumTerlambat + sumIzin + sumSakit + sumAlpa;
    const effectivePresent = sumHadir + sumTerlambat;
    const overallPercentage =
      totalDaysRecorded > 0 ? Math.round((effectivePresent / totalDaysRecorded) * 100) : 0;

    rows.push({
      no: '-',
      bulan: 'TOTAL AKUMULASI',
      hadir: sumHadir,
      terlambat: sumTerlambat,
      izin: sumIzin,
      sakit: sumSakit,
      alpa: sumAlpa,
      persen: `${overallPercentage}%`,
    });

    autoTable(doc, {
      startY: 81,
      columns,
      body: rows,
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
      },
      columnStyles: {
        no: { halign: 'center', cellWidth: 10 },
        bulan: { cellWidth: 40 },
        hadir: { halign: 'center', cellWidth: 22 },
        terlambat: { halign: 'center', cellWidth: 24 },
        izin: { halign: 'center', cellWidth: 20 },
        sakit: { halign: 'center', cellWidth: 20 },
        alpa: { halign: 'center', cellWidth: 20 },
        persen: { halign: 'center', cellWidth: 26, fontStyle: 'bold' },
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      margin: { left: 14, right: 14 },
    });

    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    const todayFormatted = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    doc.setFontSize(8.5);
    doc.text('Mengetahui,', 25, finalY);
    doc.text('Wali Kelas / Guru Piket', 25, finalY + 5);
    doc.setFont('helvetica', 'bold');
    doc.text(letterhead?.counselorName || 'Ustadz Ahmad Fauzi, Lc.', 25, finalY + 26);
    doc.setFont('helvetica', 'normal');
    doc.text(letterhead?.counselorNiy || 'NIY. 201208 1 042', 25, finalY + 30);

    doc.text(`Pekanbaru, ${todayFormatted}`, 130, finalY);
    doc.text('Kepala Sekolah', 130, finalY + 5);
    doc.setFont('helvetica', 'bold');
    doc.text(letterhead?.headmasterName || 'Alkis Saputra, S.Pd., M.Kom.', 130, finalY + 26);
    doc.setFont('helvetica', 'normal');
    doc.text(letterhead?.headmasterNip || 'NIP. 19880530 201101 1 008', 130, finalY + 30);

    doc.save(
      `Transkrip_Presensi_${student.name.replace(/\s+/g, '_')}_${academicYear.replace('/', '-')}.pdf`
    );
  },

  /**
   * Export neat, cut-ready Student QR ID Cards onto A4 Portrait PDF (2 columns x 4 rows = 8 cards/page)
   */
  async exportStudentCardsPdf(
    students: Student[],
    letterhead?: LetterheadConfig,
    fileName?: string,
    cardOptions?: Partial<StudentCardPrintOptions>
  ): Promise<void> {
    if (students.length === 0) return;

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const codeMode: StudentCardCodeMode = cardOptions?.codeMode || 'both';
    const vis: StudentCardVisibleFields = {
      ...DEFAULT_CARD_VISIBLE_FIELDS,
      ...(cardOptions?.visibleFields || {}),
    };
    const schoolName = (
      cardOptions?.schoolTitle?.trim() ||
      letterhead?.schoolName ||
      'SMA IT AL ITTIHAD'
    ).toUpperCase();
    const cardSubtitle = (
      cardOptions?.cardSubtitle?.trim() ||
      'KARTU TANDA SISWA & PRESENSI DIGITAL'
    ).toUpperCase();
    const cityLabel = (cardOptions?.cityLabel?.trim() || 'PEKANBARU - RIAU').toUpperCase();
    const motto = cardOptions?.mottoText?.trim() || letterhead?.motto || 'Alquran Akhlak Prestasi';

    const marginX = 12;
    const marginY = 11;
    const cardW = 89;
    const cardH = 64;
    const gapX = 8;
    const gapY = 5;
    const cardsPerPage = 8;
    const totalPages = Math.ceil(students.length / cardsPerPage);

    const qrUrls =
      codeMode !== 'barcode'
        ? await Promise.all(
            students.map((s) =>
              QRCode.toDataURL((s.nis || s.qrCodeData || '').trim(), {
                width: 320,
                margin: 1,
                errorCorrectionLevel: 'H',
                color: { dark: '#064e3b', light: '#ffffff' },
              })
            )
          )
        : students.map(() => '');

    const barcodeUrls =
      codeMode !== 'qr'
        ? students.map((s) => {
            const codeVal = (s.nis || s.qrCodeData || '').trim();
            if (!codeVal || typeof document === 'undefined') return '';
            try {
              const canvas = document.createElement('canvas');
              JsBarcode(canvas, codeVal, {
                format: 'CODE128',
                width: codeMode === 'barcode' ? 2.4 : 2,
                height: codeMode === 'barcode' ? 56 : 44,
                displayValue: false,
                margin: 4,
                lineColor: '#064e3b',
                background: '#ffffff',
              });
              return canvas.toDataURL('image/png');
            } catch {
              return '';
            }
          })
        : students.map(() => '');

    const drawPageFooter = (pageNum: number) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${schoolName} — Kartu Presensi QR & Barcode Digital (Cetak ukuran 100% pada kertas A4) • Halaman ${pageNum} / ${totalPages}`,
        105,
        292.5,
        { align: 'center' }
      );
    };

    const hasTopHeader = vis.schoolHeader || vis.cardSubtitle;
    const hasBottomFooter = (vis.motto && Boolean(motto)) || (vis.cityLabel && Boolean(cityLabel));

    students.forEach((student, idx) => {
      const pageIndex = Math.floor(idx / cardsPerPage);
      const posOnPage = idx % cardsPerPage;

      if (idx > 0 && posOnPage === 0) {
        doc.addPage();
      }

      if (posOnPage === 0) {
        drawPageFooter(pageIndex + 1);
      }

      const col = posOnPage % 2;
      const row = Math.floor(posOnPage / 2);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([1.5, 1.5], 0);
      doc.rect(x - 1, y - 1, cardW + 2, cardH + 2);
      doc.setLineDashPattern([], 0);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(6, 95, 70);
      doc.setLineWidth(0.5);
      doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

      if (hasTopHeader) {
        doc.setFillColor(6, 95, 70);
        doc.roundedRect(x, y, cardW, 13, 2.5, 2.5, 'F');
        doc.rect(x, y + 9, cardW, 4, 'F');

        doc.setFillColor(217, 119, 6);
        doc.rect(x, y + 13, cardW, 1.1, 'F');

        if (vis.schoolHeader) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.8);
          doc.setTextColor(255, 255, 255);
          doc.text(schoolName, x + cardW / 2, y + (vis.cardSubtitle ? 5.8 : 8.2), {
            align: 'center',
          });
        }

        if (vis.cardSubtitle) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.4);
          doc.setTextColor(253, 230, 138);
          doc.text(cardSubtitle, x + cardW / 2, y + (vis.schoolHeader ? 10.2 : 8.2), {
            align: 'center',
          });
        }
      } else {
        doc.setFillColor(6, 95, 70);
        doc.roundedRect(x, y, cardW, 3.2, 2.5, 2.5, 'F');
        doc.rect(x, y + 1.5, cardW, 1.7, 'F');
        doc.setFillColor(217, 119, 6);
        doc.rect(x, y + 3.2, cardW, 0.9, 'F');
      }

      const contentTopY = hasTopHeader ? y + 17.5 : y + 8;
      const contentBottomLimit = hasBottomFooter ? y + cardH - 8.8 : y + cardH - 3.5;

      if (codeMode === 'barcode') {
        const infoX = x + 5;
        const infoMaxW = cardW - 10;
        let cursorY = contentTopY;

        const rightMetaParts: string[] = [];
        if (vis.nis) rightMetaParts.push(`NIS: ${student.nis}`);
        if (vis.nisn) rightMetaParts.push(`NISN: ${student.nisn || '-'}`);
        if (vis.gender) rightMetaParts.push(student.gender === 'L' ? 'L' : 'P');

        if (vis.classBadge) {
          const classLabel = `KELAS ${student.classId}`;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.2);
          const badgeW = Math.min(infoMaxW, doc.getTextWidth(classLabel) + 6);
          doc.setFillColor(209, 250, 229);
          doc.setDrawColor(16, 185, 129);
          doc.setLineWidth(0.25);
          doc.roundedRect(infoX, cursorY - 1, badgeW, 5, 1.2, 1.2, 'FD');
          doc.setTextColor(6, 95, 70);
          doc.text(classLabel, infoX + badgeW / 2, cursorY + 2.5, { align: 'center' });
        }

        if (rightMetaParts.length > 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(71, 85, 105);
          doc.text(
            rightMetaParts.join('  •  '),
            vis.classBadge ? x + cardW - 5 : infoX,
            cursorY + 2.5,
            { align: vis.classBadge ? 'right' : 'left' }
          );
        }

        if (vis.classBadge || rightMetaParts.length > 0) {
          cursorY += 9.2;
        }

        if (vis.studentName) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(15, 23, 42);
          const nameLines = doc.splitTextToSize(student.name, infoMaxW) as string[];
          doc.text(nameLines.slice(0, 1), infoX, cursorY);
          cursorY += 5.2;
        }

        if (barcodeUrls[idx]) {
          const bcW = 70;
          const labelExtra = vis.codeLabel ? 7 : 3;
          const bcH = Math.min(16, Math.max(10.5, contentBottomLimit - cursorY - labelExtra - 1));
          const bcX = x + (cardW - bcW) / 2;
          const bcY = cursorY + 1;
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.3);
          doc.roundedRect(bcX - 2, bcY - 1.5, bcW + 4, bcH + labelExtra, 1.5, 1.5, 'FD');
          doc.addImage(barcodeUrls[idx], 'PNG', bcX, bcY, bcW, bcH);
          if (vis.codeLabel) {
            doc.setFont('courier', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(6, 78, 59);
            doc.text(student.nis, x + cardW / 2, bcY + bcH + 3.8, { align: 'center' });
          }
        }
      } else {
        const qrBoxX = x + 4.5;
        const qrBoxY = contentTopY;
        const qrSize = codeMode === 'qr' ? 30.5 : 29;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.3);
        doc.roundedRect(qrBoxX, qrBoxY, qrSize + 2, qrSize + 2, 1.5, 1.5, 'FD');
        if (qrUrls[idx]) {
          doc.addImage(qrUrls[idx], 'PNG', qrBoxX + 1, qrBoxY + 1, qrSize, qrSize);
        }

        if (vis.codeLabel) {
          doc.setFont('courier', 'bold');
          doc.setFontSize(6.2);
          doc.setTextColor(6, 78, 59);
          doc.text(student.nis, qrBoxX + (qrSize + 2) / 2, qrBoxY + qrSize + 5.2, {
            align: 'center',
          });
        }

        const infoX = qrBoxX + qrSize + 5.5;
        const infoMaxW = cardW - (infoX - x) - 4;
        let infoY = contentTopY;

        if (vis.classBadge) {
          const classLabel = `KELAS ${student.classId}`;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.2);
          const badgeW = Math.min(infoMaxW, doc.getTextWidth(classLabel) + 6);
          doc.setFillColor(209, 250, 229);
          doc.setDrawColor(16, 185, 129);
          doc.setLineWidth(0.25);
          doc.roundedRect(infoX, infoY, badgeW, 5.2, 1.2, 1.2, 'FD');
          doc.setTextColor(6, 95, 70);
          doc.text(classLabel, infoX + badgeW / 2, infoY + 3.6, { align: 'center' });
          infoY += 9.8;
        } else {
          infoY += 3.2;
        }

        if (vis.studentName) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(15, 23, 42);
          const nameLines = doc.splitTextToSize(student.name, infoMaxW) as string[];
          const visibleNameLines = nameLines.slice(0, 2);
          doc.text(visibleNameLines, infoX, infoY);
          infoY += visibleNameLines.length > 1 ? 8.6 : 5.6;
        }

        const metaLines: string[] = [];
        if (vis.nis) metaLines.push(`NIS   : ${student.nis}`);
        if (vis.nisn) metaLines.push(`NISN : ${student.nisn || '-'}`);
        if (vis.gender) {
          metaLines.push(`JK     : ${student.gender === 'L' ? 'Laki-laki' : 'Perempuan'}`);
        }

        if (metaLines.length > 0) {
          const lineGap = codeMode === 'qr' ? 4.3 : 3.6;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.1);
          doc.setTextColor(71, 85, 105);
          metaLines.forEach((line, lineIdx) => {
            doc.text(line, infoX, infoY + lineIdx * lineGap);
          });
          infoY += metaLines.length * lineGap + 1.2;
        }

        if (codeMode === 'both' && barcodeUrls[idx]) {
          const bcY = Math.min(contentBottomLimit - 6.8, Math.max(infoY, y + 42));
          const bcH = Math.min(11, Math.max(6.5, contentBottomLimit - bcY));
          doc.addImage(barcodeUrls[idx], 'PNG', infoX, bcY, infoMaxW, bcH);
        }
      }

      if (hasBottomFooter) {
        const footerY = y + cardH - 7.5;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(x + 4, footerY, x + cardW - 4, footerY);

        if (vis.motto && motto) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(6.5);
          doc.setTextColor(180, 83, 9);
          doc.text(`"${motto}"`, x + 4.5, y + cardH - 3.2);
        }

        if (vis.cityLabel && cityLabel) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.2);
          doc.setTextColor(100, 116, 139);
          doc.text(cityLabel, x + cardW - 4.5, y + cardH - 3.2, { align: 'right' });
        }
      }
    });

    const outName =
      fileName ||
      (students.length === 1
        ? `Kartu_QR_${students[0].name.replace(/\s+/g, '_')}_${students[0].nis}_A4.pdf`
        : `Kartu_QR_Massal_A4_${students.length}_Siswa.pdf`);

    doc.save(outName);
  },

  /**
   * Export Teacher Badge QR & Barcode ID Cards onto A4 Portrait PDF (2 columns x 4 rows = 8 cards/page)
   */
  async exportTeacherCardsPdf(
    teachers: Teacher[],
    letterhead?: LetterheadConfig,
    fileName?: string,
    cardOptions?: Partial<TeacherCardPrintOptions>
  ): Promise<void> {
    if (teachers.length === 0) return;

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const codeMode: StudentCardCodeMode = cardOptions?.codeMode || 'both';
    const vis: TeacherCardVisibleFields = {
      ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS,
      ...(cardOptions?.visibleFields || {}),
    };
    const schoolName = (
      cardOptions?.schoolTitle?.trim() ||
      letterhead?.schoolName ||
      'SMA IT AL ITTIHAD'
    ).toUpperCase();
    const cardSubtitle = (
      cardOptions?.cardSubtitle?.trim() ||
      'KARTU IDENTITAS & NO BADGE GURU'
    ).toUpperCase();
    const cityLabel = (cardOptions?.cityLabel?.trim() || 'PEKANBARU - RIAU').toUpperCase();
    const motto = cardOptions?.mottoText?.trim() || letterhead?.motto || 'Alquran Akhlak Prestasi';

    const marginX = 12;
    const marginY = 11;
    const cardW = 89;
    const cardH = 64;
    const gapX = 8;
    const gapY = 5;
    const cardsPerPage = 8;
    const totalPages = Math.ceil(teachers.length / cardsPerPage);

    const qrUrls =
      codeMode !== 'barcode'
        ? await Promise.all(
            teachers.map((t) =>
              QRCode.toDataURL((t.badgeNumber || t.qrCodeData || '').trim(), {
                width: 320,
                margin: 1,
                errorCorrectionLevel: 'H',
                color: { dark: '#064e3b', light: '#ffffff' },
              })
            )
          )
        : teachers.map(() => '');

    const barcodeUrls =
      codeMode !== 'qr'
        ? teachers.map((t) => {
            const codeVal = (t.badgeNumber || t.qrCodeData || '').trim();
            if (!codeVal || typeof document === 'undefined') return '';
            try {
              const canvas = document.createElement('canvas');
              JsBarcode(canvas, codeVal, {
                format: 'CODE128',
                width: codeMode === 'barcode' ? 2.4 : 2,
                height: codeMode === 'barcode' ? 56 : 44,
                displayValue: false,
                margin: 4,
                lineColor: '#064e3b',
                background: '#ffffff',
              });
              return canvas.toDataURL('image/png');
            } catch {
              return '';
            }
          })
        : teachers.map(() => '');

    const hasTopHeader = vis.schoolHeader || vis.cardSubtitle;
    const hasBottomFooter = (vis.motto && Boolean(motto)) || (vis.cityLabel && Boolean(cityLabel));

    teachers.forEach((teacher, idx) => {
      const pageIndex = Math.floor(idx / cardsPerPage);
      const posOnPage = idx % cardsPerPage;
      if (idx > 0 && posOnPage === 0) {
        doc.addPage();
      }
      if (posOnPage === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `${schoolName} — Kartu Badge Guru Digital (Cetak ukuran 100% pada kertas A4) • Halaman ${pageIndex + 1} / ${totalPages}`,
          105,
          292.5,
          { align: 'center' }
        );
      }

      const col = posOnPage % 2;
      const row = Math.floor(posOnPage / 2);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([1.5, 1.5], 0);
      doc.rect(x - 1, y - 1, cardW + 2, cardH + 2);
      doc.setLineDashPattern([], 0);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(6, 95, 70);
      doc.setLineWidth(0.5);
      doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

      if (hasTopHeader) {
        doc.setFillColor(6, 95, 70);
        doc.roundedRect(x, y, cardW, 13, 2.5, 2.5, 'F');
        doc.rect(x, y + 9, cardW, 4, 'F');
        doc.setFillColor(217, 119, 6);
        doc.rect(x, y + 13, cardW, 1.1, 'F');

        if (vis.schoolHeader) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.8);
          doc.setTextColor(255, 255, 255);
          doc.text(schoolName, x + cardW / 2, y + (vis.cardSubtitle ? 5.8 : 8.2), {
            align: 'center',
          });
        }
        if (vis.cardSubtitle) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.4);
          doc.setTextColor(253, 230, 138);
          doc.text(cardSubtitle, x + cardW / 2, y + (vis.schoolHeader ? 10.2 : 8.2), {
            align: 'center',
          });
        }
      } else {
        doc.setFillColor(6, 95, 70);
        doc.roundedRect(x, y, cardW, 3.2, 2.5, 2.5, 'F');
        doc.rect(x, y + 1.5, cardW, 1.7, 'F');
        doc.setFillColor(217, 119, 6);
        doc.rect(x, y + 3.2, cardW, 0.9, 'F');
      }

      const contentTopY = hasTopHeader ? y + 17.5 : y + 8;
      const contentBottomLimit = hasBottomFooter ? y + cardH - 8.8 : y + cardH - 3.5;
      const subjectStr = (teacher.subjects || []).join(', ') || 'Guru Sekolah';

      if (codeMode === 'barcode') {
        const infoX = x + 5;
        const infoMaxW = cardW - 10;
        let cursorY = contentTopY;

        if (vis.subjectsBadge) {
          const badgeLabel = subjectStr.slice(0, 28);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.8);
          const badgeW = Math.min(infoMaxW, doc.getTextWidth(badgeLabel) + 6);
          doc.setFillColor(209, 250, 229);
          doc.setDrawColor(16, 185, 129);
          doc.setLineWidth(0.25);
          doc.roundedRect(infoX, cursorY - 1, badgeW, 5, 1.2, 1.2, 'FD');
          doc.setTextColor(6, 95, 70);
          doc.text(badgeLabel, infoX + badgeW / 2, cursorY + 2.5, { align: 'center' });
        }

        const rightParts: string[] = [];
        if (vis.badgeNumber) rightParts.push(`Badge: ${teacher.badgeNumber}`);
        if (vis.gender) rightParts.push(teacher.gender);
        if (rightParts.length > 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(71, 85, 105);
          doc.text(
            rightParts.join(' • '),
            vis.subjectsBadge ? x + cardW - 5 : infoX,
            cursorY + 2.5,
            { align: vis.subjectsBadge ? 'right' : 'left' }
          );
        }
        if (vis.subjectsBadge || rightParts.length > 0) cursorY += 8.5;

        if (vis.teacherName) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(15, 23, 42);
          const nameLines = doc.splitTextToSize(teacher.name, infoMaxW) as string[];
          doc.text(nameLines.slice(0, 1), infoX, cursorY);
          cursorY += 5.2;
        }

        if (barcodeUrls[idx]) {
          const bcW = 70;
          const labelExtra = vis.codeLabel ? 7 : 3;
          const bcH = Math.min(16, Math.max(10.5, contentBottomLimit - cursorY - labelExtra - 1));
          const bcX = x + (cardW - bcW) / 2;
          const bcY = cursorY + 1;
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.3);
          doc.roundedRect(bcX - 2, bcY - 1.5, bcW + 4, bcH + labelExtra, 1.5, 1.5, 'FD');
          doc.addImage(barcodeUrls[idx], 'PNG', bcX, bcY, bcW, bcH);
          if (vis.codeLabel) {
            doc.setFont('courier', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(6, 78, 59);
            doc.text(teacher.badgeNumber, x + cardW / 2, bcY + bcH + 3.8, { align: 'center' });
          }
        }
      } else {
        const qrBoxX = x + 4.5;
        const qrBoxY = contentTopY;
        const qrSize = codeMode === 'qr' ? 30.5 : 29;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.3);
        doc.roundedRect(qrBoxX, qrBoxY, qrSize + 2, qrSize + 2, 1.5, 1.5, 'FD');
        if (qrUrls[idx]) {
          doc.addImage(qrUrls[idx], 'PNG', qrBoxX + 1, qrBoxY + 1, qrSize, qrSize);
        }
        if (vis.codeLabel) {
          doc.setFont('courier', 'bold');
          doc.setFontSize(6.2);
          doc.setTextColor(6, 78, 59);
          doc.text(teacher.badgeNumber, qrBoxX + (qrSize + 2) / 2, qrBoxY + qrSize + 5.2, {
            align: 'center',
          });
        }

        const infoX = qrBoxX + qrSize + 5.5;
        const infoMaxW = cardW - (infoX - x) - 4;
        let infoY = contentTopY;

        if (vis.subjectsBadge) {
          const badgeText = subjectStr.length > 26 ? `${subjectStr.slice(0, 24)}..` : subjectStr;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.8);
          const badgeW = Math.min(infoMaxW, doc.getTextWidth(badgeText) + 5);
          doc.setFillColor(209, 250, 229);
          doc.setDrawColor(16, 185, 129);
          doc.setLineWidth(0.25);
          doc.roundedRect(infoX, infoY, badgeW, 5, 1.2, 1.2, 'FD');
          doc.setTextColor(6, 95, 70);
          doc.text(badgeText, infoX + badgeW / 2, infoY + 3.5, { align: 'center' });
          infoY += 9.2;
        } else {
          infoY += 3;
        }

        if (vis.teacherName) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          const nameLines = doc.splitTextToSize(teacher.name, infoMaxW) as string[];
          const visibleNameLines = nameLines.slice(0, 2);
          doc.text(visibleNameLines, infoX, infoY);
          infoY += visibleNameLines.length > 1 ? 8.2 : 5.4;
        }

        const metaLines: string[] = [];
        if (vis.badgeNumber) metaLines.push(`No Badge : ${teacher.badgeNumber}`);
        if (vis.nip && teacher.nip) metaLines.push(`NIP/NIY  : ${teacher.nip}`);
        if (vis.position && (teacher.position || teacher.assignedClassId)) {
          metaLines.push(
            `Tugas    : ${teacher.position || 'Guru'}${
              teacher.assignedClassId ? ` (${teacher.assignedClassId})` : ''
            }`
          );
        }
        if (vis.gender) {
          metaLines.push(`JK       : ${teacher.gender === 'L' ? 'Laki-laki' : 'Perempuan'}`);
        }

        if (metaLines.length > 0) {
          const lineGap = codeMode === 'qr' ? 4.1 : 3.5;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(71, 85, 105);
          metaLines.slice(0, 3).forEach((line, lineIdx) => {
            doc.text(line, infoX, infoY + lineIdx * lineGap);
          });
          infoY += Math.min(3, metaLines.length) * lineGap + 1;
        }

        if (codeMode === 'both' && barcodeUrls[idx]) {
          const bcY = Math.min(contentBottomLimit - 6.8, Math.max(infoY, y + 42));
          const bcH = Math.min(11, Math.max(6.5, contentBottomLimit - bcY));
          doc.addImage(barcodeUrls[idx], 'PNG', infoX, bcY, infoMaxW, bcH);
        }
      }

      if (hasBottomFooter) {
        const footerY = y + cardH - 7.5;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(x + 4, footerY, x + cardW - 4, footerY);

        if (vis.motto && motto) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(6.5);
          doc.setTextColor(180, 83, 9);
          doc.text(`"${motto}"`, x + 4.5, y + cardH - 3.2);
        }

        if (vis.cityLabel && cityLabel) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.2);
          doc.setTextColor(100, 116, 139);
          doc.text(cityLabel, x + cardW - 4.5, y + cardH - 3.2, { align: 'right' });
        }
      }
    });

    const outName =
      fileName ||
      (teachers.length === 1
        ? `Kartu_Badge_Guru_${teachers[0].name.replace(/\s+/g, '_')}_${teachers[0].badgeNumber}_A4.pdf`
        : `Kartu_Badge_Guru_Massal_A4_${teachers.length}_Guru.pdf`);
    doc.save(outName);
  },

  /**
   * Download Excel template for importing Bank Soal (PG, Benar/Salah, Isian, Esai)
   */
  downloadExamQuestionTemplate() {
    const sampleRows = [
      {
        Mapel: 'Matematika',
        Topik: 'Persamaan Kuadrat',
        Tipe: 'pg',
        Kesulitan: 'sedang',
        Pertanyaan: 'Akar-akar dari persamaan kuadrat x² - 5x + 6 = 0 adalah...',
        Rumus: 'x² - 5x + 6 = (x - 2)(x - 3) = 0',
        'Opsi A': 'x = 1 atau x = 6',
        'Opsi B': 'x = 2 atau x = 3',
        'Opsi C': 'x = -2 atau x = -3',
        'Opsi D': 'x = -1 atau x = 6',
        'Opsi E': '',
        Kunci: 'B',
        Bobot: 10,
      },
      {
        Mapel: 'Matematika',
        Topik: 'Geometri',
        Tipe: 'benar_salah',
        Kesulitan: 'mudah',
        Pertanyaan: 'Jumlah besar sudut dalam segitiga siku-siku adalah 180 derajat.',
        Rumus: 'α + β + γ = 180°',
        'Opsi A': '',
        'Opsi B': '',
        'Opsi C': '',
        'Opsi D': '',
        'Opsi E': '',
        Kunci: 'Benar',
        Bobot: 10,
      },
      {
        Mapel: 'Fisika',
        Topik: 'Gerak Lurus',
        Tipe: 'isian',
        Kesulitan: 'mudah',
        Pertanyaan: 'Satuan SI untuk kecepatan adalah...',
        Rumus: 'v = s / t',
        'Opsi A': '',
        'Opsi B': '',
        'Opsi C': '',
        'Opsi D': '',
        'Opsi E': '',
        Kunci: 'm/s|meter per sekon|meter/sekon',
        Bobot: 15,
      },
      {
        Mapel: 'PAI',
        Topik: 'Akhlak',
        Tipe: 'esai',
        Kesulitan: 'sedang',
        Pertanyaan: 'Jelaskan 3 hikmah menjaga kejujuran dalam ujian dan kehidupan sehari-hari!',
        Rumus: '',
        'Opsi A': '',
        'Opsi B': '',
        'Opsi C': '',
        'Opsi D': '',
        'Opsi E': '',
        Kunci: '',
        Bobot: 25,
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Bank Soal');
    XLSX.writeFile(workbook, 'Template_Import_Bank_Soal_Ujian.xlsx');
  },

  /**
   * Export Exam Scores, Horizontal Answer Matrix (Soal 1..N with full answers), Question Legend, and Violations to Excel (.xlsx)
   */
  exportExamScoresToExcel(
    exam: ExamConfig,
    questions: ExamQuestion[],
    attempts: ExamAttempt[],
    targetStudents: Student[]
  ) {
    const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];
    const formatFullAnswer = (question: ExamQuestion, rawAnswer?: string): string => {
      const ans = (rawAnswer || '').trim();
      if (!ans) return '';
      if (
        question.type === 'pg' &&
        Array.isArray(question.options) &&
        question.options.length > 0
      ) {
        const upper = ans.toUpperCase();
        const idx = OPTION_LETTERS.indexOf(upper);
        if (idx >= 0 && question.options[idx]) {
          return `${upper}. ${question.options[idx]}`;
        }
      }
      return ans;
    };

    const examQuestions = exam.questionIds
      .map((qid) => questions.find((q) => q.id === qid))
      .filter((q): q is ExamQuestion => Boolean(q));

    const matrix = computeHorizontalExamMatrix(examQuestions, attempts, targetStudents);

    const scoreRows = matrix.map((m, idx) => {
      const att = m.attempt;
      return {
        No: idx + 1,
        NIS: m.studentNis,
        'Nama Siswa': m.studentName,
        Kelas: m.classId,
        Status: m.effectiveStatus.replace('_', ' ').toUpperCase(),
        'Jumlah Benar': m.hasWorked && m.correctCount !== null ? m.correctCount : '',
        'Jumlah Salah': m.hasWorked && m.wrongCount !== null ? m.wrongCount : '',
        'Nomor Soal Salah': m.hasWorked ? m.wrongQuestionNumbers.join(', ') : '',
        'Skor Otomatis (PG/BS/Isian)': m.hasWorked && att ? att.autoScore : '',
        'Skor Manual (Esai)': m.hasWorked && att ? att.manualScore : '',
        'Total Skor': m.hasWorked && m.totalScore !== null ? m.totalScore : '',
        'Skor Maksimal': m.hasWorked ? m.maxPossibleScore : '',
        'Nilai Akhir (0-100)': m.hasWorked && m.finalGradePercent !== null ? m.finalGradePercent : '',
        'Jumlah Pelanggaran': att ? att.violationsCount : '',
        'Total Keluar Tab (dtk)': att ? att.totalAwaySeconds : '',
        'Skor Kecurigaan (0-100)': att ? att.suspicionScore : '',
        'Waktu Mulai': att?.startedAt ? new Date(att.startedAt).toLocaleString('id-ID') : '',
        'Waktu Selesai': att?.submittedAt ? new Date(att.submittedAt).toLocaleString('id-ID') : '',
      };
    });

    // Horizontal Matrix Sheet: NIS | Nama Siswa | Kelas | Jumlah Benar | Nilai Akhir | Soal 1 .. Soal N (Full Answers)
    const matrixHeaders = [
      'NIS',
      'Nama Siswa',
      'Kelas',
      'Jumlah Benar',
      'Nilai Akhir',
      ...examQuestions.map((_, i) => `Soal ${i + 1}`),
    ];
    const matrixDataRows = matrix.map((m) => [
      m.studentNis,
      m.studentName,
      m.classId,
      m.hasWorked && m.correctCount !== null ? m.correctCount : '',
      m.hasWorked && m.finalGradePercent !== null ? m.finalGradePercent : '',
      ...examQuestions.map((q, idx) => {
        if (!m.hasWorked) return '';
        return formatFullAnswer(q, m.cells[idx]?.answer) || '(Tidak dijawab)';
      }),
    ]);
    const matrixSheet = XLSX.utils.aoa_to_sheet([matrixHeaders, ...matrixDataRows]);
    matrixSheet['!cols'] = [
      { wch: 14 },
      { wch: 24 },
      { wch: 12 },
      { wch: 14 },
      { wch: 12 },
      ...examQuestions.map(() => ({ wch: 28 })),
    ];

    const detailRows: Record<string, string | number>[] = [];
    matrix.forEach((m) => {
      if (!m.hasWorked) return;
      examQuestions.forEach((q, idx) => {
        const cell = m.cells[idx];
        const fullAns = formatFullAnswer(q, cell?.answer);
        const fullKey =
          q.type === 'esai'
            ? q.explanation || 'Koreksi Manual Esai'
            : formatFullAnswer(q, q.correctAnswer) || '-';
        const statusLabel =
          q.type === 'esai'
            ? fullAns
              ? 'Dinilai Manual'
              : 'Kosong'
            : cell?.isCorrect === true
            ? 'Benar'
            : fullAns
            ? 'Salah'
            : 'Kosong';

        detailRows.push({
          NIS: m.studentNis,
          'Nama Siswa': m.studentName,
          Kelas: m.classId,
          'No. Soal': `Soal ${idx + 1}`,
          'Tipe Soal': q.type.toUpperCase(),
          Pertanyaan: q.prompt,
          'Jawaban Siswa': fullAns || '(Tidak dijawab)',
          'Kunci Jawaban': fullKey,
          Status: statusLabel,
        });
      });
    });

    const questionLegendRows = examQuestions.map((q, idx) => ({
      'Nomor Soal': `Soal ${idx + 1}`,
      Tipe: q.type.toUpperCase(),
      Pertanyaan: q.prompt,
      'Pilihan Jawaban':
        q.type === 'pg' && Array.isArray(q.options) && q.options.length > 0
          ? q.options.map((opt, i) => `${OPTION_LETTERS[i] || i + 1}. ${opt}`).join(' | ')
          : q.type === 'benar_salah'
          ? 'Benar | Salah'
          : '-',
      'Kunci Jawaban':
        q.type === 'esai'
          ? q.explanation || 'Koreksi Manual Esai'
          : formatFullAnswer(q, q.correctAnswer) || '-',
      Bobot: q.points,
      Topik: q.topic || '-',
    }));

    const submittedAttempts = attempts.filter(
      (a) => a.status === 'selesai' || Object.keys(a.answers).length > 0
    );
    const itemAnalysisRows = examQuestions.map((q, idx) => {
      let answered = 0;
      let correct = 0;
      submittedAttempts.forEach((a) => {
        if ((a.answers[q.id] || '').trim()) {
          answered += 1;
          if (isQuestionAnswerCorrect(q, a.answers[q.id]) === true) correct += 1;
        }
      });
      const pct = answered > 0 ? Math.round((correct / answered) * 100) : 0;
      const kategori =
        q.type === 'esai'
          ? 'Dinilai Manual'
          : pct >= 70
          ? 'Mudah'
          : pct >= 35
          ? 'Sedang'
          : 'Sulit';

      return {
        No: idx + 1,
        Tipe: q.type.toUpperCase(),
        Ringkasan: q.prompt.slice(0, 90),
        Bobot: q.points,
        'Siswa Menjawab': answered,
        'Benar (Otomatis)': q.type === 'esai' ? '-' : correct,
        '% Benar': q.type === 'esai' ? '-' : `${pct}%`,
        'Kategori Daya Serap': kategori,
      };
    });

    const violationRows: Record<string, string | number>[] = [];
    attempts.forEach((att) => {
      att.violations.forEach((v) => {
        violationRows.push({
          NIS: att.studentNis,
          'Nama Siswa': att.studentName,
          Kelas: att.classId,
          Waktu: new Date(v.timestamp).toLocaleString('id-ID'),
          'Jenis Pelanggaran': v.label,
          Detail: v.detail,
          'Durasi Keluar (dtk)': v.durationSeconds || 0,
          Tingkat: v.severity.toUpperCase(),
        });
      });
    });

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(scoreRows), 'Rekap Nilai');
    XLSX.utils.book_append_sheet(workbook, matrixSheet, 'Rekap Jawaban Soal 1-N');
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        detailRows.length > 0
          ? detailRows
          : [{ Info: 'Belum ada siswa yang mengerjakan ujian ini.' }]
      ),
      'Detail Jawaban Siswa'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(questionLegendRows),
      'Keterangan Soal'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(itemAnalysisRows),
      'Analisis Butir Soal'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        violationRows.length > 0
          ? violationRows
          : [{ Info: 'Tidak ada catatan pelanggaran pada ujian ini.' }]
      ),
      'Log Pelanggaran'
    );

    const safeTitle = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_');
    XLSX.writeFile(workbook, `Hasil_Ujian_${safeTitle}.xlsx`);
  },

  /**
   * Export Exam Scores, Horizontal Question Matrix & Violation Report to Official Landscape A4 PDF
   */
  exportExamScoresToPdf(
    exam: ExamConfig,
    questions: ExamQuestion[],
    attempts: ExamAttempt[],
    targetStudents: Student[],
    letterhead?: LetterheadConfig
  ) {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const examQuestions = exam.questionIds
      .map((qid) => questions.find((q) => q.id === qid))
      .filter((q): q is ExamQuestion => Boolean(q));
    const matrix = computeHorizontalExamMatrix(examQuestions, attempts, targetStudents);

    drawLandscapeKop(
      doc,
      `LAPORAN HASIL UJIAN ONLINE — ${exam.title.toUpperCase()}`,
      `Mapel: ${exam.subject}   |   Durasi: ${exam.durationMinutes} mnt   |   Kelas Target: ${
        exam.targetClassIds.length > 0 ? exam.targetClassIds.join(', ') : 'Semua Kelas'
      }   |   Total Soal: ${examQuestions.length}`,
      letterhead
    );

    const cols = [
      { header: 'No', dataKey: 'no' },
      { header: 'NIS', dataKey: 'nis' },
      { header: 'Nama Siswa', dataKey: 'name' },
      { header: 'Kelas', dataKey: 'kelas' },
      { header: 'Status', dataKey: 'status' },
      { header: 'Benar', dataKey: 'benar' },
      { header: 'Salah', dataKey: 'salah' },
      { header: 'No. Soal Salah', dataKey: 'soalSalah' },
      { header: 'Nilai Akhir', dataKey: 'nilai' },
      { header: 'Pelanggaran', dataKey: 'pelanggaran' },
    ];

    const rows = matrix.map((m, idx) => ({
      no: idx + 1,
      nis: m.studentNis,
      name: m.studentName,
      kelas: m.classId,
      status: m.effectiveStatus.replace('_', ' ').toUpperCase(),
      benar: m.hasWorked && m.correctCount !== null ? String(m.correctCount) : '',
      salah: m.hasWorked && m.wrongCount !== null ? String(m.wrongCount) : '',
      soalSalah: m.hasWorked ? m.wrongQuestionNumbers.join(', ') : '',
      nilai: m.hasWorked && m.finalGradePercent !== null ? String(m.finalGradePercent) : '',
      pelanggaran: m.attempt ? `${m.attempt.violationsCount}x (${m.attempt.totalAwaySeconds} dtk)` : '',
    }));

    autoTable(doc, {
      startY: 50,
      columns: cols,
      body: rows,
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59] },
      headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], halign: 'center' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 10, right: 10 },
    });

    // Horizontal Answer Matrix Pages (chunk 15 questions per page for legibility)
    if (examQuestions.length > 0) {
      const chunkSize = 15;
      for (let start = 0; start < examQuestions.length; start += chunkSize) {
        doc.addPage('a4', 'landscape');
        const slice = examQuestions.slice(start, start + chunkSize);
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.text(
          `MATRIKS JAWABAN SISWA — SOAL ${start + 1} s/d ${start + slice.length}`,
          14,
          15
        );

        const mHead = [['Nama Siswa', 'Jumlah Benar', ...slice.map((_, k) => `Soal ${start + k + 1}`)]];
        const mBody = matrix.map((m) => [
          m.studentName,
          m.hasWorked && m.correctCount !== null ? String(m.correctCount) : '',
          ...slice.map((_, k) => {
            if (!m.hasWorked) return '';
            return m.cells[start + k]?.answer || '';
          }),
        ]);

        autoTable(doc, {
          startY: 20,
          head: mHead,
          body: mBody,
          theme: 'grid',
          styles: { fontSize: 7, cellPadding: 1.4, textColor: [30, 41, 59] },
          headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], halign: 'center' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          margin: { left: 10, right: 10 },
        });
      }

      // Question Legend Page
      doc.addPage('a4', 'landscape');
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text('KETERANGAN SOAL & KUNCI JAWABAN', 14, 15);
      autoTable(doc, {
        startY: 20,
        head: [['No Soal', 'Tipe', 'Pertanyaan', 'Kunci Jawaban', 'Bobot']],
        body: examQuestions.map((q, idx) => [
          `Soal ${idx + 1}`,
          q.type.toUpperCase(),
          q.prompt,
          q.correctAnswer || 'Koreksi Manual',
          String(q.points),
        ]),
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59] },
        headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], halign: 'center' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 10, right: 10 },
      });
    }

    drawLandscapeSignatures(doc, letterhead);
    const safeTitle = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_');
    doc.save(`Laporan_Hasil_Ujian_${safeTitle}.pdf`);
  },
};
