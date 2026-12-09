import { useState, useMemo, useEffect } from 'react';
import { LetterheadConfig, Teacher } from '../../types';
import {
  ExportService,
  StudentCardCodeMode,
  TeacherCardPrintOptions,
  TeacherCardVisibleFields,
  DEFAULT_TEACHER_CARD_VISIBLE_FIELDS,
} from '../../services/exportService';
import { QrCodeView } from '../common/QrCodeView';
import { BarcodeView } from '../common/BarcodeView';
import { SchoolLogo } from '../common/SchoolLogo';
import { hasUploadedPhoto } from '../../utils/imageUtils';
import {
  X,
  Printer,
  Download,
  Sparkles,
  Loader2,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';

const TEACHER_CARD_PRINT_KEY = 'smait_teacher_card_print_v1';

interface TeacherCardModalProps {
  teacher: Teacher | null;
  letterhead?: LetterheadConfig;
  onClose: () => void;
}

export function TeacherCardModal({ teacher, letterhead, onClose }: TeacherCardModalProps) {
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showEditor, setShowEditor] = useState(false);

  const defaultOptions = useMemo<TeacherCardPrintOptions>(
    () => ({
      codeMode: 'both',
      schoolTitle: letterhead?.schoolName || 'SMA IT AL ITTIHAD',
      cardSubtitle: 'KARTU IDENTITAS & NO BADGE GURU',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead?.motto || 'Alquran Akhlak Prestasi',
      visibleFields: { ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS },
    }),
    [letterhead?.schoolName, letterhead?.motto]
  );

  const [cardOptions, setCardOptions] = useState<TeacherCardPrintOptions>(() => {
    try {
      const saved = localStorage.getItem(TEACHER_CARD_PRINT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<TeacherCardPrintOptions>;
        return {
          codeMode: parsed.codeMode || 'both',
          schoolTitle: parsed.schoolTitle ?? (letterhead?.schoolName || 'SMA IT AL ITTIHAD'),
          cardSubtitle: parsed.cardSubtitle ?? 'KARTU IDENTITAS & NO BADGE GURU',
          cityLabel: parsed.cityLabel ?? 'PEKANBARU - RIAU',
          mottoText: parsed.mottoText ?? (letterhead?.motto || 'Alquran Akhlak Prestasi'),
          visibleFields: {
            ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS,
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
      cardSubtitle: 'KARTU IDENTITAS & NO BADGE GURU',
      cityLabel: 'PEKANBARU - RIAU',
      mottoText: letterhead?.motto || 'Alquran Akhlak Prestasi',
      visibleFields: { ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS },
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(TEACHER_CARD_PRINT_KEY, JSON.stringify(cardOptions));
    } catch {
      // ignore storage error
    }
  }, [cardOptions]);

  if (!teacher) return null;

  const vis: TeacherCardVisibleFields = {
    ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS,
    ...(cardOptions.visibleFields || {}),
  };

  const toggleVisibleField = (field: keyof TeacherCardVisibleFields) => {
    setCardOptions((prev) => ({
      ...prev,
      visibleFields: {
        ...DEFAULT_TEACHER_CARD_VISIBLE_FIELDS,
        ...(prev.visibleFields || {}),
        [field]: !(prev.visibleFields?.[field] ?? DEFAULT_TEACHER_CARD_VISIBLE_FIELDS[field]),
      },
    }));
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      await ExportService.exportTeacherCardsPdf([teacher], letterhead, undefined, cardOptions);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const subjectSummary = (teacher.subjects || []).join(', ') || 'Guru Sekolah';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in print:static print:bg-white print:p-0">
      <div className="relative w-full max-w-lg max-h-[94vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:max-h-none print:overflow-visible print:shadow-none print:border-0">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-800 text-base">Kartu Badge Guru (QR &amp; Barcode)</h3>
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
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto print:overflow-visible">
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
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCardOptions((prev) => ({ ...prev, codeMode: opt.id }))}
                      className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                        cardOptions.codeMode === opt.id
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setCardOptions(defaultOptions)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nama Sekolah</label>
                  <input
                    type="text"
                    value={cardOptions.schoolTitle}
                    onChange={(e) => setCardOptions((p) => ({ ...p, schoolTitle: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Subjudul Kartu</label>
                  <input
                    type="text"
                    value={cardOptions.cardSubtitle}
                    onChange={(e) => setCardOptions((p) => ({ ...p, cardSubtitle: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold text-slate-600 uppercase mb-1.5">
                  Ceklis Data yang Ditampilkan:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(
                    [
                      { key: 'schoolHeader', label: 'Nama Sekolah' },
                      { key: 'cardSubtitle', label: 'Subjudul Kartu' },
                      { key: 'teacherName', label: 'Nama Guru' },
                      { key: 'subjectsBadge', label: 'Mapel Diampu' },
                      { key: 'badgeNumber', label: 'No Badge' },
                      { key: 'nip', label: 'NIP / NIY' },
                      { key: 'position', label: 'Jabatan / Walas' },
                      { key: 'gender', label: 'Gender (L/P)' },
                      { key: 'codeLabel', label: 'Label No Badge' },
                      { key: 'motto', label: 'Motto' },
                      { key: 'cityLabel', label: 'Kota' },
                    ] as { key: keyof TeacherCardVisibleFields; label: string }[]
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={vis[item.key]}
                        onChange={() => toggleVisibleField(item.key)}
                        className="accent-emerald-700 rounded"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Printable Card */}
          <div className="p-6 flex justify-center bg-slate-100/70 print:bg-white print:p-0">
            <div className="w-[360px] rounded-2xl bg-white border-2 border-emerald-800 shadow-xl overflow-hidden">
              {/* Top Header */}
              {(vis.schoolHeader || vis.cardSubtitle) ? (
                <div className="bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-800 px-4 py-3 text-white border-b-4 border-amber-500 flex items-center gap-3">
                  <SchoolLogo size="sm" />
                  <div className="min-w-0 flex-1">
                    {vis.schoolHeader && (
                      <p className="text-xs font-extrabold tracking-wider uppercase truncate">
                        {cardOptions.schoolTitle || 'SMA IT AL ITTIHAD'}
                      </p>
                    )}
                    {vis.cardSubtitle && (
                      <p className="text-[10px] font-semibold text-amber-300 uppercase tracking-wide truncate">
                        {cardOptions.cardSubtitle}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="h-2 bg-emerald-800 border-b-2 border-amber-500" />
              )}

              {/* Body */}
              <div className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  {cardOptions.codeMode !== 'barcode' && (
                    <div className="p-1.5 bg-slate-50 border border-slate-200 rounded-xl shrink-0 text-center">
                      <QrCodeView value={teacher.badgeNumber} size={92} />
                      {vis.codeLabel && (
                        <p className="text-[9px] font-mono font-bold text-emerald-900 mt-1">
                          {teacher.badgeNumber}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        {vis.subjectsBadge && (
                          <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[10px] font-extrabold max-w-full truncate">
                            {subjectSummary}
                          </span>
                        )}
                        {vis.teacherName && (
                          <h4 className="text-sm font-extrabold text-slate-900 leading-tight">
                            {teacher.name}
                          </h4>
                        )}
                      </div>
                      <div
                        className={`w-11 h-12 rounded-lg overflow-hidden shrink-0 ${
                          hasUploadedPhoto(teacher.photoUrl)
                            ? 'border border-slate-200 bg-white'
                            : 'border border-dashed border-slate-300 bg-slate-50'
                        }`}
                      >
                        {hasUploadedPhoto(teacher.photoUrl) ? (
                          <img
                            src={teacher.photoUrl}
                            alt={teacher.name}
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      {vis.badgeNumber && (
                        <p>
                          No Badge: <b className="font-mono text-slate-900">{teacher.badgeNumber}</b>
                        </p>
                      )}
                      {vis.nip && teacher.nip && (
                        <p>
                          NIP/NIY: <span className="font-mono">{teacher.nip}</span>
                        </p>
                      )}
                      {vis.position && (teacher.position || teacher.assignedClassId) && (
                        <p>
                          Tugas: {teacher.position || 'Guru'}
                          {teacher.assignedClassId ? ` (Walas ${teacher.assignedClassId})` : ''}
                        </p>
                      )}
                      {vis.gender && (
                        <p>JK: {teacher.gender === 'L' ? 'Laki-laki' : 'Perempuan'}</p>
                      )}
                    </div>
                  </div>
                </div>

                {cardOptions.codeMode !== 'qr' && (
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl flex flex-col items-center">
                    <BarcodeView
                      value={teacher.badgeNumber}
                      height={cardOptions.codeMode === 'barcode' ? 48 : 34}
                      barWidth={cardOptions.codeMode === 'barcode' ? 2 : 1.6}
                    />
                    {vis.codeLabel && cardOptions.codeMode === 'barcode' && (
                      <p className="text-[10px] font-mono font-bold text-emerald-900 mt-0.5">
                        {teacher.badgeNumber}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              {((vis.motto && cardOptions.mottoText) || (vis.cityLabel && cardOptions.cityLabel)) && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px]">
                  <span className="italic text-amber-700 font-medium">
                    {vis.motto && cardOptions.mottoText ? `"${cardOptions.mottoText}"` : ''}
                  </span>
                  <span className="text-slate-500 font-semibold">
                    {vis.cityLabel ? cardOptions.cityLabel : ''}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Langsung</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
          >
            {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>Unduh Kartu PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
}
