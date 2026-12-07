import { useRef, useState, useMemo, useEffect } from 'react';
import { LetterheadConfig, Student } from '../../types';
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
  X,
  Printer,
  Download,
  Sparkles,
  Loader2,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';

const CARD_PRINT_OPTIONS_KEY = 'smait_card_print_options_v1';

interface StudentIdCardModalProps {
  student: Student | null;
  letterhead?: LetterheadConfig;
  onClose: () => void;
}

export function StudentIdCardModal({ student, letterhead, onClose }: StudentIdCardModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showEditor, setShowEditor] = useState(false);

  const defaultCardOptions = useMemo<StudentCardPrintOptions>(
    () => ({
      codeMode: 'both',
      schoolTitle: letterhead?.schoolName || 'SMA IT AL ITTIHAD',
      cardSubtitle: 'KARTU TANDA SISWA & PRESENSI DIGITAL',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead?.motto || 'Alquran Akhlak Prestasi',
      footerNote: 'Scan QR / Barcode saat kedatangan, sholat berjamaah & kepulangan',
      visibleFields: { ...DEFAULT_CARD_VISIBLE_FIELDS },
    }),
    [letterhead?.schoolName, letterhead?.motto]
  );

  const [cardOptions, setCardOptions] = useState<StudentCardPrintOptions>(() => {
    try {
      const saved = localStorage.getItem(CARD_PRINT_OPTIONS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<StudentCardPrintOptions>;
        return {
          codeMode: parsed.codeMode || 'both',
          schoolTitle: parsed.schoolTitle ?? (letterhead?.schoolName || 'SMA IT AL ITTIHAD'),
          cardSubtitle: parsed.cardSubtitle ?? 'KARTU TANDA SISWA & PRESENSI DIGITAL',
          cityLabel: parsed.cityLabel ?? 'PEKANBARU - RIAU',
          mottoText: parsed.mottoText ?? (letterhead?.motto || 'Alquran Akhlak Prestasi'),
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
      schoolTitle: letterhead?.schoolName || 'SMA IT AL ITTIHAD',
      cardSubtitle: 'KARTU TANDA SISWA & PRESENSI DIGITAL',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead?.motto || 'Alquran Akhlak Prestasi',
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

  if (!student) return null;

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      await ExportService.exportStudentCardsPdf([student], letterhead, undefined, cardOptions);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in print:static print:bg-white print:p-0">
      <div className="relative w-full max-w-lg max-h-[94vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:max-h-none print:overflow-visible print:shadow-none print:border-0">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-800 text-lg">Kartu Presensi Siswa (QR &amp; Barcode)</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEditor((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                showEditor
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Edit Kartu</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto print:overflow-visible">
        {/* Inline Card Customizer */}
        {showEditor && (
          <div className="p-4 bg-white border-b border-slate-200 space-y-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              <button
                type="button"
                onClick={() => setCardOptions(defaultCardOptions)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Nama Sekolah
                </label>
                <input
                  type="text"
                  value={cardOptions.schoolTitle}
                  onChange={(e) =>
                    setCardOptions((prev) => ({ ...prev, schoolTitle: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Kota / Lokasi
                </label>
                <input
                  type="text"
                  value={cardOptions.cityLabel}
                  onChange={(e) =>
                    setCardOptions((prev) => ({ ...prev, cityLabel: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Subjudul Kartu
                </label>
                <input
                  type="text"
                  value={cardOptions.cardSubtitle}
                  onChange={(e) =>
                    setCardOptions((prev) => ({ ...prev, cardSubtitle: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Motto Kartu
                </label>
                <input
                  type="text"
                  value={cardOptions.mottoText}
                  onChange={(e) =>
                    setCardOptions((prev) => ({ ...prev, mottoText: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                  Keterangan di Bawah Kode
                </label>
                <input
                  type="text"
                  value={cardOptions.footerNote}
                  onChange={(e) =>
                    setCardOptions((prev) => ({ ...prev, footerNote: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">
                Ceklis Data yang Ditampilkan:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5">
                {(
                  [
                    { key: 'schoolHeader', label: 'Kop Sekolah' },
                    { key: 'cityLabel', label: 'Kota / Lokasi' },
                    { key: 'cardSubtitle', label: 'Subjudul Kartu' },
                    { key: 'photo', label: 'Foto Siswa' },
                    { key: 'classBadge', label: 'Kelas' },
                    { key: 'studentName', label: 'Nama Siswa' },
                    { key: 'nis', label: 'NIS' },
                    { key: 'nisn', label: 'NISN' },
                    { key: 'gender', label: 'Jenis Kelamin' },
                    { key: 'codeLabel', label: 'Angka Kode' },
                    { key: 'footerNote', label: 'Catatan Scan' },
                    { key: 'motto', label: 'Motto' },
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
          </div>
        )}

        {/* Card Canvas */}
        <div className="p-6 flex flex-col items-center justify-center bg-slate-100/70 print:bg-white print:p-0">
          <div
            ref={cardRef}
            id="printable-student-card"
            className="w-[340px] h-[520px] rounded-2xl bg-gradient-to-b from-emerald-800 via-emerald-900 to-teal-950 text-white p-5 shadow-2xl relative overflow-hidden flex flex-col justify-between border-2 border-amber-400/50 print:shadow-none"
          >
            {/* Background Islamic Geometric Watermark */}
            <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full border-[20px] border-emerald-600/20 pointer-events-none" />
            <div className="absolute -left-16 -bottom-16 w-56 h-56 rounded-full border-[20px] border-emerald-500/15 pointer-events-none" />

            {/* Top School Header */}
            {(vis.schoolHeader || vis.cityLabel || vis.cardSubtitle) && (
              <div className="text-center relative z-10 border-b border-emerald-700/60 pb-3">
                {(vis.schoolHeader || vis.cityLabel) && (
                  <div className="flex items-center justify-center gap-2 mb-1">
                    {vis.schoolHeader && <SchoolLogo size="sm" />}
                    <div className="text-left">
                      {vis.schoolHeader && (
                        <h4 className="text-xs uppercase font-extrabold tracking-wider text-amber-300">
                          {cardOptions.schoolTitle || letterhead?.schoolName || 'SMA IT AL ITTIHAD'}
                        </h4>
                      )}
                      {vis.cityLabel && (
                        <p className="text-[10px] text-emerald-200 font-medium">
                          {cardOptions.cityLabel}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                {vis.cardSubtitle && (
                  <p className="text-[9px] text-emerald-300/90 font-mono tracking-widest mt-1 uppercase">
                    {cardOptions.cardSubtitle}
                  </p>
                )}
              </div>
            )}

            {/* Photo & Student Details */}
            <div className="flex flex-col items-center relative z-10 my-auto text-center">
              {vis.photo ? (
                <div className="relative mb-3">
                  <div className="w-24 h-24 rounded-full p-1 bg-gradient-to-tr from-amber-400 to-emerald-400 shadow-lg">
                    <div className="w-full h-full rounded-full bg-emerald-950 overflow-hidden flex items-center justify-center text-emerald-300 font-bold text-2xl">
                      {student.photoUrl ? (
                        <img src={student.photoUrl} alt={student.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{student.name.charAt(0)}</span>
                      )}
                    </div>
                  </div>
                  {vis.classBadge && (
                    <span className="absolute bottom-0 right-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500 text-emerald-950 uppercase shadow">
                      {student.classId}
                    </span>
                  )}
                </div>
              ) : (
                vis.classBadge && (
                  <span className="mb-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-emerald-950 uppercase shadow">
                    Kelas {student.classId}
                  </span>
                )
              )}

              {vis.studentName && (
                <h2 className="text-base font-bold text-white px-2 leading-tight drop-shadow-sm line-clamp-2">
                  {student.name}
                </h2>
              )}

              {(vis.nis || vis.nisn || vis.gender) && (
                <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 mt-1.5 text-xs text-emerald-200">
                  {[
                    vis.nis ? `NIS: ${student.nis}` : '',
                    vis.nisn ? `NISN: ${student.nisn || '-'}` : '',
                    vis.gender ? (student.gender === 'L' ? 'Laki-laki' : 'Perempuan') : '',
                  ]
                    .filter(Boolean)
                    .map((item, idx, arr) => (
                      <span key={item} className="inline-flex items-center gap-2 font-mono">
                        <span>{item}</span>
                        {idx < arr.length - 1 && <span>•</span>}
                      </span>
                    ))}
                </div>
              )}
            </div>

            {/* QR Code & Barcode Container */}
            <div className="relative z-10 flex flex-col items-center bg-white/95 rounded-xl p-2.5 text-slate-800 shadow-md">
              {cardOptions.codeMode !== 'barcode' && (
                <QrCodeView
                  value={(student.nis || student.qrCodeData || '').trim()}
                  size={cardOptions.codeMode === 'qr' ? 114 : 90}
                  darkColor="#064e3b"
                />
              )}
              {cardOptions.codeMode !== 'qr' && (
                <BarcodeView
                  value={(student.nis || student.qrCodeData || '').trim()}
                  height={cardOptions.codeMode === 'barcode' ? 44 : 24}
                  barWidth={cardOptions.codeMode === 'barcode' ? 1.65 : 1.35}
                  lineColor="#064e3b"
                  className={cardOptions.codeMode === 'both' ? 'mt-1.5' : 'my-1'}
                />
              )}
              {vis.codeLabel && (
                <p className="text-[10px] font-mono text-emerald-900 font-bold tracking-wider mt-0.5">
                  {(student.nis || student.qrCodeData || '').trim()}
                </p>
              )}
              {vis.footerNote && cardOptions.footerNote && (
                <p className="text-[8px] text-slate-500 mt-0.5 text-center">
                  {cardOptions.footerNote}
                </p>
              )}
            </div>

            {/* Footer motto */}
            {vis.motto && cardOptions.mottoText && (
              <div className="text-center text-[9px] text-emerald-300/80 pt-2 border-t border-emerald-800/80">
                <p>Motto: {cardOptions.mottoText}</p>
              </div>
            )}
          </div>
        </div>
        </div>

        {/* Action Buttons */}
        <div className="p-4 bg-white border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <p className="text-xs text-slate-500">
            Unduh PDF ukuran rapi A4 atau cetak langsung.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-emerald-700/20 active:scale-95 cursor-pointer"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download PDF (A4)</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-medium transition-colors cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
