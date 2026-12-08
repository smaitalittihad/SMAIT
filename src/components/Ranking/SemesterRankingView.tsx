import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  SchoolClass,
  SemesterRankRecord,
  Student,
  User,
} from '../../types';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Crown,
  Download,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  Lock,
  Medal,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Table2,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';

interface SemesterRankingViewProps {
  currentUser: User;
  students: Student[];
  schoolClasses: SchoolClass[];
  semesterRanks: SemesterRankRecord[];
  onSaveRank: (record: SemesterRankRecord) => Promise<void>;
  onBatchSaveRanks: (records: SemesterRankRecord[]) => Promise<void>;
  onDeleteRank: (id: string) => Promise<void>;
  initialSubTab?: 'cek_ranking' | 'input_kelas' | 'ranking_angkatan';
  embeddedInWalas?: boolean;
}

type SubTabKey = 'cek_ranking' | 'input_kelas' | 'ranking_angkatan';

interface DraftRow {
  rankKelas: string;
  rankAngkatan: string;
  notes: string;
}

function getDefaultAcademicPeriod(): { academicYear: string; semester: 'Ganjil' | 'Genap' } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month >= 7) {
    return { academicYear: `${year}/${year + 1}`, semester: 'Ganjil' };
  }
  return { academicYear: `${year - 1}/${year}`, semester: 'Genap' };
}

export function buildSemesterPeriodKey(academicYear: string, semester: 'Ganjil' | 'Genap'): string {
  const cleanYear = academicYear.replace(/[^0-9]/g, '_').replace(/_+/g, '_');
  return `${cleanYear}_${semester.toLowerCase()}`;
}

export function extractGradeLevel(classId: string, schoolClasses: SchoolClass[] = []): string {
  const matched = schoolClasses.find((c) => c.name === classId);
  if (matched?.level?.trim()) {
    return matched.level.trim().toUpperCase();
  }
  const clean = (classId || '').trim().toUpperCase();
  const romanMatch = clean.match(/^(XII|XI|X)(?:\b|[\s_-]|$)/);
  if (romanMatch) return romanMatch[1];
  const numMatch = clean.match(/^(12|11|10)(?:\b|[\s_-]|$)/);
  if (numMatch) {
    return numMatch[1] === '12' ? 'XII' : numMatch[1] === '11' ? 'XI' : 'X';
  }
  return clean.split(/[\s_-]+/)[0] || 'UMUM';
}

function parseRankValue(raw: string): number | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return parsed;
}

function formatRankRecordId(periodKey: string, studentId: string): string {
  return `${periodKey}__${studentId}`;
}

export function SemesterRankingView({
  currentUser,
  students,
  schoolClasses,
  semesterRanks,
  onSaveRank,
  onBatchSaveRanks,
  onDeleteRank,
  initialSubTab = 'cek_ranking',
  embeddedInWalas = false,
}: SemesterRankingViewProps) {
  const defaultPeriod = useMemo(() => getDefaultAcademicPeriod(), []);

  // If existing rank records exist and default period has none yet, let student/admin quickly see latest period
  const latestExistingPeriod = useMemo(() => {
    if (semesterRanks.length === 0) return null;
    const sorted = [...semesterRanks].sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );
    return {
      academicYear: sorted[0].academicYear,
      semester: sorted[0].semester,
    };
  }, [semesterRanks]);

  const [academicYear, setAcademicYear] = useState<string>(() => {
    const defKey = buildSemesterPeriodKey(defaultPeriod.academicYear, defaultPeriod.semester);
    const hasDef = semesterRanks.some((r) => r.periodKey === defKey);
    if (!hasDef && latestExistingPeriod) return latestExistingPeriod.academicYear;
    return defaultPeriod.academicYear;
  });

  const [semester, setSemester] = useState<'Ganjil' | 'Genap'>(() => {
    const defKey = buildSemesterPeriodKey(defaultPeriod.academicYear, defaultPeriod.semester);
    const hasDef = semesterRanks.some((r) => r.periodKey === defKey);
    if (!hasDef && latestExistingPeriod) return latestExistingPeriod.semester;
    return defaultPeriod.semester;
  });

  const isStudent = currentUser.role === 'siswa';
  const isSuperAdmin = currentUser.role === 'super_admin';
  const isWalas = currentUser.role === 'walas';
  const canEdit = isSuperAdmin || isWalas;
  const isLockedToClass = isWalas && Boolean(currentUser.assignedClassId);

  const [subTab, setSubTab] = useState<SubTabKey>(
    canEdit ? initialSubTab : 'cek_ranking'
  );

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  const classes = useMemo(
    () =>
      Array.from(
        new Set([
          ...schoolClasses.map((c) => c.name),
          ...activeStudents.map((s) => s.classId),
        ])
      )
        .filter(Boolean)
        .sort(),
    [schoolClasses, activeStudents]
  );

  const [selectedClass, setSelectedClass] = useState<string>(
    currentUser.assignedClassId || classes[0] || ''
  );

  const activeClass = isLockedToClass
    ? currentUser.assignedClassId || ''
    : selectedClass && classes.includes(selectedClass)
    ? selectedClass
    : currentUser.assignedClassId || classes[0] || '';

  const gradeLevels = useMemo(() => {
    const set = new Set<string>();
    activeStudents.forEach((s) => set.add(extractGradeLevel(s.classId, schoolClasses)));
    schoolClasses.forEach((c) => {
      if (c.level?.trim()) set.add(c.level.trim().toUpperCase());
      else set.add(extractGradeLevel(c.name, schoolClasses));
    });
    return Array.from(set).filter(Boolean).sort();
  }, [activeStudents, schoolClasses]);

  const walasDefaultLevel = useMemo(() => {
    if (currentUser.assignedClassId) {
      return extractGradeLevel(currentUser.assignedClassId, schoolClasses);
    }
    return gradeLevels[0] || 'XII';
  }, [currentUser.assignedClassId, schoolClasses, gradeLevels]);

  const [selectedAngkatan, setSelectedAngkatan] = useState<string>(walasDefaultLevel);
  const effectiveAngkatan =
    selectedAngkatan === 'all' || gradeLevels.includes(selectedAngkatan)
      ? selectedAngkatan
      : gradeLevels[0] || 'XII';
  const [angkatanClassFilter, setAngkatanClassFilter] = useState<string>('all');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'sudah' | 'belum'>('all');
  const [previewStudentId, setPreviewStudentId] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const periodKey = useMemo(
    () => buildSemesterPeriodKey(academicYear, semester),
    [academicYear, semester]
  );

  const academicYearOptions = useMemo(() => {
    const base = ['2024/2025', '2025/2026', '2026/2027', '2027/2028'];
    semesterRanks.forEach((r) => {
      if (r.academicYear && !base.includes(r.academicYear)) {
        base.push(r.academicYear);
      }
    });
    if (!base.includes(academicYear)) base.push(academicYear);
    return Array.from(new Set(base)).sort();
  }, [semesterRanks, academicYear]);

  // Rank map for currently selected period keyed by studentId
  const periodRankByStudentId = useMemo(() => {
    const map = new Map<string, SemesterRankRecord>();
    semesterRanks.forEach((r) => {
      if (r.periodKey === periodKey) {
        map.set(r.studentId, r);
      }
    });
    return map;
  }, [semesterRanks, periodKey]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  // Class students for activeClass
  const classStudents = useMemo(
    () =>
      activeStudents
        .filter((s) => s.classId === activeClass)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [activeStudents, activeClass]
  );

  // Helper to read effective draft/stored values for a student in the active period
  const getRowDraftValue = (studentId: string): DraftRow => {
    const draftKey = `${periodKey}__${studentId}`;
    if (drafts[draftKey]) return drafts[draftKey];
    const saved = periodRankByStudentId.get(studentId);
    return {
      rankKelas:
        saved?.rankKelas !== undefined && saved?.rankKelas !== null ? String(saved.rankKelas) : '',
      rankAngkatan:
        saved?.rankAngkatan !== undefined && saved?.rankAngkatan !== null
          ? String(saved.rankAngkatan)
          : '',
      notes: saved?.notes || '',
    };
  };

  const updateDraftField = (
    studentId: string,
    field: keyof DraftRow,
    value: string
  ) => {
    const draftKey = `${periodKey}__${studentId}`;
    setDrafts((prev) => {
      const current = prev[draftKey] || getRowDraftValue(studentId);
      return {
        ...prev,
        [draftKey]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const isRowDirty = (studentId: string): boolean => {
    const draftKey = `${periodKey}__${studentId}`;
    const d = drafts[draftKey];
    if (!d) return false;
    const saved = periodRankByStudentId.get(studentId);
    const savedKelas =
      saved?.rankKelas !== undefined && saved?.rankKelas !== null ? String(saved.rankKelas) : '';
    const savedAngkatan =
      saved?.rankAngkatan !== undefined && saved?.rankAngkatan !== null
        ? String(saved.rankAngkatan)
        : '';
    const savedNotes = saved?.notes || '';
    return (
      d.rankKelas.trim() !== savedKelas ||
      d.rankAngkatan.trim() !== savedAngkatan ||
      d.notes.trim() !== savedNotes
    );
  };

  const clearDraftKeysForStudents = (studentIds: string[]) => {
    setDrafts((prev) => {
      const next = { ...prev };
      studentIds.forEach((sid) => {
        delete next[`${periodKey}__${sid}`];
      });
      return next;
    });
  };

  // Duplicate rank detector inside activeClass
  const duplicateClassRankCounts = useMemo(() => {
    const counts = new Map<number, number>();
    classStudents.forEach((s) => {
      const val = parseRankValue(getRowDraftValue(s.id).rankKelas);
      if (val !== null) {
        counts.set(val, (counts.get(val) || 0) + 1);
      }
    });
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classStudents, drafts, periodRankByStudentId, periodKey]);

  // Angkatan students
  const angkatanStudents = useMemo(() => {
    return activeStudents
      .filter((s) => {
        const level = extractGradeLevel(s.classId, schoolClasses);
        if (effectiveAngkatan !== 'all' && level !== effectiveAngkatan) return false;
        if (angkatanClassFilter !== 'all' && s.classId !== angkatanClassFilter) return false;
        return true;
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [activeStudents, schoolClasses, effectiveAngkatan, angkatanClassFilter]);

  const angkatanClassesAvailable = useMemo(() => {
    return Array.from(
      new Set(
        activeStudents
          .filter(
            (s) =>
              effectiveAngkatan === 'all' ||
              extractGradeLevel(s.classId, schoolClasses) === effectiveAngkatan
          )
          .map((s) => s.classId)
      )
    ).sort();
  }, [activeStudents, schoolClasses, effectiveAngkatan]);

  const duplicateAngkatanRankCounts = useMemo(() => {
    const counts = new Map<number, number>();
    activeStudents
      .filter(
        (s) =>
          effectiveAngkatan === 'all' ||
          extractGradeLevel(s.classId, schoolClasses) === effectiveAngkatan
      )
      .forEach((s) => {
        const val = parseRankValue(getRowDraftValue(s.id).rankAngkatan);
        if (val !== null) {
          counts.set(val, (counts.get(val) || 0) + 1);
        }
      });
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudents, schoolClasses, effectiveAngkatan, drafts, periodRankByStudentId, periodKey]);

  const handleSaveStudentsList = async (targetStudents: Student[]) => {
    if (!canEdit) return;
    const dirtyStudents = targetStudents.filter((s) => isRowDirty(s.id));
    if (dirtyStudents.length === 0) {
      showToast('ok', 'Tidak ada perubahan baru untuk disimpan.');
      return;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const toSave: SemesterRankRecord[] = [];
      const toDeleteIds: string[] = [];

      for (const s of dirtyStudents) {
        const draft = getRowDraftValue(s.id);
        const rankKelas = parseRankValue(draft.rankKelas);
        const rankAngkatan = parseRankValue(draft.rankAngkatan);
        const notes = draft.notes.trim();
        const docId = formatRankRecordId(periodKey, s.id);

        if (rankKelas === null && rankAngkatan === null && !notes) {
          if (periodRankByStudentId.has(s.id)) {
            toDeleteIds.push(docId);
          }
          continue;
        }

        toSave.push({
          id: docId,
          periodKey,
          academicYear,
          semester,
          studentId: s.id,
          studentNis: s.nis,
          studentName: s.name,
          classId: s.classId,
          gradeLevel: extractGradeLevel(s.classId, schoolClasses),
          rankKelas,
          rankAngkatan,
          notes: notes || undefined,
          updatedAt: nowIso,
          updatedBy: currentUser.name,
          updatedByRole: currentUser.role,
        });
      }

      if (toSave.length > 0) {
        await onBatchSaveRanks(toSave);
      }
      for (const delId of toDeleteIds) {
        await onDeleteRank(delId);
      }

      clearDraftKeysForStudents(dirtyStudents.map((s) => s.id));
      showToast(
        'ok',
        `Berhasil menyimpan ${toSave.length} data ranking${
          toDeleteIds.length > 0 ? ` & mengosongkan ${toDeleteIds.length} baris ke status Belum` : ''
        }.`
      );
    } catch {
      showToast('err', 'Gagal menyimpan data ranking ke server.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetRowToBelum = async (student: Student) => {
    if (!canEdit) return;
    const docId = formatRankRecordId(periodKey, student.id);
    clearDraftKeysForStudents([student.id]);
    if (periodRankByStudentId.has(student.id)) {
      setIsSaving(true);
      try {
        await onDeleteRank(docId);
        showToast('ok', `Ranking ${student.name} dikosongkan (status: Belum).`);
      } finally {
        setIsSaving(false);
      }
    } else {
      showToast('ok', `Input ${student.name} dibersihkan.`);
    }
  };

  const handleSaveSingleRow = async (student: Student) => {
    if (!canEdit) return;
    const draft = getRowDraftValue(student.id);
    const rankKelas = parseRankValue(draft.rankKelas);
    const rankAngkatan = parseRankValue(draft.rankAngkatan);
    const notes = draft.notes.trim();
    const docId = formatRankRecordId(periodKey, student.id);

    setIsSaving(true);
    try {
      if (rankKelas === null && rankAngkatan === null && !notes) {
        if (periodRankByStudentId.has(student.id)) {
          await onDeleteRank(docId);
        }
        clearDraftKeysForStudents([student.id]);
        showToast('ok', `Ranking ${student.name} diset ke status Belum.`);
        return;
      }

      await onSaveRank({
        id: docId,
        periodKey,
        academicYear,
        semester,
        studentId: student.id,
        studentNis: student.nis,
        studentName: student.name,
        classId: student.classId,
        gradeLevel: extractGradeLevel(student.classId, schoolClasses),
        rankKelas,
        rankAngkatan,
        notes: notes || undefined,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.name,
        updatedByRole: currentUser.role,
      });
      clearDraftKeysForStudents([student.id]);
      showToast('ok', `Ranking ${student.name} berhasil disimpan.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadClassTemplate = () => {
    if (classStudents.length === 0) return;
    const rows = classStudents.map((s, idx) => {
      const rec = periodRankByStudentId.get(s.id);
      return {
        No: idx + 1,
        NIS: s.nis,
        'Nama Siswa': s.name,
        Kelas: s.classId,
        'Ranking Kelas': rec?.rankKelas ?? '',
        'Ranking Angkatan': rec?.rankAngkatan ?? '',
        Catatan: rec?.notes ?? '',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 32 },
      { wch: 12 },
      { wch: 16 },
      { wch: 18 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Ranking');
    XLSX.writeFile(
      wb,
      `Template_Ranking_${activeClass.replace(/\s+/g, '_')}_${semester}_${academicYear.replace(
        /\//g,
        '-'
      )}.xlsx`
    );
  };

  const handleDownloadAngkatanTemplate = () => {
    if (angkatanStudents.length === 0) return;
    const rows = angkatanStudents.map((s, idx) => {
      const rec = periodRankByStudentId.get(s.id);
      return {
        No: idx + 1,
        NIS: s.nis,
        'Nama Siswa': s.name,
        Kelas: s.classId,
        Angkatan: extractGradeLevel(s.classId, schoolClasses),
        'Ranking Kelas': rec?.rankKelas ?? '',
        'Ranking Angkatan': rec?.rankAngkatan ?? '',
        Catatan: rec?.notes ?? '',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 32 },
      { wch: 12 },
      { wch: 11 },
      { wch: 16 },
      { wch: 18 },
      { wch: 28 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Angkatan');
    XLSX.writeFile(
      wb,
      `Template_Ranking_Angkatan_${effectiveAngkatan}_${semester}_${academicYear.replace(
        /\//g,
        '-'
      )}.xlsx`
    );
  };

  const handleExportExcel = (targetList: Student[], scopeLabel: string) => {
    const rows = targetList.map((s, idx) => {
      const rec = periodRankByStudentId.get(s.id);
      return {
        No: idx + 1,
        NIS: s.nis,
        'Nama Siswa': s.name,
        Kelas: s.classId,
        Angkatan: extractGradeLevel(s.classId, schoolClasses),
        'Ranking Kelas': rec?.rankKelas ?? 'Belum',
        'Ranking Angkatan': rec?.rankAngkatan ?? 'Belum',
        Catatan: rec?.notes || '-',
        'Diperbarui Oleh': rec?.updatedBy || '-',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 32 },
      { wch: 12 },
      { wch: 10 },
      { wch: 15 },
      { wch: 18 },
      { wch: 28 },
      { wch: 22 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ranking Semester');
    XLSX.writeFile(
      wb,
      `Ranking_${scopeLabel}_${semester}_${academicYear.replace(/\//g, '-')}.xlsx`
    );
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canEdit) return;

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      let headerIdx = matrix.findIndex((row) =>
        Array.isArray(row) &&
        row.some((cell) => {
          const val = String(cell ?? '').trim().toLowerCase();
          return val === 'nis' || val === 'no induk' || val === 'nama siswa' || val === 'nama';
        })
      );
      if (headerIdx < 0) headerIdx = 0;
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
        range: headerIdx,
      });

      const baseStudents =
        subTab === 'ranking_angkatan'
          ? isSuperAdmin
            ? activeStudents
            : angkatanStudents
          : classStudents;
      const studentByNis = new Map(baseStudents.map((s) => [s.nis.trim(), s]));
      const studentByName = new Map(
        baseStudents.map((s) => [s.name.trim().toUpperCase(), s])
      );
      if (subTab === 'ranking_angkatan') {
        angkatanStudents.forEach((s) => {
          studentByNis.set(s.nis.trim(), s);
          studentByName.set(s.name.trim().toUpperCase(), s);
        });
      }

      const importedRecords: SemesterRankRecord[] = [];
      const nowIso = new Date().toISOString();

      rawRows.forEach((row) => {
        const normalized: Record<string, string> = {};
        Object.entries(row).forEach(([k, v]) => {
          normalized[k.trim().toLowerCase()] = String(v ?? '').trim();
        });

        const nis = normalized['nis'] || normalized['no induk'] || '';
        const nama = normalized['nama siswa'] || normalized['nama'] || '';
        const matched =
          (nis ? studentByNis.get(nis) : undefined) ||
          (nama ? studentByName.get(nama.toUpperCase()) : undefined);
        if (!matched) return;

        const rkRaw = normalized['ranking kelas'] ?? normalized['rank kelas'] ?? normalized['ranking'] ?? '';
        const raRaw = normalized['ranking angkatan'] ?? normalized['rank angkatan'] ?? '';
        const rawCatatan = normalized['catatan'] ?? normalized['keterangan'] ?? '';
        const catatan = rawCatatan === '-' ? '' : rawCatatan;

        const rankKelas = parseRankValue(rkRaw);
        const rankAngkatan = parseRankValue(raRaw);

        if (rankKelas === null && rankAngkatan === null && !catatan) return;

        const existing = periodRankByStudentId.get(matched.id);
        importedRecords.push({
          id: formatRankRecordId(periodKey, matched.id),
          periodKey,
          academicYear,
          semester,
          studentId: matched.id,
          studentNis: matched.nis,
          studentName: matched.name,
          classId: matched.classId,
          gradeLevel: extractGradeLevel(matched.classId, schoolClasses),
          rankKelas: rankKelas !== null ? rankKelas : existing?.rankKelas ?? null,
          rankAngkatan: rankAngkatan !== null ? rankAngkatan : existing?.rankAngkatan ?? null,
          notes: catatan || existing?.notes || undefined,
          updatedAt: nowIso,
          updatedBy: currentUser.name,
          updatedByRole: currentUser.role,
        });
      });

      if (importedRecords.length === 0) {
        showToast(
          'err',
          `Tidak ada data cocok. Pastikan kolom NIS atau Nama Siswa sesuai daftar siswa ${
            subTab === 'ranking_angkatan' ? 'angkatan' : 'kelas'
          }.`
        );
      } else {
        await onBatchSaveRanks(importedRecords);
        clearDraftKeysForStudents(importedRecords.map((r) => r.studentId));
        showToast(
          'ok',
          `Berhasil mengimpor ${importedRecords.length} data ranking ${
            subTab === 'ranking_angkatan' ? 'angkatan' : 'kelas'
          } dari Excel.`
        );
      }
    } catch {
      showToast('err', 'Gagal membaca file Excel. Gunakan template yang tersedia.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // =========================================================================
  // ROLE 1: SISWA VIEW (ONLY OWN RANKING WITH GIANT RANKING NUMERALS / BELUM)
  // =========================================================================
  if (isStudent) {
    const myStudent = students.find((s) => s.id === currentUser.studentId) || null;
    if (!myStudent) {
      return (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">Data Siswa Tidak Ditemukan</h2>
          <p className="text-xs text-slate-500">
            Akun Anda tidak terhubung ke data siswa aktif. Hubungi admin sekolah.
          </p>
        </div>
      );
    }

    const myClassSize = activeStudents.filter((s) => s.classId === myStudent.classId).length;
    const myLevel = extractGradeLevel(myStudent.classId, schoolClasses);
    const myAngkatanSize = activeStudents.filter(
      (s) => extractGradeLevel(s.classId, schoolClasses) === myLevel
    ).length;

    const myRecord = periodRankByStudentId.get(myStudent.id) || null;
    const hasClassRank = typeof myRecord?.rankKelas === 'number' && myRecord.rankKelas > 0;
    const hasAngkatanRank =
      typeof myRecord?.rankAngkatan === 'number' && myRecord.rankAngkatan > 0;

    // Collect distinct periods where this student already has a record
    const myAvailablePeriods = semesterRanks
      .filter((r) => r.studentId === myStudent.id && (r.rankKelas || r.rankAngkatan))
      .map((r) => ({
        periodKey: r.periodKey,
        academicYear: r.academicYear,
        semester: r.semester,
      }));

    return (
      <div className="space-y-6">
        {/* Student Header */}
        <div className="bg-gradient-to-br from-emerald-900 via-teal-900 to-slate-900 text-white p-6 rounded-3xl shadow-lg border border-emerald-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 text-xs font-extrabold">
              <Trophy className="w-4 h-4" />
              <span>Cek Ranking Kelas &amp; Angkatan — Ujian Semester</span>
            </div>
            <h2 className="text-2xl font-black tracking-tight">{myStudent.name}</h2>
            <p className="text-xs text-emerald-200 font-mono">
              NIS: {myStudent.nis} · Kelas {myStudent.classId} · Angkatan {myLevel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-white/10 p-2.5 rounded-2xl border border-white/15">
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-3 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold"
              aria-label="Pilih Tahun Ajaran"
            >
              {academicYearOptions.map((y) => (
                <option key={y} value={y}>
                  TA {y}
                </option>
              ))}
            </select>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value as 'Ganjil' | 'Genap')}
              className="px-3 py-2 bg-amber-400 text-emerald-950 rounded-xl text-xs font-black"
              aria-label="Pilih Semester"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>
        </div>

        {myAvailablePeriods.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-500">Periode Tersedia:</span>
            {myAvailablePeriods.map((p) => (
              <button
                key={p.periodKey}
                type="button"
                onClick={() => {
                  setAcademicYear(p.academicYear);
                  setSemester(p.semester);
                }}
                className={`px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                  p.periodKey === periodKey
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-400'
                }`}
              >
                {p.semester} {p.academicYear}
              </button>
            ))}
          </div>
        )}

        {/* Two Giant Ranking Display Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: Ranking Kelas */}
          <div
            className={`relative overflow-hidden rounded-3xl border-2 p-7 shadow-md flex flex-col justify-between min-h-[270px] ${
              hasClassRank
                ? myRecord!.rankKelas! <= 3
                  ? 'bg-gradient-to-br from-amber-50 via-white to-emerald-50 border-amber-300'
                  : 'bg-gradient-to-br from-emerald-50 via-white to-teal-50 border-emerald-300'
                : 'bg-gradient-to-br from-amber-50/70 via-white to-slate-50 border-amber-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-emerald-800">
                  Ranking Kelas {myStudent.classId}
                </p>
                <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  Ujian Semester {semester} · TA {academicYear}
                </p>
              </div>
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  hasClassRank
                    ? myRecord!.rankKelas! <= 3
                      ? 'bg-amber-400 text-emerald-950 shadow-sm'
                      : 'bg-emerald-700 text-white shadow-sm'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {hasClassRank ? (
                  myRecord!.rankKelas! <= 3 ? (
                    <Crown className="w-6 h-6" />
                  ) : (
                    <Medal className="w-6 h-6" />
                  )
                ) : (
                  <Clock className="w-6 h-6" />
                )}
              </div>
            </div>

            <div className="my-6 flex flex-col items-center justify-center text-center">
              {hasClassRank ? (
                <>
                  <div className="flex items-baseline justify-center gap-2">
                    <span className="text-3xl sm:text-4xl font-black text-emerald-700/70">#</span>
                    <span className="text-7xl sm:text-8xl md:text-9xl font-black tracking-tighter text-emerald-900 tabular-nums leading-none">
                      {myRecord!.rankKelas}
                    </span>
                  </div>
                  {myRecord!.rankKelas! <= 3 && (
                    <span className="mt-3 px-3.5 py-1 rounded-full bg-amber-400 text-emerald-950 text-xs font-black uppercase tracking-wide shadow-xs">
                      Peringkat {myRecord!.rankKelas} Terbaik Kelas
                    </span>
                  )}
                </>
              ) : (
                <div className="space-y-2 py-2">
                  <div className="inline-flex items-center gap-2 px-5 py-2 rounded-2xl bg-amber-100 border border-amber-300 text-amber-800">
                    <Clock className="w-6 h-6 text-amber-600" />
                    <span className="text-4xl sm:text-5xl font-black tracking-tight uppercase">
                      Belum
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-amber-800/90 max-w-xs mx-auto">
                    Ranking kelas belum diinput oleh Wali Kelas untuk periode ini.
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-500">Jumlah Siswa Kelas</span>
              <span className="font-black text-slate-800 tabular-nums">
                {myClassSize} Siswa
              </span>
            </div>
          </div>

          {/* Card 2: Ranking Angkatan */}
          <div
            className={`relative overflow-hidden rounded-3xl border-2 p-7 shadow-md flex flex-col justify-between min-h-[270px] ${
              hasAngkatanRank
                ? myRecord!.rankAngkatan! <= 3
                  ? 'bg-gradient-to-br from-amber-50 via-white to-indigo-50 border-amber-300'
                  : 'bg-gradient-to-br from-sky-50 via-white to-indigo-50 border-sky-300'
                : 'bg-gradient-to-br from-slate-50 via-white to-amber-50/60 border-amber-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-indigo-800">
                  Ranking Angkatan {myLevel}
                </p>
                <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  Tingkat {myLevel} · Semester {semester} {academicYear}
                </p>
              </div>
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  hasAngkatanRank
                    ? myRecord!.rankAngkatan! <= 3
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'bg-indigo-700 text-white shadow-sm'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {hasAngkatanRank ? <Award className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
              </div>
            </div>

            <div className="my-6 flex flex-col items-center justify-center text-center">
              {hasAngkatanRank ? (
                <>
                  <div className="flex items-baseline justify-center gap-2">
                    <span className="text-3xl sm:text-4xl font-black text-indigo-700/70">#</span>
                    <span className="text-7xl sm:text-8xl md:text-9xl font-black tracking-tighter text-indigo-950 tabular-nums leading-none">
                      {myRecord!.rankAngkatan}
                    </span>
                  </div>
                  {myRecord!.rankAngkatan! <= 10 && (
                    <span className="mt-3 px-3.5 py-1 rounded-full bg-indigo-700 text-white text-xs font-black uppercase tracking-wide shadow-xs">
                      10 Besar Angkatan {myLevel}
                    </span>
                  )}
                </>
              ) : (
                <div className="space-y-2 py-2">
                  <div className="inline-flex items-center gap-2 px-5 py-2 rounded-2xl bg-amber-100 border border-amber-300 text-amber-800">
                    <Clock className="w-6 h-6 text-amber-600" />
                    <span className="text-4xl sm:text-5xl font-black tracking-tight uppercase">
                      Belum
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-amber-800/90 max-w-xs mx-auto">
                    Ranking angkatan belum diinput oleh Wali Kelas atau Super Admin.
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-500">Jumlah Siswa Angkatan {myLevel}</span>
              <span className="font-black text-slate-800 tabular-nums">
                {myAngkatanSize} Siswa
              </span>
            </div>
          </div>
        </div>

        {/* Walas Note & Audit Trail */}
        {(myRecord?.notes || myRecord?.updatedAt) && (
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 uppercase">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Catatan Wali Kelas</span>
              </div>
              <p className="text-sm font-medium text-slate-800">
                {myRecord.notes || 'Terus tingkatkan semangat belajar dan ibadah Anda.'}
              </p>
            </div>
            {myRecord.updatedAt && (
              <div className="text-[11px] text-slate-400 font-mono shrink-0 text-left sm:text-right">
                <p>Diinput oleh: {myRecord.updatedBy}</p>
                <p>{new Date(myRecord.updatedAt).toLocaleString('id-ID')}</p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ROLE 2: WALI KELAS & SUPER ADMIN (CEK RANKING + TABEL INPUT + ANGKATAN)
  // =========================================================================

  // Class KPI stats
  const classStats = useMemo(() => {
    let sudahKelas = 0;
    let belumKelas = 0;
    let sudahAngkatan = 0;

    classStudents.forEach((s) => {
      const rec = periodRankByStudentId.get(s.id);
      if (rec?.rankKelas && rec.rankKelas > 0) sudahKelas++;
      else belumKelas++;
      if (rec?.rankAngkatan && rec.rankAngkatan > 0) sudahAngkatan++;
    });

    return {
      total: classStudents.length,
      sudahKelas,
      belumKelas,
      sudahAngkatan,
    };
  }, [classStudents, periodRankByStudentId]);

  const filteredClassStudentsForCheck = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents
      .filter((s) => {
        const rec = periodRankByStudentId.get(s.id);
        const hasRank = Boolean(rec?.rankKelas && rec.rankKelas > 0);
        if (statusFilter === 'sudah' && !hasRank) return false;
        if (statusFilter === 'belum' && hasRank) return false;
        if (!q) return true;
        return s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const ra = periodRankByStudentId.get(a.id)?.rankKelas ?? Number.MAX_SAFE_INTEGER;
        const rb = periodRankByStudentId.get(b.id)?.rankKelas ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return a.name.localeCompare(b.name);
      });
  }, [classStudents, periodRankByStudentId, searchQuery, statusFilter]);

  const filteredClassStudentsForInput = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter((s) => {
      const rec = periodRankByStudentId.get(s.id);
      const hasRank = Boolean(rec?.rankKelas && rec.rankKelas > 0);
      if (statusFilter === 'sudah' && !hasRank) return false;
      if (statusFilter === 'belum' && hasRank) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q);
    });
  }, [classStudents, periodRankByStudentId, searchQuery, statusFilter]);

  const filteredAngkatanStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return angkatanStudents
      .filter((s) => {
        const rec = periodRankByStudentId.get(s.id);
        const hasAngkatan = Boolean(rec?.rankAngkatan && rec.rankAngkatan > 0);
        if (statusFilter === 'sudah' && !hasAngkatan) return false;
        if (statusFilter === 'belum' && hasAngkatan) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.classId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ra = periodRankByStudentId.get(a.id)?.rankAngkatan ?? Number.MAX_SAFE_INTEGER;
        const rb = periodRankByStudentId.get(b.id)?.rankAngkatan ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name);
      });
  }, [angkatanStudents, periodRankByStudentId, searchQuery, statusFilter]);

  const dirtyClassCount = useMemo(
    () => classStudents.filter((s) => isRowDirty(s.id)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [classStudents, drafts, periodRankByStudentId, periodKey]
  );

  const dirtyAngkatanCount = useMemo(
    () => angkatanStudents.filter((s) => isRowDirty(s.id)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [angkatanStudents, drafts, periodRankByStudentId, periodKey]
  );

  const highlightedStudent = useMemo(() => {
    return (
      filteredClassStudentsForCheck.find((s) => s.id === previewStudentId) ||
      filteredClassStudentsForCheck[0] ||
      classStudents[0] ||
      null
    );
  }, [filteredClassStudentsForCheck, classStudents, previewStudentId]);

  const highlightedRecord = highlightedStudent
    ? periodRankByStudentId.get(highlightedStudent.id) || null
    : null;

  return (
    <div className="space-y-5">
      {/* Header Banner (unless hidden when embedded or simplified) */}
      {!embeddedInWalas && (
        <div className="bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white p-6 rounded-3xl shadow-lg border border-emerald-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/30 text-[11px] font-extrabold text-amber-300">
              <Trophy className="w-3.5 h-3.5" />
              <span>Ujian Semester · Ranking Kelas &amp; Angkatan</span>
            </div>
            <h2 className="text-2xl font-black mt-2">
              Cek &amp; Kelola Ranking Ujian Semester
            </h2>
            <p className="text-xs text-emerald-200 mt-1">
              {canEdit
                ? 'Wali Kelas dan Super Admin dapat mengisi tabel ranking kelas anak binaan serta ranking angkatan.'
                : 'Mode lihat saja — penambahan & perubahan ranking hanya oleh Wali Kelas dan Super Admin.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-3 py-2 bg-white text-slate-900 rounded-xl text-xs font-bold shadow-xs"
            >
              {academicYearOptions.map((y) => (
                <option key={y} value={y}>
                  TA {y}
                </option>
              ))}
            </select>

            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value as 'Ganjil' | 'Genap')}
              className="px-3 py-2 bg-amber-400 text-emerald-950 rounded-xl text-xs font-black shadow-xs"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>
        </div>
      )}

      {/* Embedded Walas compact period selector */}
      {embeddedInWalas && (
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Ranking Ujian Semester — Kelas {activeClass || '-'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Isi tabel ranking anak kelas Anda &amp; ranking angkatan; kosongkan jika belum ada (status: Belum).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              {academicYearOptions.map((y) => (
                <option key={y} value={y}>
                  TA {y}
                </option>
              ))}
            </select>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value as 'Ganjil' | 'Genap')}
              className="px-3 py-1.5 bg-amber-50 border border-amber-300 rounded-xl text-xs font-black text-amber-900"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 gap-1">
          <button
            type="button"
            onClick={() => setSubTab('cek_ranking')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              subTab === 'cek_ranking'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Cek Ranking Kelas</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setSubTab('input_kelas')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                subTab === 'input_kelas'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Tabel Isian Ranking Kelas</span>
              {dirtyClassCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-400 text-emerald-950 text-[10px] font-black">
                  {dirtyClassCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSubTab('ranking_angkatan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              subTab === 'ranking_angkatan'
                ? 'bg-indigo-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Ranking Angkatan</span>
            {dirtyAngkatanCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black">
                {dirtyAngkatanCount}
              </span>
            )}
          </button>
        </div>

        {!canEdit && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600">
            <Lock className="w-3.5 h-3.5" />
            <span>Hanya Wali Kelas &amp; Super Admin yang dapat menginput ranking</span>
          </div>
        )}
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Hidden Excel File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleImportExcel}
        className="hidden"
      />

      {/* Warning if Walas has no assigned class on class-scoped tabs */}
      {isWalas && !currentUser.assignedClassId && subTab !== 'ranking_angkatan' ? (
        <div className="bg-white p-8 rounded-2xl border border-amber-200 text-center space-y-2">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h3 className="text-base font-extrabold text-slate-900">
            Kelas Binaan Wali Kelas Belum Diatur
          </h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Hubungi Super Admin untuk menetapkan kelas binaan Anda di menu Kontrol &amp; Kelola Admin agar tabel ranking kelas Anda tampil otomatis. Anda tetap dapat membuka tab <b>Ranking Angkatan</b>.
          </p>
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* TAB 1 & TAB 2 SHARED CLASS CONTROLS                                */}
      {/* =================================================================== */}
      {(subTab === 'cek_ranking' || subTab === 'input_kelas') &&
        !(isWalas && !currentUser.assignedClassId) && (
          <>
            {/* Class KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Siswa Kelas {activeClass || '-'}</span>
                  <Users className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-black text-slate-900 mt-1">{classStats.total}</p>
                <p className="text-[11px] text-slate-400">Siswa aktif</p>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                  <span>Sudah Input Ranking Kelas</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-black text-emerald-700 mt-1">
                  {classStats.sudahKelas}
                </p>
                <p className="text-[11px] text-emerald-600">
                  {classStats.total > 0
                    ? `${Math.round((classStats.sudahKelas / classStats.total) * 100)}% selesai`
                    : '0%'}
                </p>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
                  <span>Belum Diinput</span>
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <p className="text-2xl font-black text-amber-700 mt-1">
                  {classStats.belumKelas}
                </p>
                <p className="text-[11px] text-amber-600 font-semibold">
                  Tampil &ldquo;Belum&rdquo; di portal siswa
                </p>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
                  <span>Sudah Ranking Angkatan</span>
                  <Award className="w-4 h-4 text-indigo-600" />
                </div>
                <p className="text-2xl font-black text-indigo-700 mt-1">
                  {classStats.sudahAngkatan}
                </p>
                <p className="text-[11px] text-slate-400">
                  Angkatan {extractGradeLevel(activeClass, schoolClasses)}
                </p>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {!isLockedToClass ? (
                  <select
                    value={activeClass}
                    onChange={(e) => {
                      setSelectedClass(e.target.value);
                      setPreviewStudentId('');
                    }}
                    className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-extrabold text-emerald-950"
                  >
                    {classes.map((c) => (
                      <option key={c} value={c}>
                        Kelas {c}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-extrabold text-emerald-900">
                    Kelas Binaan: {activeClass}
                  </span>
                )}

                <div className="inline-flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                  {(
                    [
                      { id: 'all', label: `Semua (${classStats.total})` },
                      { id: 'sudah', label: `Sudah (${classStats.sudahKelas})` },
                      { id: 'belum', label: `Belum (${classStats.belumKelas})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={`px-3 py-1 rounded-lg cursor-pointer transition ${
                        statusFilter === f.id
                          ? 'bg-white text-emerald-800 shadow-2xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama atau NIS..."
                    className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleExportExcel(classStudents, `Kelas_${activeClass.replace(/\s+/g, '_')}`)
                  }
                  disabled={classStudents.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-amber-300" />
                  <span>Ekspor Excel</span>
                </button>
              </div>
            </div>
          </>
        )}

      {/* =================================================================== */}
      {/* TAB 1 CONTENT: CEK RANKING KELAS (OVERSIZED RANK DISPLAY & TABLE)   */}
      {/* =================================================================== */}
      {subTab === 'cek_ranking' && !(isWalas && !currentUser.assignedClassId) && (
        <div className="space-y-5">
          {/* Giant Spotlight Card for Selected Student */}
          {highlightedStudent && (
            <div className="bg-gradient-to-br from-emerald-900 via-teal-900 to-slate-900 text-white p-6 rounded-3xl shadow-md border border-emerald-700/60">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="space-y-2 max-w-md">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold text-amber-300">
                    <Eye className="w-3.5 h-3.5" />
                    <span>Pratinjau Tampilan Siswa (Klik baris tabel di bawah untuk ganti)</span>
                  </span>
                  <h3 className="text-xl font-black">{highlightedStudent.name}</h3>
                  <p className="text-xs text-emerald-200 font-mono">
                    NIS: {highlightedStudent.nis} · Kelas {highlightedStudent.classId} · Semester{' '}
                    {semester} {academicYear}
                  </p>
                  {highlightedRecord?.notes && (
                    <p className="text-xs text-amber-100 bg-white/10 px-3 py-2 rounded-xl border border-white/10">
                      Catatan: {highlightedRecord.notes}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 shrink-0">
                  {/* Giant Class Rank Preview Box */}
                  <div className="bg-white text-slate-900 rounded-2xl px-6 py-4 min-w-[200px] text-center shadow-sm">
                    <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700">
                      Ranking Kelas
                    </p>
                    {highlightedRecord?.rankKelas ? (
                      <div className="mt-1 flex items-baseline justify-center gap-1">
                        <span className="text-2xl font-black text-emerald-600">#</span>
                        <span className="text-6xl font-black tracking-tighter text-emerald-900 tabular-nums leading-none">
                          {highlightedRecord.rankKelas}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-2">
                        <span className="inline-block px-4 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-3xl font-black uppercase">
                          Belum
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      dari {classStats.total} siswa
                    </p>
                  </div>

                  {/* Giant Angkatan Rank Preview Box */}
                  <div className="bg-white text-slate-900 rounded-2xl px-6 py-4 min-w-[200px] text-center shadow-sm">
                    <p className="text-[10px] font-black uppercase tracking-widest text-indigo-700">
                      Ranking Angkatan {extractGradeLevel(highlightedStudent.classId, schoolClasses)}
                    </p>
                    {highlightedRecord?.rankAngkatan ? (
                      <div className="mt-1 flex items-baseline justify-center gap-1">
                        <span className="text-2xl font-black text-indigo-500">#</span>
                        <span className="text-6xl font-black tracking-tighter text-indigo-950 tabular-nums leading-none">
                          {highlightedRecord.rankAngkatan}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-2">
                        <span className="inline-block px-4 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-3xl font-black uppercase">
                          Belum
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 mt-1.5">Tingkat Angkatan</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Check Ranking Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <tr>
                    <th className="py-3 px-4 text-center w-36">Ranking Kelas</th>
                    <th className="py-3 px-3 text-center w-36">Ranking Angkatan</th>
                    <th className="py-3 px-3">Nama Siswa &amp; NIS</th>
                    <th className="py-3 px-3">Catatan Walas</th>
                    <th className="py-3 px-4 text-right">Status &amp; Diperbarui</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredClassStudentsForCheck.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        Tidak ada siswa kelas ini yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredClassStudentsForCheck.map((stu) => {
                      const rec = periodRankByStudentId.get(stu.id);
                      const hasKelas = Boolean(rec?.rankKelas && rec.rankKelas > 0);
                      const hasAngkatan = Boolean(rec?.rankAngkatan && rec.rankAngkatan > 0);
                      const isSelected = highlightedStudent?.id === stu.id;

                      return (
                        <tr
                          key={stu.id}
                          onClick={() => setPreviewStudentId(stu.id)}
                          className={`cursor-pointer transition ${
                            isSelected ? 'bg-emerald-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-4 text-center">
                            {hasKelas ? (
                              <span
                                className={`inline-flex items-center justify-center min-w-[64px] px-3 py-1 rounded-xl text-2xl font-black ${
                                  rec!.rankKelas === 1
                                    ? 'bg-amber-400 text-emerald-950 shadow-2xs'
                                    : rec!.rankKelas! <= 3
                                    ? 'bg-emerald-700 text-white shadow-2xs'
                                    : 'bg-emerald-100 text-emerald-900'
                                }`}
                              >
                                #{rec!.rankKelas}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 text-xs font-black uppercase">
                                <Clock className="w-3.5 h-3.5" />
                                <span>Belum</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {hasAngkatan ? (
                              <span className="inline-flex items-center justify-center min-w-[56px] px-2.5 py-1 rounded-xl bg-indigo-100 text-indigo-900 text-xl font-black">
                                #{rec!.rankAngkatan}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold uppercase">
                                Belum
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-bold text-slate-900 text-sm">{stu.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              NIS: {stu.nis} · Kelas {stu.classId}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-slate-600">{rec?.notes || '-'}</td>
                          <td className="py-3 px-4 text-right">
                            {hasKelas || hasAngkatan ? (
                              <div className="space-y-0.5">
                                <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                                  Sudah Diinput
                                </span>
                                {rec?.updatedBy && (
                                  <p className="text-[10px] text-slate-400">{rec.updatedBy}</p>
                                )}
                              </div>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase">
                                Belum Diinput
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2 CONTENT: TABEL ISIAN RANKING ANAK KELAS (WALAS & SUPER ADMIN) */}
      {/* =================================================================== */}
      {subTab === 'input_kelas' &&
        canEdit &&
        !(isWalas && !currentUser.assignedClassId) && (
          <div className="space-y-4">
            {/* Action Bar: Template, Import, & Batch Save */}
            <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-extrabold text-emerald-950">
                  Tabel Pengisian Ranking Anak Kelas {activeClass} ({semester} {academicYear})
                </p>
                <p className="text-[11px] text-emerald-800">
                  Ketik angka peringkat kelas &amp; peringkat angkatan langsung di tabel. Biarkan kosong jika siswa belum memiliki ranking (otomatis tertulis <b>Belum</b>).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadClassTemplate}
                  disabled={classStudents.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-900 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template Excel</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-900 text-xs font-bold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Excel</span>
                </button>

                <button
                  type="button"
                  disabled={isSaving || dirtyClassCount === 0}
                  onClick={() => handleSaveStudentsList(classStudents)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4 text-amber-300" />
                  <span>
                    {isSaving
                      ? 'Menyimpan...'
                      : `Simpan Semua Perubahan${dirtyClassCount > 0 ? ` (${dirtyClassCount})` : ''}`}
                  </span>
                </button>
              </div>
            </div>

            {/* Editable Ranking Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <tr>
                      <th className="py-3 px-4 w-12">No</th>
                      <th className="py-3 px-3 min-w-[220px]">Nama Siswa &amp; NIS</th>
                      <th className="py-3 px-3 text-center w-40">Ranking Kelas</th>
                      <th className="py-3 px-3 text-center w-40">Ranking Angkatan</th>
                      <th className="py-3 px-3 min-w-[200px]">Catatan Walas (Opsional)</th>
                      <th className="py-3 px-4 text-right w-44">Status &amp; Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {filteredClassStudentsForInput.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          Tidak ada siswa aktif di kelas ini.
                        </td>
                      </tr>
                    ) : (
                      filteredClassStudentsForInput.map((stu, idx) => {
                        const row = getRowDraftValue(stu.id);
                        const dirty = isRowDirty(stu.id);
                        const parsedKelas = parseRankValue(row.rankKelas);
                        const parsedAngkatan = parseRankValue(row.rankAngkatan);
                        const isDupKelas =
                          parsedKelas !== null &&
                          (duplicateClassRankCounts.get(parsedKelas) || 0) > 1;
                        const saved = periodRankByStudentId.get(stu.id);
                        const hasSaved = Boolean(saved?.rankKelas || saved?.rankAngkatan);

                        return (
                          <tr
                            key={stu.id}
                            className={dirty ? 'bg-amber-50/50' : 'hover:bg-slate-50'}
                          >
                            <td className="py-2.5 px-4 font-mono text-slate-400">{idx + 1}</td>
                            <td className="py-2.5 px-3">
                              <p className="font-bold text-slate-900">{stu.name}</p>
                              <p className="text-[11px] font-mono text-slate-500">
                                NIS: {stu.nis} · {stu.classId}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={1}
                                  value={row.rankKelas}
                                  onChange={(e) =>
                                    updateDraftField(stu.id, 'rankKelas', e.target.value)
                                  }
                                  placeholder="Belum"
                                  aria-label={`Ranking kelas ${stu.name}`}
                                  className={`w-28 px-2.5 py-1.5 rounded-xl border text-center text-lg font-black tabular-nums focus:outline-none focus:ring-2 ${
                                    isDupKelas
                                      ? 'border-amber-400 bg-amber-50 text-amber-900 focus:ring-amber-400'
                                      : parsedKelas !== null
                                      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 focus:ring-emerald-500'
                                      : 'border-slate-200 bg-slate-50 text-slate-700 focus:ring-emerald-500'
                                  }`}
                                />
                                {isDupKelas && (
                                  <span className="text-[10px] font-bold text-amber-700">
                                    Angka ganda di kelas
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="number"
                                min={1}
                                value={row.rankAngkatan}
                                onChange={(e) =>
                                  updateDraftField(stu.id, 'rankAngkatan', e.target.value)
                                }
                                placeholder="Belum"
                                aria-label={`Ranking angkatan ${stu.name}`}
                                className={`w-28 px-2.5 py-1.5 rounded-xl border text-center text-lg font-black tabular-nums focus:outline-none focus:ring-2 ${
                                  parsedAngkatan !== null
                                    ? 'border-indigo-300 bg-indigo-50/70 text-indigo-950 focus:ring-indigo-500'
                                    : 'border-slate-200 bg-slate-50 text-slate-700 focus:ring-indigo-500'
                                }`}
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) =>
                                  updateDraftField(stu.id, 'notes', e.target.value)
                                }
                                placeholder="Catatan prestasi / pesan walas..."
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                              />
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {dirty ? (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleSaveSingleRow(stu)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Simpan
                                  </button>
                                ) : hasSaved ? (
                                  <span className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase">
                                    Sudah
                                  </span>
                                ) : (
                                  <span className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase">
                                    Belum
                                  </span>
                                )}

                                {(hasSaved || row.rankKelas || row.rankAngkatan || row.notes) && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleResetRowToBelum(stu)}
                                    title="Kosongkan ranking ke status Belum"
                                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 border border-slate-200 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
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

              {/* Bottom Save Footer */}
              {classStudents.length > 0 && (
                <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-600">
                    {dirtyClassCount > 0
                      ? `${dirtyClassCount} baris memiliki perubahan yang belum disimpan.`
                      : 'Semua perubahan pada tabel kelas ini sudah tersimpan.'}
                  </span>
                  <button
                    type="button"
                    disabled={isSaving || dirtyClassCount === 0}
                    onClick={() => handleSaveStudentsList(classStudents)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                  >
                    <Save className="w-4 h-4 text-amber-300" />
                    <span>
                      Simpan Tabel Ranking Kelas
                      {dirtyClassCount > 0 ? ` (${dirtyClassCount})` : ''}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

      {/* =================================================================== */}
      {/* TAB 3 CONTENT: RANKING ANGKATAN (INPUT BY WALAS & SUPER ADMIN)      */}
      {/* =================================================================== */}
      {subTab === 'ranking_angkatan' && (
        <div className="space-y-4">
          {/* Angkatan Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-indigo-700" />
                <select
                  value={effectiveAngkatan}
                  onChange={(e) => {
                    setSelectedAngkatan(e.target.value);
                    setAngkatanClassFilter('all');
                  }}
                  className="px-3 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-black text-indigo-950"
                >
                  {gradeLevels.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      Angkatan / Tingkat {lvl}
                    </option>
                  ))}
                  <option value="all">Semua Angkatan</option>
                </select>
              </div>

              <select
                value={angkatanClassFilter}
                onChange={(e) => setAngkatanClassFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="all">Semua Kelas di Angkatan Ini</option>
                {angkatanClassesAvailable.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>

              <div className="inline-flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                {(
                  [
                    { id: 'all', label: `Semua (${angkatanStudents.length})` },
                    {
                      id: 'sudah',
                      label: `Sudah (${
                        angkatanStudents.filter((s) =>
                          Boolean(periodRankByStudentId.get(s.id)?.rankAngkatan)
                        ).length
                      })`,
                    },
                    {
                      id: 'belum',
                      label: `Belum (${
                        angkatanStudents.filter(
                          (s) => !periodRankByStudentId.get(s.id)?.rankAngkatan
                        ).length
                      })`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`px-3 py-1 rounded-lg cursor-pointer transition ${
                      statusFilter === f.id
                        ? 'bg-white text-indigo-800 shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama, NIS, atau kelas..."
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadAngkatanTemplate}
                    disabled={angkatanStudents.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 disabled:opacity-50 border border-indigo-200 text-indigo-900 text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Template Excel</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Excel</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() =>
                  handleExportExcel(angkatanStudents, `Angkatan_${effectiveAngkatan}`)
                }
                disabled={angkatanStudents.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-300" />
                <span>Ekspor Excel</span>
              </button>

              {canEdit && (
                <button
                  type="button"
                  disabled={isSaving || dirtyAngkatanCount === 0}
                  onClick={() => handleSaveStudentsList(angkatanStudents)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-black shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4 text-amber-300" />
                  <span>
                    Simpan Ranking Angkatan
                    {dirtyAngkatanCount > 0 ? ` (${dirtyAngkatanCount})` : ''}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Angkatan Input & Leaderboard Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-indigo-50/70 border-b border-indigo-100 text-indigo-950 font-bold">
                  <tr>
                    <th className="py-3 px-4 w-12">No</th>
                    <th className="py-3 px-3 min-w-[220px]">Nama Siswa &amp; NIS</th>
                    <th className="py-3 px-3 w-28">Kelas</th>
                    <th className="py-3 px-3 text-center w-36">Ranking Kelas</th>
                    <th className="py-3 px-3 text-center w-44">Ranking Angkatan</th>
                    <th className="py-3 px-3 min-w-[180px]">Catatan</th>
                    <th className="py-3 px-4 text-right w-40">Status &amp; Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredAngkatanStudents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        Tidak ada siswa pada filter angkatan ini.
                      </td>
                    </tr>
                  ) : (
                    filteredAngkatanStudents.map((stu, idx) => {
                      const row = getRowDraftValue(stu.id);
                      const dirty = isRowDirty(stu.id);
                      const parsedAngkatan = parseRankValue(row.rankAngkatan);
                      const isDupAngkatan =
                        parsedAngkatan !== null &&
                        (duplicateAngkatanRankCounts.get(parsedAngkatan) || 0) > 1;
                      const saved = periodRankByStudentId.get(stu.id);
                      const hasAngkatan = Boolean(saved?.rankAngkatan && saved.rankAngkatan > 0);
                      const hasKelas = Boolean(saved?.rankKelas && saved.rankKelas > 0);

                      return (
                        <tr
                          key={stu.id}
                          className={dirty ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}
                        >
                          <td className="py-2.5 px-4 font-mono text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-slate-900">{stu.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">NIS: {stu.nis}</p>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold text-[11px]">
                              {stu.classId}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {hasKelas ? (
                              <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-base font-black">
                                #{saved!.rankKelas}
                              </span>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-extrabold uppercase">
                                Belum
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {canEdit ? (
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={1}
                                  value={row.rankAngkatan}
                                  onChange={(e) =>
                                    updateDraftField(stu.id, 'rankAngkatan', e.target.value)
                                  }
                                  placeholder="Belum"
                                  aria-label={`Input ranking angkatan ${stu.name}`}
                                  className={`w-28 px-2.5 py-1.5 rounded-xl border text-center text-lg font-black tabular-nums focus:outline-none focus:ring-2 ${
                                    isDupAngkatan
                                      ? 'border-amber-400 bg-amber-50 text-amber-900 focus:ring-amber-400'
                                      : parsedAngkatan !== null
                                      ? 'border-indigo-300 bg-indigo-50/70 text-indigo-950 focus:ring-indigo-500'
                                      : 'border-slate-200 bg-slate-50 text-slate-700 focus:ring-indigo-500'
                                  }`}
                                />
                                {isDupAngkatan && (
                                  <span className="text-[10px] font-bold text-amber-700">
                                    Angka ganda di angkatan
                                  </span>
                                )}
                              </div>
                            ) : hasAngkatan ? (
                              <span className="inline-flex items-center justify-center px-3 py-1 rounded-xl bg-indigo-100 text-indigo-950 text-xl font-black">
                                #{saved!.rankAngkatan}
                              </span>
                            ) : (
                              <span className="inline-block px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 text-xs font-black uppercase">
                                Belum
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {canEdit ? (
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) =>
                                  updateDraftField(stu.id, 'notes', e.target.value)
                                }
                                placeholder="Catatan..."
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                              />
                            ) : (
                              <span className="text-slate-600">{saved?.notes || '-'}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {canEdit ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {dirty ? (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleSaveSingleRow(stu)}
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Simpan
                                  </button>
                                ) : hasAngkatan ? (
                                  <span className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold uppercase">
                                    Sudah
                                  </span>
                                ) : (
                                  <span className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase">
                                    Belum
                                  </span>
                                )}

                                {(hasAngkatan || row.rankAngkatan) && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => {
                                      updateDraftField(stu.id, 'rankAngkatan', '');
                                      if (saved && !saved.rankKelas && !saved.notes) {
                                        handleResetRowToBelum(stu);
                                      } else if (saved) {
                                        onSaveRank({
                                          ...saved,
                                          rankAngkatan: null,
                                          updatedAt: new Date().toISOString(),
                                          updatedBy: currentUser.name,
                                          updatedByRole: currentUser.role,
                                        });
                                        clearDraftKeysForStudents([stu.id]);
                                      }
                                    }}
                                    title="Kosongkan ranking angkatan"
                                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-700 border border-slate-200 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : hasAngkatan ? (
                              <span className="text-[10px] text-slate-400">{saved?.updatedBy}</span>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-700">Belum</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
