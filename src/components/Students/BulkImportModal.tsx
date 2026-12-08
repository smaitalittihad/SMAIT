import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { Student } from '../../types';
import { ExportService } from '../../services/exportService';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle,
  X,
  FileText,
  Sparkles,
} from 'lucide-react';

interface BulkImportModalProps {
  onImport: (students: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[], fileName?: string) => void;
  onClose: () => void;
}

function normalizeRowKeys(raw: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    const cleanKey = key.trim().toLowerCase().replace(/\s+/g, ' ');
    if (cleanKey) {
      normalized[cleanKey] = val;
    }
  }
  return normalized;
}

function pickRowField(
  normRow: Record<string, unknown>,
  exactKeys: string[],
  fuzzyMatch?: (key: string) => boolean
): string {
  for (const key of exactKeys) {
    const val = normRow[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  if (fuzzyMatch) {
    const matchedKey = Object.keys(normRow).find((k) => fuzzyMatch(k));
    if (matchedKey) {
      const val = normRow[matchedKey];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

function parseImportedGender(rawValue: string): 'L' | 'P' {
  const upper = rawValue.trim().toUpperCase();
  if (!upper) return 'L';
  const lettersOnly = upper.replace(/[^A-Z]/g, '');
  if (
    lettersOnly === 'P' ||
    lettersOnly === 'PR' ||
    lettersOnly === 'F' ||
    lettersOnly === 'PAKH' ||
    lettersOnly.includes('PEREMPUAN') ||
    lettersOnly.includes('AKHWAT') ||
    lettersOnly.includes('WANITA') ||
    lettersOnly.includes('FEMALE') ||
    lettersOnly.includes('PUTRI') ||
    /^P(\b|[^A-Z]|$)/.test(upper)
  ) {
    return 'P';
  }
  return 'L';
}

function extractStudentRows(json: Record<string, unknown>[]): Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[] {
  const studentsList: Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[] = [];

  for (const rawRow of json) {
    const row = normalizeRowKeys(rawRow);
    const nis = pickRowField(
      row,
      ['nis', 'no induk', 'nomor induk', 'nomor induk siswa', 'nis siswa'],
      (k) => k === 'nis' || k.startsWith('nis ')
    );
    const nisn =
      pickRowField(row, ['nisn', 'nisn nasional'], (k) => k.includes('nisn')) || nis;
    const name = pickRowField(
      row,
      ['nama siswa', 'nama lengkap', 'nama', 'nama santri', 'nama peserta didik'],
      (k) => k.startsWith('nama') && !k.includes('orang tua') && !k.includes('ortu') && !k.includes('wali')
    );

    const rawGender = pickRowField(
      row,
      [
        'jenis kelamin (l/p)',
        'jenis kelamin (p/l)',
        'jenis kelamin',
        'jk',
        'jk (l/p)',
        'gender',
        'gender (l/p)',
        'kelamin',
        'l/p',
        'p/l',
        'sex',
      ],
      (k) =>
        k.includes('jenis kelamin') ||
        k === 'jk' ||
        k.startsWith('jk ') ||
        k.includes('gender') ||
        k.includes('kelamin')
    );
    const gender = parseImportedGender(rawGender);

    const classId =
      pickRowField(row, ['kelas', 'rombel', 'nama kelas'], (k) => k.includes('kelas') || k.includes('rombel')) ||
      'X 1';
    const parentName =
      pickRowField(
        row,
        ['nama orang tua', 'nama orang tua / wali', 'nama ortu', 'nama wali', 'ortu', 'orang tua', 'wali'],
        (k) => k.includes('orang tua') || k.includes('ortu') || (k.includes('nama') && k.includes('wali'))
      ) || '-';
    const parentPhone =
      pickRowField(
        row,
        [
          'no whatsapp ortu',
          'no. whatsapp wali',
          'no whatsapp wali',
          'no wa',
          'no. wa',
          'wa',
          'whatsapp',
          'no hp',
          'nomor hp',
          'hp',
          'telepon',
          'no telepon',
          'no telp',
        ],
        (k) => k.includes('whatsapp') || k.includes('wa') || k.includes('hp') || k.includes('telp') || k.includes('telepon')
      ) || '081234567890';
    const address = pickRowField(row, ['alamat', 'alamat domisili', 'domisili'], (k) => k.includes('alamat'));
    const rawStatus = pickRowField(row, ['status', 'status siswa']).toLowerCase() || 'aktif';
    const status: Student['status'] =
      rawStatus === 'lulus' || rawStatus === 'alumni' || rawStatus === 'sudah lulus'
        ? 'lulus'
        : rawStatus === 'mutasi' || rawStatus === 'pindah'
        ? 'mutasi'
        : rawStatus === 'nonaktif' || rawStatus === 'non-aktif' || rawStatus === 'cuti'
        ? 'nonaktif'
        : 'aktif';
    const graduationYear = pickRowField(row, ['tahun lulus', 'angkatan lulus']);
    const graduationNote = pickRowField(row, ['keterangan lulus', 'keterangan kelulusan']);

    if (name && nis) {
      studentsList.push({
        nis,
        nisn: nisn || nis,
        name,
        gender,
        classId,
        parentName,
        parentPhone,
        address,
        status,
        ...(status === 'lulus'
          ? {
              graduationYear: graduationYear || String(new Date().getFullYear()),
              graduationNote:
                graduationNote ||
                `Lulus Tahun ${graduationYear || new Date().getFullYear()}`,
            }
          : {}),
      });
    }
  }

  return studentsList;
}

export function BulkImportModal({ onImport, onClose }: BulkImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<Omit<Student, 'id' | 'qrCodeData' | 'createdDate'>[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    processExcel(selectedFile);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      processExcel(droppedFile);
    }
  };

  const processExcel = async (f: File) => {
    setFile(f);
    setIsParsing(true);
    setErrorMsg(null);

    try {
      const data = await f.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });

      if (json.length === 0) {
        setErrorMsg('File Excel tidak memuat baris data.');
        setIsParsing(false);
        return;
      }

      let studentsList = extractStudentRows(json);

      // Fallback: auto-detect header row in first 10 rows if top rows are title/kop lines
      if (studentsList.length === 0) {
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
        const headerRowIdx = matrix.slice(0, 10).findIndex((rowArr) => {
          const cells = (Array.isArray(rowArr) ? rowArr : []).map((c) =>
            String(c ?? '').trim().toLowerCase()
          );
          return cells.some((c) => c === 'nis' || c.startsWith('nis ')) && cells.some((c) => c.includes('nama'));
        });
        if (headerRowIdx > 0) {
          const shiftedJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
            range: headerRowIdx,
            defval: '',
          });
          studentsList = extractStudentRows(shiftedJson);
        }
      }

      if (studentsList.length === 0) {
        setErrorMsg('Tidak ditemukan kolom yang cocok (NIS dan Nama Siswa wajib ada). Silakan unduh format template.');
      } else {
        setParsedRows(studentsList);
      }
    } catch (err: unknown) {
      console.error(err);
      setErrorMsg('Gagal membaca file Excel. Pastikan file berformat .xlsx atau .xls yang valid.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmImport = () => {
    if (parsedRows.length === 0) return;
    onImport(parsedRows, file?.name || 'upload_siswa.xlsx');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50 flex-shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-800 text-lg">
              Import Data Siswa Massal (Excel)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-4">
          {/* Download Template Banner */}
          <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-600 text-white rounded-lg">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm">Gunakan Format Resmi Excel SMA IT Al Ittihad</h4>
                <p className="text-xs text-emerald-800">
                  Unduh template untuk memastikan kolom NIS, Nama, Kelas, dan WA Orang Tua tersusun rapi.
                </p>
              </div>
            </div>

            <button
              onClick={() => ExportService.downloadBulkImportTemplate()}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-300 shadow-sm transition active:scale-95 flex-shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Template</span>
            </button>
          </div>

          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-2xl p-8 text-center cursor-pointer transition bg-slate-50/50 hover:bg-emerald-50/20 group"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx, .xls, .csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center group-hover:scale-110 transition">
              <UploadCloud className="w-7 h-7" />
            </div>
            <p className="font-bold text-slate-800 text-sm">
              {file ? file.name : 'Klik untuk memilih file Excel atau drag & drop ke sini'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Mendukung format .xlsx, .xls, atau .csv (maksimal 500 siswa per file)
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Preview Table if rows parsed */}
          {parsedRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                  Pratinjau Data Valid ({parsedRows.length} Calon Siswa Ditemukan):
                </span>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                    L: {parsedRows.filter((r) => r.gender === 'L').length}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-pink-50 text-pink-700">
                    P: {parsedRows.filter((r) => r.gender === 'P').length}
                  </span>
                  <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    QR Token NIS Otomatis
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold sticky top-0">
                    <tr>
                      <th className="p-2">NIS</th>
                      <th className="p-2">Nama Siswa</th>
                      <th className="p-2">Kelas</th>
                      <th className="p-2">JK</th>
                      <th className="p-2">Nama Ortu</th>
                      <th className="p-2">No. HP / WA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.slice(0, 15).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 font-mono">
                        <td className="p-2 font-bold text-slate-800">{row.nis}</td>
                        <td className="p-2 font-sans font-medium text-slate-900">{row.name}</td>
                        <td className="p-2 font-sans">{row.classId}</td>
                        <td className="p-2 font-sans">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              row.gender === 'P'
                                ? 'bg-pink-100 text-pink-700'
                                : 'bg-blue-100 text-blue-700'
                            }`}
                          >
                            {row.gender}
                          </span>
                        </td>
                        <td className="p-2 font-sans text-slate-700">{row.parentName}</td>
                        <td className="p-2 text-slate-600">{row.parentPhone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsedRows.length > 15 && (
                <p className="text-[11px] text-slate-400 text-center">
                  ... dan {parsedRows.length - 15} siswa lainnya siap diimpor.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-sm font-medium transition"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={parsedRows.length === 0 || isParsing}
            onClick={handleConfirmImport}
            className={`flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold transition shadow-sm ${
              parsedRows.length > 0 && !isParsing
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer active:scale-95'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Impor {parsedRows.length} Siswa Sekarang</span>
          </button>
        </div>
      </div>
    </div>
  );
}
