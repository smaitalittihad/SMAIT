import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ExamSubject,
  RemedialConfig,
  RemedialInputMethod,
  RemedialRecord,
  SchoolClass,
  Student,
  User,
} from '../../types';
import { normalizeSubjectKey } from '../../utils/subjectAttendance';
import { doesClassMatchExamSubject } from '../Exam/examUtils';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Code2,
  Download,
  Edit3,
  FileJson,
  FileSpreadsheet,
  Filter,
  Loader2,
  PenLine,
  Plus,
  Save,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface RemedialViewProps {
  currentUser: User;
  assignedSubjects: string[];
  examSubjects: ExamSubject[];
  students: Student[];
  schoolClasses?: SchoolClass[];
  records: RemedialRecord[];
  config: RemedialConfig;
  isSuperAdmin: boolean;
  onSaveRecord: (record: RemedialRecord) => Promise<void>;
  onBatchSaveRecords: (records: RemedialRecord[]) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onDeleteRecordsBulk: (ids: string[]) => Promise<void>;
  onSaveConfig: (config: RemedialConfig) => Promise<void>;
}

type InputMode = 'manual' | 'excel' | 'json';
type StatusFilter = 'all' | 'remedial' | 'lulus' | 'pelanggaran';

interface ParsedImportRow {
  tempId: string;
  no: string;
  studentName: string;
  score: number;
  violation: string;
  subjectOverride?: string;
  classOverride?: string;
  matchedStudent?: Student;
  error?: string;
}

const SAMPLE_JSON_TEXT = JSON.stringify(
  [
    {
      no: 1,
      nama: 'Ahmad Fauzi',
      nilai: 65,
      pelanggaran: 'Tidak mengerjakan tugas harian',
    },
    {
      no: 2,
      nama: 'Siti Aisyah',
      nilai: 82,
      pelanggaran: '-',
    },
  ],
  null,
  2
);

const VIOLATION_PRESETS = [
  '-',
  'Terlambat masuk kelas',
  'Tidak mengerjakan tugas',
  'Tidak membawa buku paket',
  'Menyontek saat evaluasi',
  'Kurang fokus / ramai di kelas',
];

function hasRealViolation(val: string | undefined): boolean {
  const clean = (val || '').trim().toLowerCase();
  if (!clean) return false;
  return clean !== '-' && clean !== 'tidak ada' && clean !== 'nihil' && clean !== 'none';
}

function parseNumericScore(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw ?? '')
    .trim()
    .replace(',', '.');
  if (!str) return null;
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, '');
}

function pickFieldValue(
  row: Record<string, unknown>,
  candidates: string[]
): unknown {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    for (const [rawKey, val] of entries) {
      if (normalizeHeaderKey(rawKey) === cand) {
        return val;
      }
    }
  }
  return undefined;
}

export function RemedialView({
  currentUser,
  assignedSubjects,
  examSubjects,
  students,
  schoolClasses = [],
  records,
  config,
  isSuperAdmin,
  onSaveRecord,
  onBatchSaveRecords,
  onDeleteRecord,
  onDeleteRecordsBulk,
  onSaveConfig,
}: RemedialViewProps) {
  const isApprovedAdmin =
    isSuperAdmin ||
    (currentUser.isAdmin === true &&
      currentUser.approvalStatus !== 'pending' &&
      currentUser.approvalStatus !== 'rejected');

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  // Resolve available subjects cleanly for Guru Mata Pelajaran & Super Admin
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    const add = (name: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = normalizeSubjectKey(clean);
      if (!map.has(key)) map.set(key, clean);
    };

    assignedSubjects.forEach(add);

    if (!isSuperAdmin) {
      examSubjects.forEach((sub) => {
        if (sub.teacherUserIds.includes(currentUser.id)) {
          add(sub.name);
        }
      });
    } else {
      records.forEach((r) => add(r.subject));
    }

    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [assignedSubjects, examSubjects, currentUser.id, isSuperAdmin, records]);

  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>(() =>
    isSuperAdmin ? 'all' : availableSubjects[0] || ''
  );
  const [inputSubject, setInputSubject] = useState<string>(() => availableSubjects[0] || '');
  const [customSubjectInput, setCustomSubjectInput] = useState<string>('');
  const [useCustomSubject, setUseCustomSubject] = useState<boolean>(false);

  const effectiveInputSubject = useMemo(() => {
    if (isSuperAdmin && useCustomSubject) {
      return customSubjectInput.trim();
    }
    if (inputSubject && availableSubjects.includes(inputSubject)) {
      return inputSubject;
    }
    if (
      selectedSubjectFilter &&
      selectedSubjectFilter !== 'all' &&
      availableSubjects.includes(selectedSubjectFilter)
    ) {
      return selectedSubjectFilter;
    }
    return availableSubjects[0] || '';
  }, [
    isSuperAdmin,
    useCustomSubject,
    customSubjectInput,
    inputSubject,
    availableSubjects,
    selectedSubjectFilter,
  ]);

  const effectiveFilterSubject = useMemo(() => {
    if (selectedSubjectFilter === 'all') {
      return isSuperAdmin || availableSubjects.length > 1 ? 'all' : availableSubjects[0] || 'all';
    }
    if (availableSubjects.includes(selectedSubjectFilter)) {
      return selectedSubjectFilter;
    }
    return isSuperAdmin ? 'all' : availableSubjects[0] || '';
  }, [selectedSubjectFilter, isSuperAdmin, availableSubjects]);

  // Passing grade helper
  const getPassingGradeForSubject = (subjectName: string): number => {
    const key = normalizeSubjectKey(subjectName || '');
    const specific = config.subjectPassingGrades?.[key];
    if (typeof specific === 'number' && Number.isFinite(specific)) {
      return specific;
    }
    return typeof config.defaultPassingGrade === 'number' &&
      Number.isFinite(config.defaultPassingGrade)
      ? config.defaultPassingGrade
      : 75;
  };

  const activeThresholdSubject =
    effectiveFilterSubject !== 'all'
      ? effectiveFilterSubject
      : effectiveInputSubject;

  const activePassingGrade = getPassingGradeForSubject(activeThresholdSubject);

  // Admin Passing Grade Editor State
  const [globalThresholdDraft, setGlobalThresholdDraft] = useState<string>(() =>
    String(config.defaultPassingGrade ?? 75)
  );
  const [subjectThresholdDraft, setSubjectThresholdDraft] = useState<string>('');
  const [showThresholdPanel, setShowThresholdPanel] = useState<boolean>(false);
  const [isSavingConfig, setIsSavingConfig] = useState<boolean>(false);

  // Keep draft synchronized when config or selected subject changes while panel opens
  const openThresholdEditor = () => {
    setGlobalThresholdDraft(String(config.defaultPassingGrade ?? 75));
    if (activeThresholdSubject) {
      const key = normalizeSubjectKey(activeThresholdSubject);
      const specific = config.subjectPassingGrades?.[key];
      setSubjectThresholdDraft(
        typeof specific === 'number' && Number.isFinite(specific) ? String(specific) : ''
      );
    } else {
      setSubjectThresholdDraft('');
    }
    setShowThresholdPanel((prev) => !prev);
  };

  const handleSaveGlobalThreshold = async () => {
    if (!isApprovedAdmin) return;
    const parsed = parseNumericScore(globalThresholdDraft);
    if (parsed === null || parsed < 0 || parsed > 100) {
      setToast({
        type: 'error',
        text: 'Batas nilai lulus global harus berupa angka antara 0 sampai 100.',
      });
      return;
    }
    setIsSavingConfig(true);
    try {
      await onSaveConfig({
        ...config,
        defaultPassingGrade: parsed,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.name,
      });
      setToast({
        type: 'success',
        text: `Batas nilai lulus default diperbarui menjadi ${parsed}.`,
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleSaveSubjectThreshold = async (resetToGlobal = false) => {
    if (!isApprovedAdmin || !activeThresholdSubject) return;
    const key = normalizeSubjectKey(activeThresholdSubject);
    const nextMap = { ...(config.subjectPassingGrades || {}) };

    if (resetToGlobal || !subjectThresholdDraft.trim()) {
      delete nextMap[key];
    } else {
      const parsed = parseNumericScore(subjectThresholdDraft);
      if (parsed === null || parsed < 0 || parsed > 100) {
        setToast({
          type: 'error',
          text: 'Batas nilai mapel harus berupa angka 0 sampai 100.',
        });
        return;
      }
      nextMap[key] = parsed;
    }

    setIsSavingConfig(true);
    try {
      await onSaveConfig({
        ...config,
        defaultPassingGrade: config.defaultPassingGrade ?? 75,
        subjectPassingGrades: nextMap,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.name,
      });
      if (resetToGlobal || !subjectThresholdDraft.trim()) {
        setSubjectThresholdDraft('');
        setToast({
          type: 'success',
          text: `Batas nilai ${activeThresholdSubject} dikembalikan ke default global (${config.defaultPassingGrade ?? 75}).`,
        });
      } else {
        setToast({
          type: 'success',
          text: `Batas nilai lulus khusus ${activeThresholdSubject} diatur menjadi ${subjectThresholdDraft}.`,
        });
      }
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Input Mode & Form States
  const [inputMode, setInputMode] = useState<InputMode>('manual');
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [formNo, setFormNo] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formClass, setFormClass] = useState<string>('');
  const [formScore, setFormScore] = useState<string>('');
  const [formViolation, setFormViolation] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');
  const [isSavingRecord, setIsSavingRecord] = useState<boolean>(false);

  // Import Excel & JSON States
  const [overwriteSameNameSubject, setOverwriteSameNameSubject] = useState<boolean>(true);
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [excelPreviewRows, setExcelPreviewRows] = useState<ParsedImportRow[]>([]);
  const [jsonInputText, setJsonInputText] = useState<string>('');
  const [jsonParseError, setJsonParseError] = useState<string>('');
  const [jsonPreviewRows, setJsonPreviewRows] = useState<ParsedImportRow[]>([]);
  const [isImportingBatch, setIsImportingBatch] = useState<boolean>(false);

  const excelFileRef = useRef<HTMLInputElement | null>(null);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);

  // Table Filters & Selection
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<{
    mode: 'single' | 'bulk';
    id?: string;
    label: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Scope visible records: Super Admin sees all; Guru Mapel sees records matching their assigned subjects
  const teacherSubjectKeySet = useMemo(
    () => new Set(availableSubjects.map((s) => normalizeSubjectKey(s))),
    [availableSubjects]
  );

  const scopedRecords = useMemo(() => {
    if (isSuperAdmin) return records;
    return records.filter((r) => teacherSubjectKeySet.has(normalizeSubjectKey(r.subject)));
  }, [records, isSuperAdmin, teacherSubjectKeySet]);

  const matchedInputExamSubject = useMemo(() => {
    if (!effectiveInputSubject) return undefined;
    const key = normalizeSubjectKey(effectiveInputSubject);
    return examSubjects.find((es) => normalizeSubjectKey(es.name) === key);
  }, [examSubjects, effectiveInputSubject]);

  const eligibleInputStudents = useMemo(
    () =>
      activeStudents.filter((s) =>
        doesClassMatchExamSubject(s.classId, matchedInputExamSubject, schoolClasses)
      ),
    [activeStudents, matchedInputExamSubject, schoolClasses]
  );

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    const matchedFilterSub =
      effectiveFilterSubject !== 'all'
        ? examSubjects.find(
            (es) => normalizeSubjectKey(es.name) === normalizeSubjectKey(effectiveFilterSubject)
          )
        : undefined;
    scopedRecords.forEach((r) => {
      if (r.classId?.trim()) set.add(r.classId.trim());
    });
    activeStudents.forEach((s) => {
      if (
        s.classId?.trim() &&
        doesClassMatchExamSubject(s.classId, matchedFilterSub, schoolClasses)
      ) {
        set.add(s.classId.trim());
      }
    });
    return Array.from(set).sort();
  }, [scopedRecords, activeStudents, effectiveFilterSubject, examSubjects, schoolClasses]);

  const subjectFilteredRecords = useMemo(() => {
    if (effectiveFilterSubject === 'all') return scopedRecords;
    const targetKey = normalizeSubjectKey(effectiveFilterSubject);
    return scopedRecords.filter((r) => normalizeSubjectKey(r.subject) === targetKey);
  }, [scopedRecords, effectiveFilterSubject]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjectFilteredRecords
      .filter((r) => {
        const threshold = getPassingGradeForSubject(r.subject);
        const isLulus = r.score >= threshold;
        if (statusFilter === 'remedial' && isLulus) return false;
        if (statusFilter === 'lulus' && !isLulus) return false;
        if (statusFilter === 'pelanggaran' && !hasRealViolation(r.violation)) return false;
        if (classFilter !== 'all' && (r.classId || '') !== classFilter) return false;
        if (!q) return true;
        return (
          r.studentName.toLowerCase().includes(q) ||
          String(r.no ?? '').toLowerCase().includes(q) ||
          (r.classId || '').toLowerCase().includes(q) ||
          (r.subject || '').toLowerCase().includes(q) ||
          (r.violation || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const numA = Number(a.no);
        const numB = Number(b.no);
        if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
          return numA - numB;
        }
        return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
      });
  }, [subjectFilteredRecords, searchQuery, statusFilter, classFilter, config]);

  // Summary metrics
  const metrics = useMemo(() => {
    let remedialCount = 0;
    let passedCount = 0;
    let violationCount = 0;
    subjectFilteredRecords.forEach((r) => {
      const limit = getPassingGradeForSubject(r.subject);
      if (r.score >= limit) passedCount++;
      else remedialCount++;
      if (hasRealViolation(r.violation)) violationCount++;
    });
    return {
      total: subjectFilteredRecords.length,
      remedialCount,
      passedCount,
      violationCount,
    };
  }, [subjectFilteredRecords, config]);

  // Student matcher helper
  const matchStudentByName = (nameRaw: string): Student | undefined => {
    const norm = nameRaw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!norm) return undefined;
    return activeStudents.find(
      (s) =>
        s.name.trim().toLowerCase().replace(/\s+/g, ' ') === norm ||
        s.nis.trim().toLowerCase() === norm
    );
  };

  // Next auto-number suggestion for selected subject
  const nextSuggestedNo = useMemo(() => {
    const targetSub = effectiveInputSubject;
    const sameSub = targetSub
      ? scopedRecords.filter(
          (r) => normalizeSubjectKey(r.subject) === normalizeSubjectKey(targetSub)
        )
      : scopedRecords;
    let maxNo = 0;
    sameSub.forEach((r) => {
      const n = Number(r.no);
      if (Number.isFinite(n) && n > maxNo) maxNo = n;
    });
    return String(maxNo + 1);
  }, [scopedRecords, effectiveInputSubject]);

  const resetManualForm = () => {
    setEditingRecordId(null);
    setFormNo('');
    setFormName('');
    setFormClass('');
    setFormScore('');
    setFormViolation('');
    setFormNotes('');
  };

  const handleSelectStudentNameChange = (value: string) => {
    setFormName(value);
    const matched = matchStudentByName(value);
    if (matched && !formClass.trim()) {
      setFormClass(matched.classId);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const subjectName = effectiveInputSubject;
    if (!subjectName) {
      setToast({
        type: 'error',
        text: 'Pilih atau tulis mata pelajaran terlebih dahulu.',
      });
      return;
    }
    const cleanName = formName.trim();
    if (!cleanName) {
      setToast({
        type: 'error',
        text: 'Nama siswa wajib diisi.',
      });
      return;
    }
    const parsedScore = parseNumericScore(formScore);
    if (parsedScore === null || parsedScore < 0 || parsedScore > 100) {
      setToast({
        type: 'error',
        text: 'Nilai harus berupa angka valid antara 0 hingga 100.',
      });
      return;
    }

    const matched = matchStudentByName(cleanName);
    const existingEditing = editingRecordId
      ? records.find((r) => r.id === editingRecordId)
      : undefined;
    const nowIso = new Date().toISOString();
    const finalNo = formNo.trim() || nextSuggestedNo;

    const record: RemedialRecord = {
      id:
        existingEditing?.id ||
        `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      no: Number.isFinite(Number(finalNo)) ? Number(finalNo) : finalNo,
      studentId: matched?.id || existingEditing?.studentId,
      studentNis: matched?.nis || existingEditing?.studentNis,
      studentName: matched?.name || cleanName,
      classId: formClass.trim() || matched?.classId || existingEditing?.classId || undefined,
      subject: subjectName,
      score: parsedScore,
      violation: formViolation.trim() || '-',
      notes: formNotes.trim() || undefined,
      inputMethod: existingEditing?.inputMethod || 'manual',
      createdBy: existingEditing?.createdBy || currentUser.name,
      createdByUserId: existingEditing?.createdByUserId || currentUser.id,
      createdAt: existingEditing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    setIsSavingRecord(true);
    try {
      await onSaveRecord(record);
      setToast({
        type: 'success',
        text: existingEditing
          ? `Data remedial ${record.studentName} (${record.subject}) berhasil diperbarui.`
          : `Data remedial ${record.studentName} (${record.subject}) berhasil disimpan.`,
      });
      resetManualForm();
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleStartEdit = (rec: RemedialRecord) => {
    setInputMode('manual');
    setEditingRecordId(rec.id);
    setFormNo(rec.no !== undefined ? String(rec.no) : '');
    setFormName(rec.studentName);
    setFormClass(rec.classId || '');
    setFormScore(String(rec.score));
    setFormViolation(rec.violation === '-' ? '' : rec.violation);
    setFormNotes(rec.notes || '');
    if (availableSubjects.includes(rec.subject)) {
      setUseCustomSubject(false);
      setInputSubject(rec.subject);
    } else if (isSuperAdmin) {
      setUseCustomSubject(true);
      setCustomSubjectInput(rec.subject);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Parse raw object rows (shared between Excel and JSON importers)
  const parseRawObjectRows = (rawRows: unknown[]): ParsedImportRow[] => {
    return rawRows.map((item, idx) => {
      const obj =
        item && typeof item === 'object' && !Array.isArray(item)
          ? (item as Record<string, unknown>)
          : {};
      const noRaw = pickFieldValue(obj, ['no', 'nomor', 'number', 'urutan']);
      const nameRaw = pickFieldValue(obj, ['nama', 'namasiswa', 'name', 'student', 'studentname']);
      const scoreRaw = pickFieldValue(obj, ['nilai', 'score', 'angka', 'grade']);
      const violationRaw = pickFieldValue(obj, [
        'pelanggaran',
        'pelangggaran',
        'violation',
        'catatanpelanggaran',
        'sanksi',
      ]);
      const subjectRaw = pickFieldValue(obj, ['mapel', 'matapelajaran', 'subject']);
      const classRaw = pickFieldValue(obj, ['kelas', 'class', 'classid', 'rombel']);

      const studentName = String(nameRaw ?? '').trim();
      const score = parseNumericScore(scoreRaw);
      const noVal = noRaw !== undefined && String(noRaw).trim() ? String(noRaw).trim() : String(idx + 1);
      const violation = String(violationRaw ?? '').trim() || '-';
      const subjectOverride = String(subjectRaw ?? '').trim() || undefined;
      const classOverride = String(classRaw ?? '').trim() || undefined;

      let error: string | undefined;
      if (!studentName) {
        error = 'Kolom "nama" kosong';
      } else if (score === null || score < 0 || score > 100) {
        error = 'Kolom "nilai" harus angka 0-100';
      }

      const matchedStudent = studentName ? matchStudentByName(studentName) : undefined;
      return {
        tempId: `imp_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        no: noVal,
        studentName: matchedStudent?.name || studentName,
        score: score ?? 0,
        violation,
        subjectOverride,
        classOverride,
        matchedStudent,
        error,
      };
    });
  };

  // Excel File Handler
  const handleExcelFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setExcelPreviewRows([]);
        setToast({ type: 'error', text: 'File Excel tidak memiliki sheet.' });
        return;
      }
      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });
      if (rows.length === 0) {
        setExcelPreviewRows([]);
        setToast({ type: 'error', text: 'Sheet Excel kosong.' });
        return;
      }
      const parsed = parseRawObjectRows(rows);
      setExcelPreviewRows(parsed);
    } catch (err) {
      console.error('Excel parse error:', err);
      setExcelPreviewRows([]);
      setToast({
        type: 'error',
        text: 'Gagal membaca file Excel. Pastikan format .xlsx, .xls, atau .csv valid.',
      });
    } finally {
      e.target.value = '';
    }
  };

  // JSON Parsing Helper
  const handleParseJsonText = (rawText: string) => {
    setJsonInputText(rawText);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setJsonParseError('');
      setJsonPreviewRows([]);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      let list: unknown[] | null = null;
      if (Array.isArray(parsed)) {
        list = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.data)) list = obj.data;
        else if (Array.isArray(obj.records)) list = obj.records;
        else if (Array.isArray(obj.remedial)) list = obj.remedial;
      }
      if (!list) {
        setJsonParseError('JSON harus berupa Array [ {...}, ... ] atau objek { "data": [...] }.');
        setJsonPreviewRows([]);
        return;
      }
      setJsonParseError('');
      setJsonPreviewRows(parseRawObjectRows(list));
    } catch {
      setJsonParseError('Format JSON tidak valid. Periksa tanda kutip, kurung, atau koma.');
      setJsonPreviewRows([]);
    }
  };

  const handleJsonFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      handleParseJsonText(text);
    } catch {
      setJsonParseError('Gagal membaca file JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const commitImportedRows = async (
    previewRows: ParsedImportRow[],
    method: RemedialInputMethod
  ) => {
    const validRows = previewRows.filter((r) => !r.error);
    if (validRows.length === 0) {
      setToast({
        type: 'error',
        text: 'Tidak ada baris valid yang dapat disimpan.',
      });
      return;
    }

    const fallbackSubject = effectiveInputSubject;
    const missingSubject = validRows.some((r) => !r.subjectOverride && !fallbackSubject);
    if (missingSubject) {
      setToast({
        type: 'error',
        text: 'Pilih mata pelajaran tujuan sebelum menyimpan import.',
      });
      return;
    }

    // Check guru permission if imported rows include subjectOverride
    if (!isSuperAdmin) {
      const unauthorizedRow = validRows.find((r) => {
        const sub = r.subjectOverride || fallbackSubject;
        return !teacherSubjectKeySet.has(normalizeSubjectKey(sub));
      });
      if (unauthorizedRow) {
        setToast({
          type: 'error',
          text: `Mapel "${unauthorizedRow.subjectOverride}" tidak termasuk mata pelajaran yang Anda ampu.`,
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const existingLookup = new Map<string, RemedialRecord>();
    if (overwriteSameNameSubject) {
      records.forEach((rec) => {
        const key = `${normalizeSubjectKey(rec.subject)}__${rec.studentName
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ')}`;
        existingLookup.set(key, rec);
      });
    }

    const recordsToSave: RemedialRecord[] = validRows.map((row, idx) => {
      const subjectName = row.subjectOverride || fallbackSubject;
      const lookupKey = `${normalizeSubjectKey(subjectName)}__${row.studentName
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')}`;
      const existing = overwriteSameNameSubject ? existingLookup.get(lookupKey) : undefined;
      const parsedNo = Number(row.no);

      return {
        id:
          existing?.id ||
          `rem_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        no: Number.isFinite(parsedNo) ? parsedNo : row.no,
        studentId: row.matchedStudent?.id || existing?.studentId,
        studentNis: row.matchedStudent?.nis || existing?.studentNis,
        studentName: row.studentName,
        classId: row.classOverride || row.matchedStudent?.classId || existing?.classId,
        subject: subjectName,
        score: row.score,
        violation: row.violation || '-',
        inputMethod: method,
        createdBy: existing?.createdBy || currentUser.name,
        createdByUserId: existing?.createdByUserId || currentUser.id,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
    });

    setIsImportingBatch(true);
    try {
      await onBatchSaveRecords(recordsToSave);
      setToast({
        type: 'success',
        text: `Berhasil menyimpan ${recordsToSave.length} data remedial via ${
          method === 'excel' ? 'Excel' : 'JSON'
        }.`,
      });
      if (method === 'excel') {
        setExcelPreviewRows([]);
        setExcelFileName('');
      } else {
        setJsonPreviewRows([]);
        setJsonInputText('');
      }
    } finally {
      setIsImportingBatch(false);
    }
  };

  // Excel Template & Exports
  const handleDownloadExcelTemplate = () => {
    const sampleRows = [
      { no: 1, nama: 'Ahmad Fauzi', nilai: 68, pelanggaran: 'Tidak mengerjakan tugas harian' },
      { no: 2, nama: 'Siti Aisyah', nilai: 85, pelanggaran: '-' },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows, {
      header: ['no', 'nama', 'nilai', 'pelanggaran'],
    });
    ws['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 10 }, { wch: 36 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Remedial');
    XLSX.writeFile(wb, 'Template_Remedial_No_Nama_Nilai_Pelanggaran.xlsx');
  };

  const handleExportExcel = () => {
    if (filteredRecords.length === 0) {
      setToast({ type: 'error', text: 'Belum ada data remedial untuk diexport.' });
      return;
    }
    const exportRows = filteredRecords.map((r, idx) => {
      const limit = getPassingGradeForSubject(r.subject);
      return {
        no: r.no ?? idx + 1,
        nama: r.studentName,
        nilai: r.score,
        pelanggaran: r.violation || '-',
        mata_pelajaran: r.subject,
        kelas: r.classId || '-',
        batas_lulus: limit,
        status: r.score >= limit ? 'LULUS' : 'REMEDIAL',
      };
    });
    const ws = XLSX.utils.json_to_sheet(exportRows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 28 },
      { wch: 10 },
      { wch: 32 },
      { wch: 22 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data Remedial');
    const slug = (effectiveFilterSubject === 'all' ? 'Semua_Mapel' : effectiveFilterSubject)
      .replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `Data_Remedial_${slug}.xlsx`);
  };

  const handleExportJson = () => {
    if (filteredRecords.length === 0) {
      setToast({ type: 'error', text: 'Belum ada data remedial untuk diexport.' });
      return;
    }
    const payload = filteredRecords.map((r, idx) => {
      const limit = getPassingGradeForSubject(r.subject);
      return {
        no: r.no ?? idx + 1,
        nama: r.studentName,
        nilai: r.score,
        pelanggaran: r.violation || '-',
        mapel: r.subject,
        kelas: r.classId || '',
        batasLulus: limit,
        status: r.score >= limit ? 'Lulus' : 'Remedial',
      };
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = (effectiveFilterSubject === 'all' ? 'Semua_Mapel' : effectiveFilterSubject)
      .replace(/[^a-zA-Z0-9]+/g, '_');
    link.href = url;
    link.download = `Data_Remedial_${slug}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Selection & Delete Handlers
  const allFilteredSelected =
    filteredRecords.length > 0 && filteredRecords.every((r) => selectedIds.has(r.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRecords.map((r) => r.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.mode === 'single' && deleteTarget.id) {
        await onDeleteRecord(deleteTarget.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(deleteTarget.id!);
          return next;
        });
        setToast({ type: 'success', text: `Data "${deleteTarget.label}" dihapus.` });
      } else if (deleteTarget.mode === 'bulk') {
        const ids = Array.from(selectedIds);
        await onDeleteRecordsBulk(ids);
        setSelectedIds(new Set());
        setToast({ type: 'success', text: `${ids.length} data remedial dihapus.` });
      }
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  // Empty guard for non-admin teacher with no assigned subjects
  if (!isSuperAdmin && availableSubjects.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-2xl mx-auto">
        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto mb-4">
          <BookOpen className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          Mata Pelajaran Belum Ditetapkan
        </h2>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          Anda belum memiliki penugasan mata pelajaran di akun guru. Hubungi Super Admin untuk menambahkan mata pelajaran yang Anda ampu pada menu <span className="font-semibold text-slate-800">Kelola Guru</span> agar dapat menginput data remedial dan pelanggaran.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Feedback Toast */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg hover:bg-black/5 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Data Remedial &amp; Pelanggaran Siswa
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Input nilai &amp; catatan pelanggaran per mata pelajaran melalui formulir langsung, Excel (<span className="font-mono">no, nama, nilai, pelanggaran</span>), atau JSON.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadExcelTemplate}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Template Excel
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileJson className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Passing Grade Policy Bar (Admin-configurable, Read-only for regular Guru) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold tabular-nums">
              <span>Batas Nilai Lulus:</span>
              <span className="text-emerald-400 font-mono text-sm font-bold">
                {activePassingGrade}
              </span>
            </div>
            <div className="text-xs text-slate-600">
              {activeThresholdSubject &&
              config.subjectPassingGrades?.[normalizeSubjectKey(activeThresholdSubject)] !==
                undefined ? (
                <span>
                  Batas khusus mapel{' '}
                  <span className="font-semibold text-slate-800">{activeThresholdSubject}</span>{' '}
                  (Default global:{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {config.defaultPassingGrade ?? 75}
                  </span>
                  )
                </span>
              ) : (
                <span>
                  Menggunakan batas default global Admin (nilai &lt;{' '}
                  <span className="font-mono tabular-nums font-semibold">{activePassingGrade}</span>{' '}
                  otomatis berstatus <span className="text-rose-600 font-semibold">Remedial</span>).
                </span>
              )}
            </div>
          </div>

          {isApprovedAdmin ? (
            <button
              type="button"
              onClick={openThresholdEditor}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                showThresholdPanel
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              {showThresholdPanel ? 'Tutup Pengaturan Batas Nilai' : 'Atur Batas Nilai Lulus'}
            </button>
          ) : (
            <span className="text-[11px] font-medium text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg self-start md:self-auto">
              Batas nilai lulus diatur oleh Admin
            </span>
          )}
        </div>

        {isApprovedAdmin && showThresholdPanel && (
          <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Batas Nilai Lulus Default (Semua Mapel)
              </label>
              <p className="text-[11px] text-slate-500 mb-2.5">
                Berlaku untuk semua mata pelajaran yang tidak memiliki batas khusus.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={globalThresholdDraft}
                  onChange={(e) => setGlobalThresholdDraft(e.target.value)}
                  className="w-28 px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleSaveGlobalThreshold}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  {isSavingConfig ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Simpan Global
                </button>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Batas Khusus Mapel{' '}
                {activeThresholdSubject ? `(${activeThresholdSubject})` : '(Pilih Mapel)'}
              </label>
              <p className="text-[11px] text-slate-500 mb-2.5">
                Kosongkan atau klik samakan global jika mengikuti batas default.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={!activeThresholdSubject}
                  placeholder={`Global (${config.defaultPassingGrade ?? 75})`}
                  value={subjectThresholdDraft}
                  onChange={(e) => setSubjectThresholdDraft(e.target.value)}
                  className="w-32 px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100"
                />
                <button
                  type="button"
                  disabled={isSavingConfig || !activeThresholdSubject}
                  onClick={() => handleSaveSubjectThreshold(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Simpan Mapel
                </button>
                {activeThresholdSubject &&
                  config.subjectPassingGrades?.[normalizeSubjectKey(activeThresholdSubject)] !==
                    undefined && (
                    <button
                      type="button"
                      disabled={isSavingConfig}
                      onClick={() => handleSaveSubjectThreshold(true)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium transition cursor-pointer"
                    >
                      Samakan Global
                    </button>
                  )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Data
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {metrics.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">
            Perlu Remedial
          </p>
          <p className="text-2xl font-bold text-rose-600 tabular-nums mt-1">
            {metrics.remedialCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">
            Lulus / Tuntas
          </p>
          <p className="text-2xl font-bold text-emerald-600 tabular-nums mt-1">
            {metrics.passedCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">
            Ada Pelanggaran
          </p>
          <p className="text-2xl font-bold text-amber-600 tabular-nums mt-1">
            {metrics.violationCount}
          </p>
        </div>
      </div>

      {/* 3-Format Input Panel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex p-1 rounded-lg bg-slate-200/70 gap-1">
            <button
              type="button"
              onClick={() => setInputMode('manual')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              Tulis Langsung
            </button>
            <button
              type="button"
              onClick={() => setInputMode('excel')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === 'excel'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Import Excel
            </button>
            <button
              type="button"
              onClick={() => setInputMode('json')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                inputMode === 'json'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Import JSON
            </button>
          </div>

          {/* Target Subject Selector for Input */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Mapel Input:</span>
            {isSuperAdmin && useCustomSubject ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  placeholder="Nama Mata Pelajaran..."
                  value={customSubjectInput}
                  onChange={(e) => setCustomSubjectInput(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-44"
                />
                {availableSubjects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setUseCustomSubject(false)}
                    className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
                  >
                    Pilih Daftar
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <select
                  value={effectiveInputSubject}
                  onChange={(e) => {
                    setInputSubject(e.target.value);
                    if (selectedSubjectFilter !== 'all') {
                      setSelectedSubjectFilter(e.target.value);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {availableSubjects.length === 0 && (
                    <option value="">-- Pilih / Tambah Mapel --</option>
                  )}
                  {availableSubjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setUseCustomSubject(true)}
                    className="px-2 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition cursor-pointer"
                  >
                    + Mapel Baru
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {/* TAB 1: TULIS LANGSUNG */}
          {inputMode === 'manual' && (
            <form onSubmit={handleSaveManual} className="space-y-4">
              {editingRecordId && (
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  <span className="font-semibold">
                    Sedang mengedit data: {formName}
                  </span>
                  <button
                    type="button"
                    onClick={resetManualForm}
                    className="font-bold underline cursor-pointer"
                  >
                    Batal Edit
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No
                  </label>
                  <input
                    type="text"
                    placeholder={nextSuggestedNo}
                    value={formNo}
                    onChange={(e) => setFormNo(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Siswa <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    list="remedial-students-datalist"
                    placeholder="Ketik atau pilih nama siswa..."
                    value={formName}
                    onChange={(e) => handleSelectStudentNameChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <datalist id="remedial-students-datalist">
                    {eligibleInputStudents.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.classId} ({s.nis})
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas
                  </label>
                  <input
                    type="text"
                    placeholder="Opsional"
                    value={formClass}
                    onChange={(e) => setFormClass(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nilai <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={0}
                      max={100}
                      step={0.5}
                      placeholder="0-100"
                      value={formScore}
                      onChange={(e) => setFormScore(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2 flex items-end">
                  {formScore.trim() !== '' &&
                    parseNumericScore(formScore) !== null && (
                      <div
                        className={`w-full py-2 px-3 rounded-lg border text-xs font-bold text-center tabular-nums ${
                          (parseNumericScore(formScore) ?? 0) >=
                          getPassingGradeForSubject(effectiveInputSubject)
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-rose-50 border-rose-200 text-rose-700'
                        }`}
                      >
                        {(parseNumericScore(formScore) ?? 0) >=
                        getPassingGradeForSubject(effectiveInputSubject)
                          ? `LULUS (>= ${getPassingGradeForSubject(effectiveInputSubject)})`
                          : `REMEDIAL (< ${getPassingGradeForSubject(effectiveInputSubject)})`}
                      </div>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pelanggaran
                  </label>
                  <input
                    type="text"
                    placeholder="Kosongkan / '-' jika tidak ada pelanggaran"
                    value={formViolation}
                    onChange={(e) => setFormViolation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {VIOLATION_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFormViolation(preset === '-' ? '' : preset)}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-600 transition cursor-pointer"
                      >
                        {preset === '-' ? 'Tidak Ada' : preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Tambahan (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="Misal: Jadwal ulang remedial hari Jumat..."
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                {editingRecordId && (
                  <button
                    type="button"
                    onClick={resetManualForm}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingRecord}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  {isSavingRecord ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  {editingRecordId ? 'Simpan Perubahan' : 'Tambah Data Remedial'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: IMPORT EXCEL */}
          {inputMode === 'excel' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70">
                <div>
                  <p className="text-sm font-bold text-slate-800">
                    Upload File Excel (.xlsx / .xls / .csv)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Format kolom wajib:{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      no, nama, nilai, pelanggaran
                    </span>
                    {excelFileName && (
                      <span className="ml-2 text-emerald-700 font-semibold">
                        · Dipilih: {excelFileName}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadExcelTemplate}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Template
                  </button>
                  <input
                    ref={excelFileRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => excelFileRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Pilih File Excel
                  </button>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteSameNameSubject}
                  onChange={(e) => setOverwriteSameNameSubject(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Perbarui data jika Nama Siswa &amp; Mata Pelajaran sudah ada
              </label>

              {excelPreviewRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-700">
                      Pratinjau Import ({excelPreviewRows.filter((r) => !r.error).length} valid dari{' '}
                      {excelPreviewRows.length} baris)
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExcelPreviewRows([]);
                          setExcelFileName('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Bersihkan
                      </button>
                      <button
                        type="button"
                        disabled={
                          isImportingBatch ||
                          excelPreviewRows.filter((r) => !r.error).length === 0
                        }
                        onClick={() => commitImportedRows(excelPreviewRows, 'excel')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isImportingBatch ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Simpan ke Remedial
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-64">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                        <tr>
                          <th className="px-3 py-2">No</th>
                          <th className="px-3 py-2">Nama</th>
                          <th className="px-3 py-2">Mapel</th>
                          <th className="px-3 py-2 text-right">Nilai</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Pelanggaran</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {excelPreviewRows.map((row) => {
                          const targetSub = row.subjectOverride || effectiveInputSubject;
                          const limit = getPassingGradeForSubject(targetSub);
                          const isLulus = !row.error && row.score >= limit;
                          return (
                            <tr
                              key={row.tempId}
                              className={row.error ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                            >
                              <td className="px-3 py-2 font-mono tabular-nums">{row.no}</td>
                              <td className="px-3 py-2 font-medium text-slate-800">
                                {row.studentName || '-'}
                                {row.matchedStudent && (
                                  <span className="ml-1.5 text-[11px] text-slate-500">
                                    ({row.matchedStudent.classId})
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{targetSub || '-'}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">
                                {row.error ? '-' : row.score}
                              </td>
                              <td className="px-3 py-2">
                                {row.error ? (
                                  <span className="text-rose-600 font-semibold">{row.error}</span>
                                ) : isLulus ? (
                                  <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                                    Lulus
                                  </span>
                                ) : (
                                  <span className="inline-flex px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                                    Remedial
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{row.violation}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: IMPORT JSON */}
          {inputMode === 'json' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Tempel array JSON atau upload file <span className="font-mono font-semibold">.json</span> dengan key{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    no, nama, nilai, pelanggaran
                  </span>
                  .
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleParseJsonText(SAMPLE_JSON_TEXT)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Isi Contoh JSON
                  </button>
                  <input
                    ref={jsonFileRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleJsonFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => jsonFileRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload File JSON
                  </button>
                </div>
              </div>

              <textarea
                rows={6}
                placeholder={SAMPLE_JSON_TEXT}
                value={jsonInputText}
                onChange={(e) => handleParseJsonText(e.target.value)}
                className="w-full p-3 text-xs font-mono bg-slate-950 text-emerald-300 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              {jsonParseError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {jsonParseError}
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteSameNameSubject}
                  onChange={(e) => setOverwriteSameNameSubject(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Perbarui data jika Nama Siswa &amp; Mata Pelajaran sudah ada
              </label>

              {jsonPreviewRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-700">
                      Pratinjau JSON ({jsonPreviewRows.filter((r) => !r.error).length} valid dari{' '}
                      {jsonPreviewRows.length} item)
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setJsonInputText('');
                          setJsonPreviewRows([]);
                          setJsonParseError('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Bersihkan
                      </button>
                      <button
                        type="button"
                        disabled={
                          isImportingBatch ||
                          jsonPreviewRows.filter((r) => !r.error).length === 0
                        }
                        onClick={() => commitImportedRows(jsonPreviewRows, 'json')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isImportingBatch ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Simpan dari JSON
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-64">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                        <tr>
                          <th className="px-3 py-2">No</th>
                          <th className="px-3 py-2">Nama</th>
                          <th className="px-3 py-2">Mapel</th>
                          <th className="px-3 py-2 text-right">Nilai</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Pelanggaran</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {jsonPreviewRows.map((row) => {
                          const targetSub = row.subjectOverride || effectiveInputSubject;
                          const limit = getPassingGradeForSubject(targetSub);
                          const isLulus = !row.error && row.score >= limit;
                          return (
                            <tr
                              key={row.tempId}
                              className={row.error ? 'bg-rose-50/70' : 'hover:bg-slate-50'}
                            >
                              <td className="px-3 py-2 font-mono tabular-nums">{row.no}</td>
                              <td className="px-3 py-2 font-medium text-slate-800">
                                {row.studentName || '-'}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{targetSub || '-'}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">
                                {row.error ? '-' : row.score}
                              </td>
                              <td className="px-3 py-2">
                                {row.error ? (
                                  <span className="text-rose-600 font-semibold">{row.error}</span>
                                ) : isLulus ? (
                                  <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                                    Lulus
                                  </span>
                                ) : (
                                  <span className="inline-flex px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                                    Remedial
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{row.violation}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Table Filter & Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari nama, no, pelanggaran..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-56"
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={effectiveFilterSubject}
                onChange={(e) => {
                  setSelectedSubjectFilter(e.target.value);
                  if (e.target.value !== 'all') {
                    setInputSubject(e.target.value);
                  }
                }}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {(isSuperAdmin || availableSubjects.length > 1) && (
                  <option value="all">Semua Mapel</option>
                )}
                {availableSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>

            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Semua Kelas</option>
              {classOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'remedial', label: 'Remedial' },
                  { id: 'lulus', label: 'Lulus' },
                  { id: 'pelanggaran', label: 'Pelanggaran' },
                ] as { id: StatusFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() =>
                setDeleteTarget({
                  mode: 'bulk',
                  label: `${selectedIds.size} data remedial terpilih`,
                })
              }
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start lg:self-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Terpilih ({selectedIds.size})
            </button>
          )}
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-700">
              Belum ada data remedial yang sesuai filter.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Tambahkan data siswa menggunakan tab Tulis Langsung, Import Excel, atau Import JSON di atas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2.5 w-9">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                  </th>
                  <th className="px-3 py-2.5 w-14">No</th>
                  <th className="px-3 py-2.5">Nama Siswa</th>
                  <th className="px-3 py-2.5">Mata Pelajaran</th>
                  <th className="px-3 py-2.5 text-right">Nilai</th>
                  <th className="px-3 py-2.5 text-right">Batas</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Pelanggaran</th>
                  <th className="px-3 py-2.5">Input</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRecords.map((rec, idx) => {
                  const threshold = getPassingGradeForSubject(rec.subject);
                  const isLulus = rec.score >= threshold;
                  const violationFlag = hasRealViolation(rec.violation);
                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(rec.id)}
                          onChange={() => toggleSelectOne(rec.id)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-500">
                        {rec.no ?? idx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {rec.studentName}
                        </div>
                        {(rec.classId || rec.studentNis) && (
                          <div className="text-[11px] text-slate-500">
                            {[rec.classId, rec.studentNis ? `NIS ${rec.studentNis}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-700">
                        {rec.subject}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-sm">
                        <span className={isLulus ? 'text-emerald-700' : 'text-rose-600'}>
                          {rec.score}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                        {threshold}
                      </td>
                      <td className="px-3 py-2.5">
                        {isLulus ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                            LULUS
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                            REMEDIAL
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        {violationFlag ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[220px]" title={rec.violation}>
                              {rec.violation}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                        {rec.notes && (
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[220px]">
                            {rec.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          {rec.inputMethod === 'excel'
                            ? 'Excel'
                            : rec.inputMethod === 'json'
                            ? 'JSON'
                            : 'Manual'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(rec)}
                            title="Edit data"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 transition cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                mode: 'single',
                                id: rec.id,
                                label: `${rec.studentName} (${rec.subject})`,
                              })
                            }
                            title="Hapus data"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Hapus Data Remedial?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Anda yakin ingin menghapus{' '}
                  <span className="font-semibold text-slate-800">{deleteTarget.label}</span>?
                  Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
