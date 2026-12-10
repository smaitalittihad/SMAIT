import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ExamSubject,
  RemedialConfig,
  RemedialInputMethod,
  RemedialRecord,
  SchoolClass,
  Student,
  Teacher,
  User,
} from '../../types';
import {
  computeRemedialSubjectCompleteness,
  RemedialSubjectCompletenessItem,
  RemedialSubjectCompletenessStatus,
} from '../../utils/remedial';
import { normalizeSubjectKey } from '../../utils/subjectAttendance';
import { doesClassMatchExamSubject } from '../Exam/examUtils';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  Code2,
  Download,
  Edit3,
  Eye,
  FileJson,
  FileSpreadsheet,
  Filter,
  GripVertical,
  Loader2,
  PenLine,
  Plus,
  Save,
  Search,
  Settings2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';

interface RemedialViewProps {
  currentUser: User;
  assignedSubjects: string[];
  examSubjects: ExamSubject[];
  teachers?: Teacher[];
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

function scoreNameSimilarity(rawInputName: string, studentName: string): number {
  const a = rawInputName.trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const b = studentName.trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (b.includes(a) || a.includes(b)) return 75;

  const tokensA = a.split(' ').filter((t) => t.length >= 2);
  const tokensB = b.split(' ').filter((t) => t.length >= 2);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  let matches = 0;
  for (const ta of tokensA) {
    if (tokensB.some((tb) => tb === ta || tb.startsWith(ta) || ta.startsWith(tb))) {
      matches += 1;
    }
  }
  return Math.round((matches / Math.max(tokensA.length, tokensB.length)) * 65);
}

export function RemedialView({
  currentUser,
  assignedSubjects,
  examSubjects,
  teachers = [],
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
      currentUser.approvalStatus !== 'rejected') ||
    (!currentUser.teacherId &&
      currentUser.role !== 'siswa' &&
      currentUser.approvalStatus !== 'pending' &&
      currentUser.approvalStatus !== 'rejected');

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  // Resolve available subjects cleanly for Guru Mata Pelajaran & Approved Admin
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    const add = (name: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = normalizeSubjectKey(clean);
      if (!map.has(key)) map.set(key, clean);
    };

    assignedSubjects.forEach(add);

    if (!isApprovedAdmin) {
      const teacherIdSet = new Set<string>([currentUser.id]);
      if (currentUser.teacherId) {
        teacherIdSet.add(currentUser.teacherId);
        teacherIdSet.add(`tchacc-${currentUser.teacherId}`);
      }
      examSubjects.forEach((sub) => {
        if (sub.teacherUserIds.some((id) => teacherIdSet.has(id))) {
          add(sub.name);
        }
      });
    } else {
      examSubjects.forEach((sub) => add(sub.name));
      teachers
        .filter((t) => t.status === 'aktif')
        .forEach((t) => (t.subjects || []).forEach(add));
      records.forEach((r) => add(r.subject));
    }

    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [
    assignedSubjects,
    examSubjects,
    teachers,
    currentUser.id,
    currentUser.teacherId,
    isApprovedAdmin,
    records,
  ]);

  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>(() =>
    isApprovedAdmin ? 'all' : availableSubjects[0] || ''
  );
  const [inputSubject, setInputSubject] = useState<string>(() => availableSubjects[0] || '');
  const [customSubjectInput, setCustomSubjectInput] = useState<string>('');
  const [useCustomSubject, setUseCustomSubject] = useState<boolean>(false);

  const effectiveInputSubject = useMemo(() => {
    if (isApprovedAdmin && useCustomSubject) {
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
    isApprovedAdmin,
    useCustomSubject,
    customSubjectInput,
    inputSubject,
    availableSubjects,
    selectedSubjectFilter,
  ]);

  const effectiveFilterSubject = useMemo(() => {
    if (selectedSubjectFilter === 'all') {
      return isApprovedAdmin || availableSubjects.length > 1
        ? 'all'
        : availableSubjects[0] || 'all';
    }
    if (availableSubjects.includes(selectedSubjectFilter)) {
      return selectedSubjectFilter;
    }
    return isApprovedAdmin ? 'all' : availableSubjects[0] || '';
  }, [selectedSubjectFilter, isApprovedAdmin, availableSubjects]);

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

  // Admin completeness monitoring states
  const [showCompletenessMonitor, setShowCompletenessMonitor] = useState<boolean>(true);
  const [completenessFilter, setCompletenessFilter] = useState<
    'all' | RemedialSubjectCompletenessStatus
  >('all');
  const [completenessSearch, setCompletenessSearch] = useState<string>('');
  const [inspectingSubjectKey, setInspectingSubjectKey] = useState<string | null>(null);
  const [modalClassFilter, setModalClassFilter] = useState<string>('all');
  const [modalStudentSearch, setModalStudentSearch] = useState<string>('');
  const [modalDetailTab, setModalDetailTab] = useState<
    'pair_match' | 'missing_students' | 'incomplete_rows'
  >('missing_students');
  const [draggedRecordId, setDraggedRecordId] = useState<string | null>(null);
  const [selectedPairRecordId, setSelectedPairRecordId] = useState<string | null>(null);
  const [dropTargetStudentId, setDropTargetStudentId] = useState<string | null>(null);
  const [isPairingRecord, setIsPairingRecord] = useState<boolean>(false);

  // Scope visible records: Approved Admin sees all; Guru Mapel sees records matching their assigned subjects
  const teacherSubjectKeySet = useMemo(
    () => new Set(availableSubjects.map((s) => normalizeSubjectKey(s))),
    [availableSubjects]
  );

  const scopedRecords = useMemo(() => {
    if (isApprovedAdmin) return records;
    return records.filter((r) => teacherSubjectKeySet.has(normalizeSubjectKey(r.subject)));
  }, [records, isApprovedAdmin, teacherSubjectKeySet]);

  // Completeness calculation across subjects, teachers, classes, and active students
  const allSubjectCompleteness = useMemo(
    () =>
      computeRemedialSubjectCompleteness({
        examSubjects,
        teachers,
        students,
        schoolClasses,
        records,
        config,
        extraSubjectNames: availableSubjects,
      }),
    [examSubjects, teachers, students, schoolClasses, records, config, availableSubjects]
  );

  const viewerCompletenessList = useMemo(() => {
    if (isApprovedAdmin) return allSubjectCompleteness;
    return allSubjectCompleteness.filter((item) => teacherSubjectKeySet.has(item.subjectKey));
  }, [allSubjectCompleteness, isApprovedAdmin, teacherSubjectKeySet]);

  const completenessByKey = useMemo(() => {
    const map = new Map<string, RemedialSubjectCompletenessItem>();
    allSubjectCompleteness.forEach((item) => map.set(item.subjectKey, item));
    return map;
  }, [allSubjectCompleteness]);

  const completenessSummary = useMemo(() => {
    const belumInput = viewerCompletenessList.filter((i) => i.status === 'belum_input');
    const belumLengkap = viewerCompletenessList.filter((i) => i.status === 'belum_lengkap');
    const lengkap = viewerCompletenessList.filter((i) => i.status === 'lengkap');
    const totalMissingStudentEntries = viewerCompletenessList.reduce(
      (acc, i) => acc + i.missingStudents.length,
      0
    );
    return {
      totalSubjects: viewerCompletenessList.length,
      belumInput,
      belumLengkap,
      lengkap,
      totalMissingStudentEntries,
    };
  }, [viewerCompletenessList]);

  const filteredAdminCompleteness = useMemo(() => {
    const kw = completenessSearch.trim().toLowerCase();
    return viewerCompletenessList.filter((item) => {
      if (completenessFilter !== 'all' && item.status !== completenessFilter) {
        return false;
      }
      if (!kw) return true;
      const teacherText = item.assignedTeachers.map((t) => t.name.toLowerCase()).join(' ');
      const classText = item.targetClasses.join(' ').toLowerCase();
      return (
        item.subjectName.toLowerCase().includes(kw) ||
        teacherText.includes(kw) ||
        classText.includes(kw)
      );
    });
  }, [viewerCompletenessList, completenessFilter, completenessSearch]);

  const inspectingSubject = useMemo(
    () =>
      inspectingSubjectKey ? completenessByKey.get(inspectingSubjectKey) || null : null,
    [inspectingSubjectKey, completenessByKey]
  );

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
    } else if (isApprovedAdmin) {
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
    if (!isApprovedAdmin) {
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

  const handleSelectSubjectQuick = (subjectName: string) => {
    setUseCustomSubject(false);
    setInputSubject(subjectName);
    setSelectedSubjectFilter(subjectName);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenInspectSubject = (item: RemedialSubjectCompletenessItem) => {
    setInspectingSubjectKey(item.subjectKey);
    setModalClassFilter('all');
    setModalStudentSearch('');
    setDraggedRecordId(null);
    setSelectedPairRecordId(null);
    setDropTargetStudentId(null);
    if (item.incompleteRecords.length > 0 && item.missingStudents.length > 0) {
      setModalDetailTab('pair_match');
    } else if (item.missingStudents.length === 0 && item.incompleteRecords.length > 0) {
      setModalDetailTab('incomplete_rows');
    } else {
      setModalDetailTab('missing_students');
    }
  };

  const handlePairRecordToStudent = async (
    sourceRecord: RemedialRecord,
    targetStudent: Student
  ) => {
    if (isPairingRecord) return;
    setIsPairingRecord(true);
    try {
      const nameChanged =
        sourceRecord.studentName.trim().toLowerCase() !==
        targetStudent.name.trim().toLowerCase();
      const updatedRecord: RemedialRecord = {
        ...sourceRecord,
        studentId: targetStudent.id,
        studentNis: targetStudent.nis,
        studentName: targetStudent.name,
        classId: targetStudent.classId,
        notes:
          sourceRecord.notes ||
          (nameChanged ? `Dicocokkan dari input: "${sourceRecord.studentName}"` : undefined),
        updatedAt: new Date().toISOString(),
      };
      await onSaveRecord(updatedRecord);
      setDraggedRecordId(null);
      setSelectedPairRecordId(null);
      setDropTargetStudentId(null);
      setToast({
        type: 'success',
        text: `Nilai ${sourceRecord.score} ("${sourceRecord.studentName}") berhasil dipasang ke ${targetStudent.name} (${targetStudent.classId}).`,
      });
    } catch {
      setToast({
        type: 'error',
        text: 'Gagal memasangkan data inputan ke siswa.',
      });
    } finally {
      setIsPairingRecord(false);
    }
  };

  const handleQuickInputMissingStudent = (subjectName: string, stu: Student) => {
    setInspectingSubjectKey(null);
    setUseCustomSubject(false);
    setInputSubject(subjectName);
    setSelectedSubjectFilter(subjectName);
    setInputMode('manual');
    setEditingRecordId(null);
    setFormNo('');
    setFormName(stu.name);
    setFormClass(stu.classId || '');
    setFormScore('');
    setFormViolation('');
    setFormNotes('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExportCompletenessExcel = (itemsToExport: RemedialSubjectCompletenessItem[]) => {
    if (itemsToExport.length === 0) {
      setToast({ type: 'error', text: 'Belum ada data mapel untuk diexport.' });
      return;
    }

    const summaryRows = itemsToExport.map((item, idx) => ({
      no: idx + 1,
      mata_pelajaran: item.subjectName,
      status_input:
        item.status === 'belum_input'
          ? 'BELUM INPUT NILAI'
          : item.status === 'belum_lengkap'
          ? 'BELUM LENGKAP'
          : 'LENGKAP',
      guru_pengampu:
        item.assignedTeachers.length > 0
          ? item.assignedTeachers.map((t) => t.name).join(', ')
          : 'Belum ditetapkan',
      target_siswa: item.targetStudents.length,
      sudah_diinput: item.recordedTargetStudentCount,
      belum_diinput: item.missingStudents.length,
      persen_lengkap: `${item.completionPercent}%`,
      kelas_belum_diinput:
        item.classesWithoutAnyInput.length > 0
          ? item.classesWithoutAnyInput.join(', ')
          : '-',
      catatan_tidak_cocok: item.incompleteRecords.length,
    }));

    const missingRows: Array<Record<string, unknown>> = [];
    itemsToExport.forEach((item) => {
      const teacherNames =
        item.assignedTeachers.length > 0
          ? item.assignedTeachers.map((t) => t.name).join(', ')
          : 'Belum ditetapkan';
      item.missingStudents.forEach((stu) => {
        missingRows.push({
          mata_pelajaran: item.subjectName,
          guru_pengampu: teacherNames,
          kelas: stu.classId,
          nis: stu.nis,
          nama_siswa: stu.name,
          keterangan:
            item.status === 'belum_input'
              ? 'Mapel belum memasukkan nilai remedial sama sekali'
              : 'Siswa belum memiliki nilai remedial',
        });
      });
      item.incompleteRecords.forEach(({ record, reasons }) => {
        missingRows.push({
          mata_pelajaran: item.subjectName,
          guru_pengampu: teacherNames,
          kelas: record.classId || '-',
          nis: record.studentNis || '-',
          nama_siswa: record.studentName,
          keterangan: `Baris perlu dilengkapi: ${reasons.join('; ')}`,
        });
      });
    });

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [
      { wch: 5 },
      { wch: 24 },
      { wch: 20 },
      { wch: 28 },
      { wch: 13 },
      { wch: 13 },
      { wch: 13 },
      { wch: 13 },
      { wch: 28 },
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Status Mapel');

    const wsMissing = XLSX.utils.json_to_sheet(
      missingRows.length > 0
        ? missingRows
        : [
            {
              mata_pelajaran: '-',
              guru_pengampu: '-',
              kelas: '-',
              nis: '-',
              nama_siswa: '-',
              keterangan: 'Semua data sudah lengkap',
            },
          ]
    );
    wsMissing['!cols'] = [
      { wch: 24 },
      { wch: 26 },
      { wch: 12 },
      { wch: 14 },
      { wch: 28 },
      { wch: 42 },
    ];
    XLSX.utils.book_append_sheet(wb, wsMissing, 'Data Belum Lengkap');

    const suffix =
      itemsToExport.length === 1
        ? itemsToExport[0].subjectName.replace(/[^a-zA-Z0-9]+/g, '_')
        : 'Semua_Mapel';
    XLSX.writeFile(wb, `Kelengkapan_Nilai_Remedial_${suffix}.xlsx`);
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
  if (!isApprovedAdmin && availableSubjects.length === 0) {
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

      {/* Keterangan Mapel yang Belum Memasukkan Nilai Remedial */}
      {viewerCompletenessList.length > 0 && (
        <div
          className={`rounded-xl border p-4 space-y-2.5 ${
            completenessSummary.belumInput.length > 0
              ? 'bg-rose-50/70 border-rose-200'
              : completenessSummary.belumLengkap.length > 0
              ? 'bg-amber-50/70 border-amber-200'
              : 'bg-emerald-50/70 border-emerald-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-start gap-2.5">
              {completenessSummary.belumInput.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : completenessSummary.belumLengkap.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="text-xs space-y-0.5">
                {completenessSummary.belumInput.length > 0 ? (
                  <>
                    <p className="font-bold text-rose-900">
                      Keterangan: {completenessSummary.belumInput.length} Mata Pelajaran Belum Memasukkan Nilai Remedial
                    </p>
                    <p className="text-rose-700">
                      {isApprovedAdmin
                        ? 'Mapel di bawah belum memiliki satu pun catatan nilai remedial. Klik nama mapel untuk memilih atau pantau siapa saja yang belum lengkap di panel Admin.'
                        : 'Silakan pilih mapel yang belum memiliki nilai remedial di bawah ini untuk mulai menginput data.'}
                    </p>
                  </>
                ) : completenessSummary.belumLengkap.length > 0 ? (
                  <>
                    <p className="font-bold text-amber-900">
                      Semua mapel sudah mulai input, namun {completenessSummary.belumLengkap.length} mapel masih belum lengkap
                    </p>
                    <p className="text-amber-800">
                      Masih terdapat kelas target yang kosong atau siswa yang belum memiliki catatan nilai remedial.
                    </p>
                  </>
                ) : (
                  <p className="font-bold text-emerald-900">
                    Seluruh mata pelajaran ({completenessSummary.totalSubjects} mapel) sudah memasukkan nilai remedial secara lengkap.
                  </p>
                )}
              </div>
            </div>

            {isApprovedAdmin && (
              <button
                type="button"
                onClick={() => setShowCompletenessMonitor((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>{showCompletenessMonitor ? 'Sembunyikan Pantauan Admin' : 'Buka Pantauan Admin'}</span>
              </button>
            )}
          </div>

          {completenessSummary.belumInput.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {completenessSummary.belumInput.map((item) => {
                const teacherHint =
                  isApprovedAdmin && item.assignedTeachers.length > 0
                    ? ` · ${item.assignedTeachers.map((t) => t.name).join(', ')}`
                    : '';
                return (
                  <button
                    key={item.subjectKey}
                    type="button"
                    onClick={() => {
                      if (isApprovedAdmin) {
                        handleOpenInspectSubject(item);
                      } else {
                        handleSelectSubjectQuick(item.subjectName);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-100/70 border border-rose-200 text-rose-800 text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                    title={
                      isApprovedAdmin
                        ? 'Klik untuk melihat detail guru, kelas, dan siswa yang belum diinput'
                        : 'Klik untuk memilih mapel ini di form input'
                    }
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                    <span>{item.subjectName}</span>
                    {teacherHint && (
                      <span className="text-rose-600 font-normal">{teacherHint}</span>
                    )}
                    <span className="text-[10px] font-mono text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                      0/{item.targetStudents.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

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

      {/* Admin Completeness Monitor Panel */}
      {isApprovedAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Pantauan Admin: Kelengkapan Mapel &amp; Data Siapa yang Belum Lengkap
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Pantau mapel yang belum memasukkan nilai remedial, guru pengampu, kelas kosong, dan daftar siswa yang datanya belum lengkap.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportCompletenessExcel(viewerCompletenessList)}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Laporan Belum Lengkap
              </button>
              <button
                type="button"
                onClick={() => setShowCompletenessMonitor((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                {showCompletenessMonitor ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    Tutup
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    Buka ({completenessSummary.belumInput.length + completenessSummary.belumLengkap.length} Perlu Cek)
                  </>
                )}
              </button>
            </div>
          </div>

          {showCompletenessMonitor && (
            <div className="p-4 space-y-4">
              {/* Filter & Search Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        id: 'all',
                        label: `Semua Mapel (${completenessSummary.totalSubjects})`,
                        activeCls: 'bg-slate-900 border-slate-900 text-white',
                      },
                      {
                        id: 'belum_input',
                        label: `Belum Input (${completenessSummary.belumInput.length})`,
                        activeCls: 'bg-rose-600 border-rose-600 text-white',
                      },
                      {
                        id: 'belum_lengkap',
                        label: `Belum Lengkap (${completenessSummary.belumLengkap.length})`,
                        activeCls: 'bg-amber-600 border-amber-600 text-white',
                      },
                      {
                        id: 'lengkap',
                        label: `Lengkap (${completenessSummary.lengkap.length})`,
                        activeCls: 'bg-emerald-700 border-emerald-700 text-white',
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCompletenessFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer tabular-nums ${
                        completenessFilter === tab.id
                          ? tab.activeCls
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari mapel, guru pengampu, atau kelas..."
                    value={completenessSearch}
                    onChange={(e) => setCompletenessSearch(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-full sm:w-64"
                  />
                </div>
              </div>

              {filteredAdminCompleteness.length === 0 ? (
                <div className="p-6 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
                  Tidak ada mata pelajaran yang sesuai filter pantauan.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-3.5 py-2.5">Mata Pelajaran</th>
                        <th className="px-3.5 py-2.5">Guru Pengampu</th>
                        <th className="px-3.5 py-2.5">Kelengkapan Siswa</th>
                        <th className="px-3.5 py-2.5">Status</th>
                        <th className="px-3.5 py-2.5">Keterangan Data Belum Lengkap</th>
                        <th className="px-3.5 py-2.5 text-right">Aksi Admin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAdminCompleteness.map((item) => {
                        const previewMissingClasses = item.classesWithoutAnyInput.slice(0, 3);
                        const extraMissingClassCount =
                          item.classesWithoutAnyInput.length - previewMissingClasses.length;
                        return (
                          <tr key={item.subjectKey} className="hover:bg-slate-50/80">
                            <td className="px-3.5 py-2.5 align-top">
                              <div className="font-bold text-slate-900">{item.subjectName}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                KKM {item.passingGrade} · {item.targetClasses.length} kelas ·{' '}
                                {item.targetStudents.length} siswa target
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 align-top">
                              {item.assignedTeachers.length > 0 ? (
                                <div className="space-y-0.5">
                                  {item.assignedTeachers.map((t) => (
                                    <div key={t.id} className="font-medium text-slate-800">
                                      {t.name}
                                      {t.badgeNumber && (
                                        <span className="ml-1 text-[10px] font-mono text-slate-400">
                                          ({t.badgeNumber})
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-amber-700 font-medium">
                                  Belum ada guru mapel
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 align-top min-w-[160px]">
                              <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums mb-1">
                                <span className="text-slate-700">
                                  {item.recordedTargetStudentCount}/{item.targetStudents.length} siswa
                                </span>
                                <span className="font-mono text-slate-500">
                                  {item.completionPercent}%
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    item.status === 'belum_input'
                                      ? 'bg-rose-500'
                                      : item.status === 'belum_lengkap'
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-600'
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(0, item.completionPercent))}%` }}
                                />
                              </div>
                              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                                {item.records.length} catatan ({item.remedialCount} rem · {item.passedCount} lulus)
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                              {item.status === 'belum_input' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                                  Belum Input Nilai
                                </span>
                              ) : item.status === 'belum_lengkap' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                                  Belum Lengkap
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                                  Lengkap
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 align-top max-w-xs">
                              {item.status === 'belum_input' ? (
                                <span className="text-rose-700 font-medium">
                                  Belum memasukkan nilai mapel remedial sama sekali ({item.targetStudents.length} siswa belum dinilai)
                                </span>
                              ) : item.status === 'belum_lengkap' ? (
                                <div className="space-y-0.5 text-[11px] text-slate-700">
                                  {item.missingStudents.length > 0 && (
                                    <p className="font-semibold text-amber-800 tabular-nums">
                                      {item.missingStudents.length} siswa belum memiliki nilai remedial
                                    </p>
                                  )}
                                  {item.classesWithoutAnyInput.length > 0 && (
                                    <p className="text-slate-600">
                                      Kelas belum diinput: {previewMissingClasses.join(', ')}
                                      {extraMissingClassCount > 0
                                        ? ` (+${extraMissingClassCount} kelas)`
                                        : ''}
                                    </p>
                                  )}
                                  {item.incompleteRecords.length > 0 && (
                                    <p className="text-rose-700">
                                      {item.incompleteRecords.length} baris input belum lengkap (kelas/NIS tidak cocok)
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-emerald-700 font-medium">
                                  Seluruh kelas &amp; siswa target telah tercatat
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenInspectSubject(item)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5 text-slate-600" />
                                  <span>
                                    {item.missingStudents.length > 0 || item.incompleteRecords.length > 0
                                      ? 'Lihat Siapa Belum Lengkap'
                                      : 'Detail'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectSubjectQuick(item.subjectName)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Pilih Mapel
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
          )}
        </div>
      )}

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
            {isApprovedAdmin && useCustomSubject ? (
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
                  {availableSubjects.map((sub) => {
                    const info = completenessByKey.get(normalizeSubjectKey(sub));
                    const suffix =
                      info?.status === 'belum_input'
                        ? ' (Belum Input)'
                        : info?.status === 'belum_lengkap'
                        ? ` (${info.recordedTargetStudentCount}/${info.targetStudents.length})`
                        : info?.status === 'lengkap'
                        ? ' (Lengkap)'
                        : '';
                    return (
                      <option key={sub} value={sub}>
                        {sub}
                        {suffix}
                      </option>
                    );
                  })}
                </select>
                {isApprovedAdmin && (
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
                {(isApprovedAdmin || availableSubjects.length > 1) && (
                  <option value="all">Semua Mapel</option>
                )}
                {availableSubjects.map((sub) => {
                  const info = completenessByKey.get(normalizeSubjectKey(sub));
                  const suffix =
                    info?.status === 'belum_input'
                      ? ' (Belum Input)'
                      : info?.status === 'belum_lengkap'
                      ? ` (${info.recordedTargetStudentCount}/${info.targetStudents.length})`
                      : '';
                  return (
                    <option key={sub} value={sub}>
                      {sub}
                      {suffix}
                    </option>
                  );
                })}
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

      {/* Admin Detail Modal: Data Siapa yang Belum Lengkap + Drag & Drop Pairing */}
      {isApprovedAdmin && inspectingSubject && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold text-slate-900">
                    Detail Kelengkapan Nilai Remedial: {inspectingSubject.subjectName}
                  </h3>
                  {inspectingSubject.status === 'belum_input' ? (
                    <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                      Belum Input Nilai
                    </span>
                  ) : inspectingSubject.status === 'belum_lengkap' ? (
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                      Belum Lengkap
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                      Lengkap
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  Guru Pengampu:{' '}
                  <span className="font-semibold text-slate-800">
                    {inspectingSubject.assignedTeachers.length > 0
                      ? inspectingSubject.assignedTeachers
                          .map((t) =>
                            t.badgeNumber ? `${t.name} (${t.badgeNumber})` : t.name
                          )
                          .join(', ')
                      : 'Belum ditetapkan di Kelola Guru / Mata Pelajaran'}
                  </span>
                  {' · '}
                  <span className="tabular-nums">
                    Tercatat {inspectingSubject.recordedTargetStudentCount}/
                    {inspectingSubject.targetStudents.length} siswa (
                    {inspectingSubject.completionPercent}%)
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingSubjectKey(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Per-Class Completeness Strip */}
              {inspectingSubject.classBreakdown.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Status Per Kelas Target (Klik kelas untuk memfilter)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setModalClassFilter('all')}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        modalClassFilter === 'all'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Semua Kelas ({inspectingSubject.missingStudents.length} belum ada nilai)
                    </button>
                    {inspectingSubject.classBreakdown.map((cb) => {
                      const active = modalClassFilter === cb.classId;
                      const isEmpty = cb.recordedStudents === 0 && cb.totalStudents > 0;
                      const isDone = cb.missingStudents.length === 0 && cb.totalStudents > 0;
                      return (
                        <button
                          key={cb.classId}
                          type="button"
                          onClick={() => setModalClassFilter(cb.classId)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold tabular-nums cursor-pointer ${
                            active
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : isEmpty
                              ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                              : isDone
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                          }`}
                        >
                          {cb.classId}: {cb.recordedStudents}/{cb.totalStudents}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Modal Sub-Tabs + Search */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1 border-t border-slate-100">
                <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 border border-slate-200 self-start gap-1">
                  <button
                    type="button"
                    onClick={() => setModalDetailTab('pair_match')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer tabular-nums inline-flex items-center gap-1.5 ${
                      modalDetailTab === 'pair_match'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-700" />
                    Cocokkan (Drag &amp; Drop) ({inspectingSubject.incompleteRecords.length} →{' '}
                    {inspectingSubject.missingStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDetailTab('missing_students')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer tabular-nums ${
                      modalDetailTab === 'missing_students'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Siswa Belum Ada Nilai ({inspectingSubject.missingStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDetailTab('incomplete_rows')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer tabular-nums ${
                      modalDetailTab === 'incomplete_rows'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Inputan Belum Cocok ({inspectingSubject.incompleteRecords.length})
                  </button>
                </div>

                {(modalDetailTab === 'missing_students' || modalDetailTab === 'pair_match') && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Cari nama atau NIS siswa..."
                      value={modalStudentSearch}
                      onChange={(e) => setModalStudentSearch(e.target.value)}
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 w-full sm:w-56"
                    />
                  </div>
                )}
              </div>

              {/* Tab Content: Side-by-Side Drag & Drop Pairing */}
              {modalDetailTab === 'pair_match' && (() => {
                const activeSourceRecord =
                  inspectingSubject.incompleteRecords.find(
                    (r) => r.record.id === (draggedRecordId || selectedPairRecordId)
                  )?.record || null;

                const kw = modalStudentSearch.trim().toLowerCase();
                const visibleMissing = inspectingSubject.missingStudents
                  .filter((s) => {
                    if (modalClassFilter !== 'all' && s.classId.trim() !== modalClassFilter) {
                      return false;
                    }
                    if (!kw) return true;
                    return (
                      s.name.toLowerCase().includes(kw) ||
                      s.nis.toLowerCase().includes(kw) ||
                      s.classId.toLowerCase().includes(kw)
                    );
                  })
                  .slice()
                  .sort((a, b) => {
                    if (!activeSourceRecord) return 0;
                    const sa = scoreNameSimilarity(activeSourceRecord.studentName, a.name);
                    const sb = scoreNameSimilarity(activeSourceRecord.studentName, b.name);
                    if (sa !== sb) return sb - sa;
                    return a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name);
                  });

                return (
                  <div className="space-y-3">
                    <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <span>
                        <span className="font-bold">Cara cepat:</span> Seret (drag) kartu di sebelah kiri (<span className="font-semibold">Inputan Belum Cocok</span>) lalu lepaskan (drop) ke kartu siswa di sebelah kanan (<span className="font-semibold">Siswa Belum Ada Nilai</span>), atau klik kartu kiri lalu klik tombol <span className="font-semibold">Pasangkan</span>.
                      </span>
                      {selectedPairRecordId && activeSourceRecord && (
                        <button
                          type="button"
                          onClick={() => setSelectedPairRecordId(null)}
                          className="text-[11px] font-bold text-emerald-800 underline shrink-0 cursor-pointer"
                        >
                          Batal Pilih ({activeSourceRecord.studentName})
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Left Column: Draggable Unmatched Inputs */}
                      <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col bg-slate-50/50">
                        <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            1. Inputan Belum Cocok ({inspectingSubject.incompleteRecords.length})
                          </span>
                          <span className="text-[11px] text-slate-500">Seret ke kanan</span>
                        </div>

                        {inspectingSubject.incompleteRecords.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-500">
                            <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
                            <p className="font-semibold text-slate-700">
                              Tidak ada inputan yang belum cocok.
                            </p>
                            <p className="mt-0.5 text-[11px]">
                              Semua baris nilai sudah terhubung dengan data siswa.
                            </p>
                          </div>
                        ) : (
                          <div className="p-2.5 space-y-2 max-h-[380px] overflow-y-auto">
                            {inspectingSubject.incompleteRecords.map(({ record, reasons }) => {
                              const isDragging = draggedRecordId === record.id;
                              const isSelected = selectedPairRecordId === record.id;
                              const isLulus = record.score >= inspectingSubject.passingGrade;
                              return (
                                <div
                                  key={record.id}
                                  draggable={!isPairingRecord}
                                  onDragStart={(e) => {
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.dataTransfer.setData('text/plain', record.id);
                                    setDraggedRecordId(record.id);
                                  }}
                                  onDragEnd={() => {
                                    setDraggedRecordId(null);
                                    setDropTargetStudentId(null);
                                  }}
                                  onClick={() =>
                                    setSelectedPairRecordId((prev) =>
                                      prev === record.id ? null : record.id
                                    )
                                  }
                                  className={`p-3 rounded-xl border bg-white transition select-none cursor-grab active:cursor-grabbing ${
                                    isDragging
                                      ? 'opacity-60 border-emerald-500 ring-2 ring-emerald-300'
                                      : isSelected
                                      ? 'border-emerald-600 ring-2 ring-emerald-400 bg-emerald-50/40'
                                      : 'border-slate-200 hover:border-slate-300 hover:shadow-xs'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                      <GripVertical className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 truncate">
                                          {record.studentName}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          Kelas input:{' '}
                                          <span className="font-semibold text-slate-700">
                                            {record.classId || 'Kosong'}
                                          </span>
                                          {record.studentNis ? ` · NIS ${record.studentNis}` : ''}
                                        </p>
                                      </div>
                                    </div>

                                    <span
                                      className={`px-2 py-0.5 rounded font-mono text-xs font-bold tabular-nums shrink-0 border ${
                                        isLulus
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                          : 'bg-rose-50 border-rose-200 text-rose-700'
                                      }`}
                                    >
                                      Nilai: {record.score}
                                    </span>
                                  </div>

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pl-6">
                                    <span className="text-[11px] text-rose-700">
                                      {reasons.join(' · ')}
                                    </span>
                                    <div
                                      className="flex items-center gap-1"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInspectingSubjectKey(null);
                                          handleStartEdit(record);
                                        }}
                                        className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            mode: 'single',
                                            id: record.id,
                                            label: `${record.studentName} (${record.subject})`,
                                          })
                                        }
                                        className="px-2 py-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Right Column: Drop Targets (Students Without Grade) */}
                      <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col bg-slate-50/50">
                        <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            2. Siswa Belum Ada Nilai ({visibleMissing.length})
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {draggedRecordId || selectedPairRecordId
                              ? 'Lepaskan / Pasangkan ke sini'
                              : 'Area Drop Target'}
                          </span>
                        </div>

                        {visibleMissing.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-500">
                            <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
                            <p className="font-semibold text-slate-700">
                              {inspectingSubject.missingStudents.length === 0
                                ? 'Semua siswa target sudah memiliki nilai.'
                                : 'Tidak ada siswa yang cocok dengan filter.'}
                            </p>
                          </div>
                        ) : (
                          <div className="p-2.5 space-y-2 max-h-[380px] overflow-y-auto">
                            {visibleMissing.map((stu) => {
                              const isDropHover = dropTargetStudentId === stu.id;
                              const similarity = activeSourceRecord
                                ? scoreNameSimilarity(activeSourceRecord.studentName, stu.name)
                                : 0;
                              const isSuggestedMatch = similarity >= 45;

                              return (
                                <div
                                  key={stu.id}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                    if (dropTargetStudentId !== stu.id) {
                                      setDropTargetStudentId(stu.id);
                                    }
                                  }}
                                  onDragLeave={() => {
                                    if (dropTargetStudentId === stu.id) {
                                      setDropTargetStudentId(null);
                                    }
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    const droppedId =
                                      e.dataTransfer.getData('text/plain') || draggedRecordId;
                                    const sourceItem = inspectingSubject.incompleteRecords.find(
                                      (r) => r.record.id === droppedId
                                    )?.record;
                                    setDropTargetStudentId(null);
                                    setDraggedRecordId(null);
                                    if (sourceItem) {
                                      handlePairRecordToStudent(sourceItem, stu);
                                    }
                                  }}
                                  className={`p-3 rounded-xl border transition ${
                                    isDropHover
                                      ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-400'
                                      : isSuggestedMatch
                                      ? 'bg-amber-50/70 border-amber-300'
                                      : 'bg-white border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p className="text-xs font-bold text-slate-900 truncate">
                                          {stu.name}
                                        </p>
                                        {isSuggestedMatch && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-bold">
                                            Mirip Nama
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500 font-mono">
                                        {stu.classId} · NIS {stu.nis}
                                      </p>
                                    </div>

                                    {isDropHover && activeSourceRecord ? (
                                      <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                                        Lepaskan: Nilai {activeSourceRecord.score}
                                      </span>
                                    ) : activeSourceRecord ? (
                                      <button
                                        type="button"
                                        disabled={isPairingRecord}
                                        onClick={() =>
                                          handlePairRecordToStudent(activeSourceRecord, stu)
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                                      >
                                        {isPairingRecord
                                          ? 'Menyimpan...'
                                          : `Pasangkan (${activeSourceRecord.score})`}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleQuickInputMissingStudent(
                                            inspectingSubject.subjectName,
                                            stu
                                          )
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                      >
                                        <PenLine className="w-3 h-3" />
                                        Input Nilai
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Tab Content: Missing Students */}
              {modalDetailTab === 'missing_students' && (() => {
                const kw = modalStudentSearch.trim().toLowerCase();
                const visibleMissing = inspectingSubject.missingStudents.filter((s) => {
                  if (modalClassFilter !== 'all' && s.classId.trim() !== modalClassFilter) {
                    return false;
                  }
                  if (!kw) return true;
                  return (
                    s.name.toLowerCase().includes(kw) ||
                    s.nis.toLowerCase().includes(kw) ||
                    s.classId.toLowerCase().includes(kw)
                  );
                });

                if (visibleMissing.length === 0) {
                  return (
                    <div className="p-8 text-center border border-slate-200 rounded-xl bg-emerald-50/50">
                      <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto mb-2" />
                      <p className="text-xs font-bold text-emerald-900">
                        {inspectingSubject.missingStudents.length === 0
                          ? 'Semua siswa target pada mata pelajaran ini sudah memiliki catatan nilai remedial.'
                          : 'Tidak ada siswa belum lengkap yang cocok dengan pencarian / filter kelas ini.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-3.5 py-2.5 w-12">No</th>
                          <th className="px-3.5 py-2.5">NIS</th>
                          <th className="px-3.5 py-2.5">Nama Siswa</th>
                          <th className="px-3.5 py-2.5">Kelas</th>
                          <th className="px-3.5 py-2.5">Keterangan</th>
                          <th className="px-3.5 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleMissing.map((stu, idx) => (
                          <tr key={stu.id} className="hover:bg-slate-50/80">
                            <td className="px-3.5 py-2 font-mono tabular-nums text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="px-3.5 py-2 font-mono text-slate-600">
                              {stu.nis}
                            </td>
                            <td className="px-3.5 py-2 font-semibold text-slate-900">
                              {stu.name}
                            </td>
                            <td className="px-3.5 py-2 font-medium text-slate-700">
                              {stu.classId}
                            </td>
                            <td className="px-3.5 py-2">
                              <span className="inline-flex px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                                {inspectingSubject.status === 'belum_input'
                                  ? 'Mapel belum input nilai'
                                  : 'Belum ada nilai remedial'}
                              </span>
                            </td>
                            <td className="px-3.5 py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickInputMissingStudent(
                                    inspectingSubject.subjectName,
                                    stu
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <PenLine className="w-3 h-3" />
                                Input Nilai
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              {/* Tab Content: Incomplete Existing Records */}
              {modalDetailTab === 'incomplete_rows' && (
                inspectingSubject.incompleteRecords.length === 0 ? (
                  <div className="p-8 text-center border border-slate-200 rounded-xl bg-slate-50">
                    <p className="text-xs font-semibold text-slate-700">
                      Seluruh baris nilai yang sudah masuk telah terhubung rapi dengan data siswa aktif dan kelas.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-3.5 py-2.5">Nama di Input</th>
                          <th className="px-3.5 py-2.5">Kelas</th>
                          <th className="px-3.5 py-2.5 text-right">Nilai</th>
                          <th className="px-3.5 py-2.5">Kekurangan Data</th>
                          <th className="px-3.5 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspectingSubject.incompleteRecords.map(({ record, reasons }) => (
                          <tr key={record.id} className="hover:bg-slate-50/80">
                            <td className="px-3.5 py-2 font-semibold text-slate-900">
                              {record.studentName}
                            </td>
                            <td className="px-3.5 py-2 text-slate-600">
                              {record.classId || (
                                <span className="text-rose-600 font-semibold">Kosong</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2 text-right font-mono font-bold tabular-nums">
                              {record.score}
                            </td>
                            <td className="px-3.5 py-2 text-rose-700">
                              {reasons.join(' · ')}
                            </td>
                            <td className="px-3.5 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectingSubjectKey(null);
                                  handleStartEdit(record);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit Baris
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleExportCompletenessExcel([inspectingSubject])}
                className="px-3.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel Mapel Ini
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const name = inspectingSubject.subjectName;
                    setInspectingSubjectKey(null);
                    handleSelectSubjectQuick(name);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Pilih Mapel Ini
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingSubjectKey(null)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
