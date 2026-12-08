import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { Teacher } from '../../types';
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

interface TeacherBulkImportModalProps {
  onImport: (
    teachers: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[],
    fileName?: string
  ) => void;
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

function parseSubjects(raw: string): string[] {
  if (!raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,;|/]/)
        .map((s) => s.trim())
        .filter((s) => s && s !== '-')
    )
  );
}

function extractTeacherRows(
  json: Record<string, unknown>[],
  defaultApproveAdmin: boolean
): Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[] {
  const list: Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[] = [];

  for (const rawRow of json) {
    const row = normalizeRowKeys(rawRow);
    const badgeNumber = pickRowField(
      row,
      ['no badge', 'no. badge', 'badge', 'nomor badge', 'id badge', 'kode guru'],
      (k) => k.includes('badge')
    );
    const nip = pickRowField(
      row,
      ['nip / niy', 'nip', 'niy', 'nuptk', 'nip/niy'],
      (k) => k.includes('nip') || k.includes('niy') || k.includes('nuptk')
    );
    const name = pickRowField(
      row,
      ['nama guru', 'nama lengkap', 'nama', 'nama ustadz', 'nama pengajar'],
      (k) => k.startsWith('nama')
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
        'l/p',
      ],
      (k) => k.includes('jenis kelamin') || k === 'jk' || k.includes('gender') || k.includes('kelamin')
    );
    const gender = parseImportedGender(rawGender);

    const rawSubjects = pickRowField(
      row,
      [
        'mata pelajaran yang diampu',
        'mata pelajaran',
        'mapel yang diampu',
        'mapel diampu',
        'mapel',
        'bidang studi',
      ],
      (k) => k.includes('mapel') || k.includes('mata pelajaran') || k.includes('pelajaran')
    );
    const subjects = parseSubjects(rawSubjects);

    const position =
      pickRowField(
        row,
        ['jabatan / tugas', 'jabatan', 'tugas', 'tugas tambahan'],
        (k) => k.includes('jabatan') || k.includes('tugas')
      ) || 'Guru Mapel';

    const assignedClassId = pickRowField(
      row,
      ['kelas binaan', 'wali kelas', 'walas', 'kelas'],
      (k) => k.includes('binaan') || k.includes('walas')
    );

    const phone =
      pickRowField(
        row,
        ['no whatsapp', 'no. hp / whatsapp', 'no hp', 'nomor hp', 'wa', 'whatsapp', 'telepon', 'no telp'],
        (k) => k.includes('whatsapp') || k.includes('wa') || k.includes('hp') || k.includes('telp')
      ) || '-';

    const email = pickRowField(row, ['email', 'e-mail', 'surel'], (k) => k.includes('email'));
    const address = pickRowField(row, ['alamat', 'alamat domisili'], (k) => k.includes('alamat'));

    const rawStatus = pickRowField(row, ['status', 'status guru']).toLowerCase() || 'aktif';
    const status: Teacher['status'] =
      rawStatus === 'pensiun'
        ? 'pensiun'
        : rawStatus === 'pindah' || rawStatus === 'mutasi'
        ? 'pindah'
        : rawStatus === 'nonaktif' || rawStatus === 'non-aktif'
        ? 'nonaktif'
        : 'aktif';

    const rawAdmin = pickRowField(row, ['admin', 'akses admin', 'acc admin']).toLowerCase();
    const approveAdmin =
      defaultApproveAdmin ||
      rawAdmin === 'ya' ||
      rawAdmin === 'yes' ||
      rawAdmin === 'admin' ||
      rawAdmin === 'acc' ||
      rawAdmin === 'aktif';

    if (name && badgeNumber) {
      list.push({
        badgeNumber: badgeNumber.trim(),
        nip: nip || undefined,
        name: name.trim(),
        gender,
        subjects,
        position,
        assignedClassId: assignedClassId && assignedClassId !== '-' ? assignedClassId : undefined,
        phone,
        email: email || undefined,
        address: address || undefined,
        status,
        isAdmin: approveAdmin,
        adminApprovalStatus: approveAdmin ? 'approved' : 'none',
      });
    }
  }

  return list;
}

export function TeacherBulkImportModal({ onImport, onClose }: TeacherBulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedTeachers, setParsedTeachers] = useState<
    Omit<Teacher, 'id' | 'qrCodeData' | 'createdDate'>[]
  >([]);
  const [fileName, setFileName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [defaultApproveAdmin, setDefaultApproveAdmin] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setErrorMsg(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = event.target?.result;
        const workbook = XLSX.read(data, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];

        let json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
        let extracted = extractTeacherRows(json, defaultApproveAdmin);

        if (extracted.length === 0) {
          const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
          const headerIdx = aoa.findIndex((row) => {
            if (!Array.isArray(row)) return false;
            const cells = row.map((c) => String(c ?? '').trim().toLowerCase());
            return (
              cells.some((c) => c.includes('badge')) &&
              cells.some((c) => c.startsWith('nama'))
            );
          });
          if (headerIdx >= 0) {
            json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
              range: headerIdx,
              defval: '',
            });
            extracted = extractTeacherRows(json, defaultApproveAdmin);
          }
        }

        if (extracted.length === 0) {
          setErrorMsg(
            'Data guru tidak ditemukan dalam file. Pastikan terdapat kolom "No Badge" dan "Nama Guru".'
          );
          setParsedTeachers([]);
        } else {
          setParsedTeachers(extracted);
        }
      } catch (err) {
        console.error(err);
        setErrorMsg('Gagal membaca file Excel. Pastikan format file (.xlsx / .csv) valid.');
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleConfirmImport = () => {
    if (parsedTeachers.length > 0) {
      const finalRows = parsedTeachers.map((t) => ({
        ...t,
        isAdmin: defaultApproveAdmin || t.isAdmin,
        adminApprovalStatus:
          defaultApproveAdmin || t.isAdmin ? ('approved' as const) : t.adminApprovalStatus || 'none',
      }));
      onImport(finalRows, fileName);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
            <h3 className="font-bold text-slate-800 text-base">Import Massal Data Guru (Excel / CSV)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-emerald-950 text-xs">
                  Unduh Template Excel Import Guru
                </h4>
                <p className="text-[11px] text-emerald-800 mt-0.5">
                  Berisi kolom <b>No Badge</b>, <b>NIP/NIY</b>, <b>Nama Guru</b>, <b>Jenis Kelamin (L/P)</b>,{' '}
                  <b>Mata Pelajaran yang Diampu</b>, <b>Jabatan</b>, <b>Kelas Binaan</b>, <b>No WhatsApp</b>, dan <b>Status</b>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => ExportService.downloadTeacherBulkImportTemplate()}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-sm transition active:scale-95 shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Template Guru (.xlsx)</span>
            </button>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={defaultApproveAdmin}
              onChange={(e) => setDefaultApproveAdmin(e.target.checked)}
              className="w-4 h-4 accent-emerald-700 rounded"
            />
            <div>
              <span className="font-bold text-amber-950 block">
                Langsung Setujui (ACC) Seluruh Guru yang Diimpor Sebagai Admin
              </span>
              <span className="text-[11px] text-amber-800">
                Jika tidak dicentang, guru tetap bisa login dengan No Badge namun menunggu ACC Super Admin untuk menu Admin.
              </span>
            </div>
          </label>

          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-2xl p-8 text-center bg-slate-50/50 hover:bg-emerald-50/20 transition cursor-pointer"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />
            <UploadCloud className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-800">
              {fileName ? `File Dipilih: ${fileName}` : 'Klik untuk Upload File Excel / CSV Guru'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Mendukung format .xlsx, .xls, dan .csv
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {parsedTeachers.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-emerald-800">
                  <CheckCircle className="w-4 h-4" />
                  <h4 className="font-bold text-xs">
                    Pratinjau Data Siap Import ({parsedTeachers.length} Guru)
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold border border-blue-200">
                    L: {parsedTeachers.filter((t) => t.gender === 'L').length}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-bold border border-rose-200">
                    P: {parsedTeachers.filter((t) => t.gender === 'P').length}
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-56">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="p-2.5">No Badge</th>
                      <th className="p-2.5">Nama Guru</th>
                      <th className="p-2.5 text-center">L/P</th>
                      <th className="p-2.5">Mapel Diampu</th>
                      <th className="p-2.5">Kelas Binaan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedTeachers.slice(0, 15).map((t, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-mono text-emerald-800 font-bold">{t.badgeNumber}</td>
                        <td className="p-2.5 font-semibold text-slate-900">{t.name}</td>
                        <td className="p-2.5 text-center">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              t.gender === 'L' ? 'bg-blue-50 text-blue-700' : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {t.gender}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-700">
                          {t.subjects.length > 0 ? t.subjects.join(', ') : '-'}
                        </td>
                        <td className="p-2.5 text-slate-600">{t.assignedClassId || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedTeachers.length > 15 && (
                  <p className="p-2 text-center text-[11px] text-slate-400 bg-slate-50">
                    ...dan {parsedTeachers.length - 15} baris guru lainnya.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-200 text-slate-700 hover:bg-white rounded-xl text-xs font-semibold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={parsedTeachers.length === 0}
            className="flex items-center gap-1.5 px-5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-700/20 transition cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Import {parsedTeachers.length > 0 ? `${parsedTeachers.length} Guru` : ''}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
