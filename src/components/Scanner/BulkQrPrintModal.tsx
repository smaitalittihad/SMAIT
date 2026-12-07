import { useState, useMemo, useEffect } from 'react';
import { Student, LetterheadConfig } from '../../types';
import {
  ExportService,
  StudentCardCodeMode,
  StudentCardPrintOptions,
  StudentCardVisibleFields,
  DEFAULT_CARD_VISIBLE_FIELDS,
} from '../../services/exportService';
import { QrCodeView } from '../common/QrCodeView';
import { BarcodeView } from '../common/BarcodeView';
import { SchoolLogo } from '../common/SchoolLogo';
import {
  Printer,
  Download,
  Loader2,
  X,
  CheckSquare,
  Square,
  Filter,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';

const CARD_PRINT_OPTIONS_KEY = 'smait_card_print_options_v1';

interface BulkQrPrintModalProps {
  students: Student[];
  letterhead: LetterheadConfig;
  onClose: () => void;
  initialClass?: string;
}

export function BulkQrPrintModal({
  students,
  letterhead,
  onClose,
  initialClass = 'XII 1',
}: BulkQrPrintModalProps) {
  const [selectedClass, setSelectedClass] = useState<string>(initialClass);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(
    new Set(students.filter(s => initialClass === 'all' || s.classId === initialClass).map(s => s.id))
  );
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showCardEditor, setShowCardEditor] = useState(true);

  const defaultCardOptions = useMemo<StudentCardPrintOptions>(
    () => ({
      codeMode: 'both',
      schoolTitle: letterhead.schoolName || 'SMA IT AL ITTIHAD',
      cardSubtitle: 'KARTU TANDA SISWA & PRESENSI DIGITAL',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead.motto || 'Alquran Akhlak Prestasi',
      footerNote: 'Scan QR / Barcode saat kedatangan, sholat berjamaah & kepulangan',
      visibleFields: { ...DEFAULT_CARD_VISIBLE_FIELDS },
    }),
    [letterhead.schoolName, letterhead.motto]
  );

  const [cardOptions, setCardOptions] = useState<StudentCardPrintOptions>(() => {
    try {
      const saved = localStorage.getItem(CARD_PRINT_OPTIONS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<StudentCardPrintOptions>;
        return {
          codeMode: parsed.codeMode || 'both',
          schoolTitle: parsed.schoolTitle ?? (letterhead.schoolName || 'SMA IT AL ITTIHAD'),
          cardSubtitle: parsed.cardSubtitle ?? 'KARTU TANDA SISWA & PRESENSI DIGITAL',
          cityLabel: parsed.cityLabel ?? 'PEKANBARU - RIAU',
          mottoText: parsed.mottoText ?? (letterhead.motto || 'Alquran Akhlak Prestasi'),
          footerNote:
            parsed.footerNote ??
            'Scan QR / Barcode saat kedatangan, sholat berjamaah & kepulangan',
          visibleFields: {
            ...DEFAULT_CARD_VISIBLE_FIELDS,
            ...(parsed.visibleFields || {}),
          },
        };
      }
    } catch {
      // ignore storage error
    }
    return {
      codeMode: 'both',
      schoolTitle: letterhead.schoolName || 'SMA IT AL ITTIHAD',
      cardSubtitle: 'KARTU TANDA SISWA & PRESENSI DIGITAL',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead.motto || 'Alquran Akhlak Prestasi',
      footerNote: 'Scan QR / Barcode saat kedatangan, sholat berjamaah & kepulangan',
      visibleFields: { ...DEFAULT_CARD_VISIBLE_FIELDS },
    };
  });

  const vis: StudentCardVisibleFields = {
    ...DEFAULT_CARD_VISIBLE_FIELDS,
    ...(cardOptions.visibleFields || {}),
  };

  const toggleVisibleField = (field: keyof StudentCardVisibleFields) => {
    setCardOptions((prev) => ({
      ...prev,
      visibleFields: {
        ...DEFAULT_CARD_VISIBLE_FIELDS,
        ...(prev.visibleFields || {}),
        [field]: !(prev.visibleFields?.[field] ?? DEFAULT_CARD_VISIBLE_FIELDS[field]),
      },
    }));
  };

  useEffect(() => {
    try {
      localStorage.setItem(CARD_PRINT_OPTIONS_KEY, JSON.stringify(cardOptions));
    } catch {
      // ignore storage error
    }
  }, [cardOptions]);

  const classes = useMemo(() => {
    return Array.from(new Set(students.map(s => s.classId))).sort();
  }, [students]);

  const displayedStudents = useMemo(() => {
    return selectedClass === 'all'
      ? students
      : students.filter(s => s.classId === selectedClass);
  }, [students, selectedClass]);

  const toggleSelectAll = () => {
    if (selectedStudentIds.size === displayedStudents.length) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(displayedStudents.map(s => s.id)));
    }
  };

  const toggleStudent = (id: string) => {
    const next = new Set(selectedStudentIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedStudentIds(next);
  };

  const studentsToPrint = useMemo(() => {
    return displayedStudents.filter(s => selectedStudentIds.has(s.id));
  }, [displayedStudents, selectedStudentIds]);

  const handleDownloadPdf = async () => {
    if (studentsToPrint.length === 0) return;
    setIsExportingPdf(true);
    try {
      const clsLabel = selectedClass === 'all' ? 'Semua_Kelas' : selectedClass.replace(/\s+/g, '_');
      await ExportService.exportStudentCardsPdf(
        studentsToPrint,
        letterhead,
        `Kartu_QR_${clsLabel}_A4.pdf`,
        cardOptions
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fade-in print:static print:bg-white print:p-0">
      <div className="relative w-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh] print:max-h-none print:shadow-none print:border-0 print:rounded-none">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50 flex-shrink-0 print:hidden">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-600 text-white">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                Cetak &amp; Unduh Kartu QR &amp; Barcode Presensi (PDF A4 Rapi)
              </h3>
              <p className="text-xs text-slate-500">
                Format lembar cetak A4 2×4 (8 kartu/halaman) dengan garis potong rapi
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={studentsToPrint.length === 0 || isExportingPdf}
              className="flex items-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-md transition active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download PDF A4 ({studentsToPrint.length} Kartu)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={studentsToPrint.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Langsung</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="p-4 bg-white border-b border-slate-100 space-y-3 text-xs flex-shrink-0 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-emerald-600" />
                <span>Pilih Rombel Kelas:</span>
              </label>
              <select
                value={selectedClass}
                onChange={(e) => {
                  const newClass = e.target.value;
                  setSelectedClass(newClass);
                  const classStds = students.filter(s => newClass === 'all' || s.classId === newClass);
                  setSelectedStudentIds(new Set(classStds.map(s => s.id)));
                }}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">Semua Kelas ({students.length} Siswa)</option>
                {classes.map(c => (
                  <option key={c} value={c}>
                    Kelas {c} ({students.filter(s => s.classId === c).length} Siswa)
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl gap-1">
                {(
                  [
                    { id: 'both', label: 'QR & Barcode' },
                    { id: 'qr', label: 'QR Saja' },
                    { id: 'barcode', label: 'Barcode Saja' },
                  ] as { id: StudentCardCodeMode; label: string }[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setCardOptions((prev) => ({ ...prev, codeMode: mode.id }))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      cardOptions.codeMode === mode.id
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setShowCardEditor((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition cursor-pointer ${
                  showCardEditor
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{showCardEditor ? 'Sembunyikan Pengaturan Kartu' : 'Edit & Ceklis Kartu'}</span>
              </button>

              <button
                type="button"
                onClick={toggleSelectAll}
                className="flex items-center gap-1.5 font-semibold text-slate-700 hover:text-emerald-700 cursor-pointer"
              >
                {selectedStudentIds.size === displayedStudents.length ? (
                  <CheckSquare className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400" />
                )}
                <span>Pilih Semua Santri ({displayedStudents.length})</span>
              </button>
            </div>
          </div>

          {showCardEditor && (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Judul Sekolah / Kop Kartu
                  </label>
                  <input
                    type="text"
                    value={cardOptions.schoolTitle}
                    onChange={(e) =>
                      setCardOptions((prev) => ({ ...prev, schoolTitle: e.target.value }))
                    }
                    placeholder="SMA IT AL ITTIHAD"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Subjudul Kartu (PDF &amp; Kartu)
                  </label>
                  <input
                    type="text"
                    value={cardOptions.cardSubtitle}
                    onChange={(e) =>
                      setCardOptions((prev) => ({ ...prev, cardSubtitle: e.target.value }))
                    }
                    placeholder="KARTU TANDA SISWA & PRESENSI DIGITAL"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Kota / Lokasi
                  </label>
                  <input
                    type="text"
                    value={cardOptions.cityLabel}
                    onChange={(e) =>
                      setCardOptions((prev) => ({ ...prev, cityLabel: e.target.value }))
                    }
                    placeholder="PEKANBARU - RIAU"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Tulisan Motto / Catatan
                  </label>
                  <input
                    type="text"
                    value={cardOptions.mottoText}
                    onChange={(e) =>
                      setCardOptions((prev) => ({ ...prev, mottoText: e.target.value }))
                    }
                    placeholder="Alquran Akhlak Prestasi"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setCardOptions(defaultCardOptions)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Reset Default</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Ceklis Data Kartu:
                </span>
                {(
                  [
                    { key: 'schoolHeader', label: 'Kop Sekolah' },
                    { key: 'cardSubtitle', label: 'Subjudul' },
                    { key: 'cityLabel', label: 'Kota / Lokasi' },
                    { key: 'motto', label: 'Motto' },
                    { key: 'classBadge', label: 'Kelas' },
                    { key: 'studentName', label: 'Nama Siswa' },
                    { key: 'nis', label: 'NIS' },
                    { key: 'nisn', label: 'NISN' },
                    { key: 'gender', label: 'Jenis Kelamin' },
                    { key: 'codeLabel', label: 'Angka di Bawah Kode' },
                  ] as { key: keyof StudentCardVisibleFields; label: string }[]
                ).map((item) => (
                  <label
                    key={item.key}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none hover:text-emerald-800"
                  >
                    <input
                      type="checkbox"
                      checked={vis[item.key]}
                      onChange={() => toggleVisibleField(item.key)}
                      className="w-3.5 h-3.5 rounded accent-emerald-700 cursor-pointer"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Printable Cards Grid Canvas */}
        <div className="p-6 overflow-y-auto bg-slate-100/60 print:p-0 print:bg-white" id="bulk-qr-print-area">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 print:grid-cols-3 print:gap-3">
            {displayedStudents.map((student) => {
              const isChecked = selectedStudentIds.has(student.id);

              return (
                <div
                  key={student.id}
                  onClick={() => toggleStudent(student.id)}
                  className={`relative rounded-2xl bg-white border-2 p-3 cursor-pointer transition select-none flex flex-col justify-between shadow-xs hover:shadow-md break-inside-avoid ${
                    isChecked
                      ? 'border-emerald-600 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 opacity-40 print:hidden'
                  } print:border-emerald-800 print:shadow-none print:opacity-100`}
                >
                  {/* Card Header */}
                  {(vis.schoolHeader || vis.cityLabel || vis.cardSubtitle || vis.motto) && (
                    <div className="text-center pb-2 border-b border-emerald-100">
                      {(vis.schoolHeader || vis.cityLabel) && (
                        <div className="flex items-center justify-center gap-1.5 mb-0.5">
                          {vis.schoolHeader && <SchoolLogo size="sm" className="w-6 h-6" />}
                          <div className="text-left min-w-0">
                            {vis.schoolHeader && (
                              <p className="text-[10px] font-black uppercase text-emerald-900 leading-none truncate">
                                {cardOptions.schoolTitle || letterhead.schoolName}
                              </p>
                            )}
                            {vis.cityLabel && (
                              <p className="text-[8px] text-slate-400 font-medium truncate">
                                {cardOptions.cityLabel}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                      {vis.cardSubtitle && cardOptions.cardSubtitle && (
                        <p className="text-[7px] font-bold uppercase text-emerald-700 tracking-wide truncate">
                          {cardOptions.cardSubtitle}
                        </p>
                      )}
                      {vis.motto && cardOptions.mottoText && (
                        <p className="text-[8px] font-mono text-amber-700 font-bold tracking-wider truncate">
                          "{cardOptions.mottoText}"
                        </p>
                      )}
                    </div>
                  )}

                  {/* QR & Barcode Canvas */}
                  <div className="my-2 flex flex-col items-center justify-center">
                    {cardOptions.codeMode !== 'barcode' && (
                      <QrCodeView
                        value={(student.nis || student.qrCodeData || '').trim()}
                        size={cardOptions.codeMode === 'qr' ? 112 : 90}
                        darkColor="#064e3b"
                      />
                    )}
                    {cardOptions.codeMode !== 'qr' && (
                      <BarcodeView
                        value={(student.nis || student.qrCodeData || '').trim()}
                        height={cardOptions.codeMode === 'barcode' ? 42 : 22}
                        barWidth={cardOptions.codeMode === 'barcode' ? 1.55 : 1.2}
                        lineColor="#064e3b"
                        className={cardOptions.codeMode === 'both' ? 'mt-1.5' : 'my-1'}
                      />
                    )}
                    {vis.codeLabel && (
                      <p className="text-[9px] font-mono font-bold text-slate-800 mt-0.5">
                        {student.nis}
                      </p>
                    )}
                  </div>

                  {/* Student Details */}
                  {(vis.classBadge || vis.studentName || vis.nis || vis.nisn || vis.gender) && (
                    <div className="text-center pt-1 border-t border-slate-100">
                      {vis.classBadge && (
                        <span className="inline-block px-2 py-0.2 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-900 mb-0.5">
                          {student.classId}
                        </span>
                      )}
                      {vis.studentName && (
                        <h4 className="font-bold text-slate-900 text-xs leading-tight line-clamp-1">
                          {student.name}
                        </h4>
                      )}
                      {(vis.nis || vis.nisn || vis.gender) && (
                        <p className="text-[8px] text-slate-500 font-mono mt-0.5 truncate">
                          {[
                            vis.nis ? `NIS: ${student.nis}` : '',
                            vis.nisn ? `NISN: ${student.nisn || '-'}` : '',
                            vis.gender ? (student.gender === 'L' ? 'Laki-laki' : 'Perempuan') : '',
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Checkbox overlay */}
                  <div className="absolute top-2 right-2 print:hidden">
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-300" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 flex-shrink-0 print:hidden">
          <span>
            {studentsToPrint.length} kartu terpilih — rekomendasikan Download PDF A4 agar tata letak presisi.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl font-medium cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
