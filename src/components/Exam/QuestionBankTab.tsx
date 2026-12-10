import React, { useEffect, useMemo, useState } from 'react';
import {
  ExamCategory,
  ExamConfig,
  ExamDifficulty,
  ExamQuestion,
  ExamQuestionType,
  ExamSubject,
  SchoolClass,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import { ExportService } from '../../services/exportService';
import {
  compressQuestionImageFile,
  doesQuestionMatchExamTarget,
  extractTextFromDocxBuffer,
  getExamCategory,
  getQuestionCategory,
  normalizeRawQuestionList,
  parseQuestionsFromExcelBuffer,
  parseQuestionsFromJson,
  parseQuestionsFromStructuredText,
  resolveSubjectEffectiveClassIds,
} from './examUtils';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  Upload,
  Download,
  Edit3,
  Eye,
  FileJson,
  Trash2,
  X,
  Image as ImageIcon,
  FileSpreadsheet,
  FileText,
  CheckSquare,
  Sparkles,
  Wand2,
} from 'lucide-react';

interface QuestionBankTabProps {
  questions: ExamQuestion[];
  exams?: ExamConfig[];
  examSubjects?: ExamSubject[];
  assignedSubjectNames?: string[];
  questionCategory?: ExamCategory;
  availableClasses?: string[];
  schoolClasses?: SchoolClass[];
  isSuperAdmin?: boolean;
  currentUserId?: string;
  currentUserName: string;
  isDark: boolean;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[], syncExamIds?: string[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
}

const MATH_SYMBOLS = [
  '±',
  '×',
  '÷',
  '√',
  '∑',
  '∫',
  'π',
  'α',
  'β',
  'θ',
  'Δ',
  '≤',
  '≥',
  '≠',
  '≈',
  '∞',
  '°',
  '²',
  '³',
  '₁',
  '₂',
  '→',
  '⇌',
];

const TYPE_LABELS: Record<ExamQuestionType, string> = {
  pg: 'Pilihan Ganda',
  benar_salah: 'Benar / Salah',
  isian: 'Isian Singkat',
  esai: 'Esai / Uraian',
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

const normalizeSubjectName = (value?: string) => (value || '').trim().toLowerCase();

export function QuestionBankTab({
  questions,
  exams = [],
  examSubjects = [],
  assignedSubjectNames: propAssignedSubjectNames,
  questionCategory = 'reguler',
  availableClasses = [],
  schoolClasses = [],
  isSuperAdmin = true,
  currentUserId = '',
  currentUserName,
  isDark,
  onSaveQuestion,
  onBatchSaveQuestions,
  onDeleteQuestion,
}: QuestionBankTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterClass, setFilterClass] = useState('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const categoryQuestions = useMemo(
    () => questions.filter((q) => getQuestionCategory(q) === questionCategory),
    [questions, questionCategory]
  );

  const categoryExams = useMemo(
    () => exams.filter((ex) => getExamCategory(ex) === questionCategory),
    [exams, questionCategory]
  );

  const allKnownClasses = useMemo(() => {
    const set = new Set<string>();
    availableClasses.forEach((cls) => {
      if (cls.trim()) set.add(cls.trim());
    });
    schoolClasses.forEach((sc) => {
      if (sc.name.trim()) set.add(sc.name.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [availableClasses, schoolClasses]);

  const assignedSubjects = useMemo<ExamSubject[]>(() => {
    const propNames = (propAssignedSubjectNames || []).map((n) => n.trim()).filter(Boolean);
    const propNameSet = new Set(propNames.map((n) => normalizeSubjectName(n)));

    const matchedFormal = isSuperAdmin
      ? examSubjects.filter((s) => Boolean(s.name))
      : examSubjects.filter(
          (s) =>
            Boolean(s.name) &&
            (s.teacherUserIds.includes(currentUserId) ||
              propNameSet.has(normalizeSubjectName(s.name)))
        );

    const byNorm = new Map<string, ExamSubject>();
    matchedFormal.forEach((s) => {
      const k = normalizeSubjectName(s.name);
      if (k && !byNorm.has(k)) byNorm.set(k, s);
    });

    propNames.forEach((name) => {
      const k = normalizeSubjectName(name);
      if (k && !byNorm.has(k)) {
        byNorm.set(k, {
          id: `sub-assigned-${k}`,
          code: name.slice(0, 6).toUpperCase(),
          name,
          teacherUserIds: currentUserId ? [currentUserId] : [],
          classIds: [],
          createdAt: '',
        });
      }
    });

    return Array.from(byNorm.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [examSubjects, propAssignedSubjectNames, isSuperAdmin, currentUserId]);

  const assignedSubjectNames = useMemo(
    () => assignedSubjects.map((s) => s.name),
    [assignedSubjects]
  );

  const assignedSubjectNameSet = useMemo(
    () => new Set(assignedSubjectNames.map((n) => normalizeSubjectName(n))),
    [assignedSubjectNames]
  );

  const getClassChoicesForSubject = (subjName: string): string[] => {
    if (!subjName.trim()) return [];
    const matched = assignedSubjects.find(
      (s) => normalizeSubjectName(s.name) === normalizeSubjectName(subjName)
    );
    if (matched) {
      const effective = resolveSubjectEffectiveClassIds(
        matched,
        allKnownClasses,
        schoolClasses
      );
      if (effective.length > 0) {
        return Array.from(new Set(effective)).sort((a, b) => a.localeCompare(b));
      }
    }
    return allKnownClasses;
  };

  const canManageQuestions = assignedSubjectNames.length > 0;
  const defaultSubject = '';

  // Unified multi-question preview modal state
  const [previewSuite, setPreviewSuite] = useState<{
    title: string;
    subtitle: string;
    questions: ExamQuestion[];
    exam?: ExamConfig;
  } | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewViewMode, setPreviewViewMode] = useState<'single' | 'all'>('single');
  const [previewShowKey, setPreviewShowKey] = useState(true);

  const openPreviewSuite = (
    targetQuestions: ExamQuestion[],
    startIndex: number,
    title: string,
    subtitle: string,
    exam?: ExamConfig
  ) => {
    if (targetQuestions.length === 0) return;
    setPreviewSuite({ title, subtitle, questions: targetQuestions, exam });
    setPreviewIndex(Math.max(0, Math.min(startIndex, targetQuestions.length - 1)));
    setPreviewViewMode('single');
    setPreviewShowKey(true);
  };

  // Add / Edit modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState(defaultSubject);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [formError, setFormError] = useState('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<ExamDifficulty>('sedang');
  const [type, setType] = useState<ExamQuestionType>('pg');
  const [prompt, setPrompt] = useState('');
  const [formulaNote, setFormulaNote] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctAnswer, setCorrectAnswer] = useState('A');
  const [points, setPoints] = useState(10);
  const [explanation, setExplanation] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Import modal (Excel + Word + JSON + AI Paste)
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'excel' | 'word' | 'json' | 'ai'>('excel');
  const [importSubject, setImportSubject] = useState(defaultSubject);
  const [importClassIds, setImportClassIds] = useState<string[]>([]);
  const [autoSyncToExams, setAutoSyncToExams] = useState(true);
  const [selectedSyncExamIds, setSelectedSyncExamIds] = useState<string[]>([]);
  const [importSuccessBanner, setImportSuccessBanner] = useState('');
  const [wordText, setWordText] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [jsonFileName, setJsonFileName] = useState('');
  const [aiRawText, setAiRawText] = useState('');
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [importPreview, setImportPreview] = useState<ExamQuestion[]>([]);
  const [importStatus, setImportStatus] = useState('');
  const [importError, setImportError] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  // Keep already-picked subject valid if assignedSubjects changes asynchronously
  useEffect(() => {
    if (importSubject && !assignedSubjectNameSet.has(normalizeSubjectName(importSubject))) {
      setImportSubject('');
      setImportClassIds([]);
    }
    if (subject && !assignedSubjectNameSet.has(normalizeSubjectName(subject))) {
      setSubject('');
      setSelectedClassIds([]);
    }
  }, [assignedSubjectNameSet, importSubject, subject]);

  const resolvedImportSubject = useMemo(() => {
    if (!importSubject.trim()) return '';
    const matched = assignedSubjects.find(
      (s) => normalizeSubjectName(s.name) === normalizeSubjectName(importSubject)
    );
    return matched?.name || '';
  }, [assignedSubjects, importSubject]);

  const resolvedImportSubjectObj = useMemo(
    () =>
      assignedSubjects.find(
        (s) => normalizeSubjectName(s.name) === normalizeSubjectName(resolvedImportSubject)
      ),
    [assignedSubjects, resolvedImportSubject]
  );

  const importClassChoices = useMemo(
    () => getClassChoicesForSubject(resolvedImportSubject),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolvedImportSubject, assignedSubjects, allKnownClasses, schoolClasses]
  );

  const isImportTargetReady =
    Boolean(resolvedImportSubject) &&
    (importClassChoices.length === 0 || importClassIds.length > 0);

  const formClassChoices = useMemo(
    () => getClassChoicesForSubject(subject),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subject, assignedSubjects, allKnownClasses, schoolClasses]
  );

  const isFormTargetReady =
    Boolean(subject.trim()) &&
    (formClassChoices.length === 0 || selectedClassIds.length > 0);

  const computeMatchingSyncExams = (subjName: string, classIds: string[]) => {
    const normSubj = normalizeSubjectName(subjName);
    if (!normSubj) return [];
    const matchedSubjObj = assignedSubjects.find(
      (s) => normalizeSubjectName(s.name) === normSubj
    );
    const probeQuestion: ExamQuestion = {
      id: '__probe__',
      subject: subjName,
      questionCategory,
      targetClassIds: classIds,
      difficulty: 'sedang',
      type: 'pg',
      prompt: '',
      points: 10,
      createdBy: '',
      createdAt: '',
    };
    return categoryExams.filter(
      (ex) =>
        ex.status !== 'selesai' &&
        doesQuestionMatchExamTarget(
          probeQuestion,
          ex,
          matchedSubjObj,
          allKnownClasses,
          schoolClasses
        )
    );
  };

  const syncCandidateExams = useMemo(
    () => computeMatchingSyncExams(resolvedImportSubject, importClassIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categoryExams, resolvedImportSubject, importClassIds, questionCategory, assignedSubjects, allKnownClasses, schoolClasses]
  );

  const formMatchingExams = useMemo(
    () => computeMatchingSyncExams(subject, selectedClassIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categoryExams, subject, selectedClassIds, questionCategory, assignedSubjects, allKnownClasses, schoolClasses]
  );

  const handleChangeImportSubject = (nextSubj: string) => {
    setImportSubject(nextSubj);
    const validChoices = getClassChoicesForSubject(nextSubj);
    const validChoiceSet = new Set(validChoices);
    const nextClasses = importClassIds.filter((c) => validChoiceSet.has(c));
    setImportClassIds(nextClasses);
    setImportPreview((prev) =>
      prev.map((q) => ({
        ...q,
        subject: nextSubj,
        questionCategory,
        targetClassIds: nextClasses,
      }))
    );
    setSelectedSyncExamIds(
      computeMatchingSyncExams(nextSubj, nextClasses).map((ex) => ex.id)
    );
  };

  const handleUpdateImportClasses = (nextClasses: string[]) => {
    setImportClassIds(nextClasses);
    setImportPreview((prev) =>
      prev.map((q) => ({
        ...q,
        questionCategory,
        targetClassIds: nextClasses,
      }))
    );
    if (resolvedImportSubject) {
      setSelectedSyncExamIds(
        computeMatchingSyncExams(resolvedImportSubject, nextClasses).map((ex) => ex.id)
      );
    }
  };

  const visibleQuestions = useMemo(() => {
    if (isSuperAdmin) return categoryQuestions;
    return categoryQuestions.filter((q) =>
      assignedSubjectNameSet.has(normalizeSubjectName(q.subject))
    );
  }, [categoryQuestions, isSuperAdmin, assignedSubjectNameSet]);

  const subjects = useMemo(() => assignedSubjectNames, [assignedSubjectNames]);

  const filteredQuestions = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    const filterNorm = normalizeSubjectName(filterSubject);
    return visibleQuestions.filter((q) => {
      if (filterSubject !== 'all' && normalizeSubjectName(q.subject) !== filterNorm) return false;
      if (
        filterClass !== 'all' &&
        (q.targetClassIds || []).length > 0 &&
        !q.targetClassIds!.includes(filterClass)
      ) {
        return false;
      }
      if (filterType !== 'all' && q.type !== filterType) return false;
      if (
        kw &&
        !q.prompt.toLowerCase().includes(kw) &&
        !q.subject.toLowerCase().includes(kw) &&
        !(q.topic || '').toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleQuestions, searchTerm, filterSubject, filterClass, filterType]);

  const questionById = useMemo(() => {
    const map = new Map<string, ExamQuestion>();
    categoryQuestions.forEach((q) => map.set(q.id, q));
    return map;
  }, [categoryQuestions]);

  const testedSubjectExams = useMemo(() => {
    const filterNorm = normalizeSubjectName(filterSubject);
    return categoryExams
      .filter((ex) => {
        const normExamSubj = normalizeSubjectName(ex.subject);
        if (!isSuperAdmin && !assignedSubjectNameSet.has(normExamSubj)) {
          return false;
        }
        if (filterSubject !== 'all' && normExamSubj !== filterNorm) {
          return false;
        }
        return true;
      })
      .map((ex) => {
        const resolvedQuestions = (ex.questionIds || [])
          .map((qid) => questionById.get(qid))
          .filter((q): q is ExamQuestion => Boolean(q));
        return {
          exam: ex,
          resolvedQuestions,
          totalPoints: resolvedQuestions.reduce((acc, q) => acc + (q.points || 0), 0),
        };
      });
  }, [categoryExams, isSuperAdmin, assignedSubjectNameSet, filterSubject, questionById]);

  const openCreateModal = () => {
    const initialSubj =
      filterSubject !== 'all' && assignedSubjectNames.includes(filterSubject)
        ? filterSubject
        : '';
    const validForInitial = initialSubj ? getClassChoicesForSubject(initialSubj) : [];
    const initialClasses =
      filterClass !== 'all' && validForInitial.includes(filterClass) ? [filterClass] : [];
    setEditingId(null);
    setSubject(initialSubj);
    setSelectedClassIds(initialClasses);
    setFormError('');
    setTopic('');
    setDifficulty('sedang');
    setType('pg');
    setPrompt('');
    setFormulaNote('');
    setImageUrl('');
    setOptions(['', '', '', '']);
    setCorrectAnswer('A');
    setPoints(10);
    setExplanation('');
    setIsFormOpen(true);
  };

  const openEditModal = (q: ExamQuestion) => {
    setEditingId(q.id);
    setSubject(q.subject);
    const validChoices = getClassChoicesForSubject(q.subject);
    const existingClasses = (q.targetClassIds || []).filter((c) =>
      validChoices.length === 0 ? true : validChoices.includes(c)
    );
    setSelectedClassIds(existingClasses);
    setFormError('');
    setTopic(q.topic || '');
    setDifficulty(q.difficulty || 'sedang');
    setType(q.type);
    setPrompt(q.prompt);
    setFormulaNote(q.formulaNote || '');
    setImageUrl(q.imageUrl || '');
    setOptions(
      q.options && q.options.length > 0 ? [...q.options] : ['', '', '', '']
    );
    setCorrectAnswer(
      q.correctAnswer || (q.type === 'pg' ? 'A' : q.type === 'benar_salah' ? 'Benar' : '')
    );
    setPoints(q.points || 10);
    setExplanation(q.explanation || '');
    setIsFormOpen(true);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressQuestionImageFile(file);
      setImageUrl(dataUrl);
    } catch {
      setImportStatus('Gagal memproses gambar soal.');
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!subject.trim()) {
      setFormError('Wajib memilih Mata Pelajaran terlebih dahulu.');
      return;
    }
    if (formClassChoices.length > 0 && selectedClassIds.length === 0) {
      setFormError('Wajib memilih minimal 1 Kelas tujuan terlebih dahulu.');
      return;
    }
    if (!prompt.trim()) {
      setFormError('Teks pertanyaan wajib diisi.');
      return;
    }
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingId ? categoryQuestions.find((q) => q.id === editingId) : undefined;
      const canonicalSub =
        assignedSubjects.find(
          (s) => normalizeSubjectName(s.name) === normalizeSubjectName(subject)
        )?.name || subject.trim();
      const cleanOpts =
        type === 'pg'
          ? options.map((o) => o.trim()).filter(Boolean)
          : type === 'benar_salah'
          ? ['Benar', 'Salah']
          : undefined;

      const payload: ExamQuestion = {
        id:
          editingId ||
          sanitizeDocId(`q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, 'exq'),
        subject: canonicalSub,
        questionCategory,
        targetClassIds: [...selectedClassIds],
        topic: topic.trim() || undefined,
        difficulty,
        type,
        prompt: prompt.trim(),
        formulaNote: formulaNote.trim() || undefined,
        imageUrl: imageUrl.trim() || undefined,
        options:
          type === 'pg'
            ? cleanOpts && cleanOpts.length >= 2
              ? cleanOpts
              : ['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D']
            : cleanOpts,
        correctAnswer:
          type === 'esai'
            ? undefined
            : type === 'benar_salah'
            ? /^s/i.test(correctAnswer)
              ? 'Salah'
              : 'Benar'
            : correctAnswer.trim(),
        points: Math.max(1, Number(points) || 10),
        explanation: explanation.trim() || undefined,
        createdBy: existing?.createdBy || currentUserName,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveQuestion(payload);
      const matchingExamCount = formMatchingExams.length;
      const bankLabel = questionCategory === 'remedial' ? 'Ujian Remedial' : 'Ujian';
      const classLabel =
        selectedClassIds.length > 0 ? ` (Kelas: ${selectedClassIds.join(', ')})` : '';
      setImportSuccessBanner(
        editingId
          ? `Perubahan soal ${bankLabel} pada mapel "${canonicalSub}"${classLabel} berhasil disimpan dan langsung tersinkron live.`
          : matchingExamCount > 0
          ? `Soal ${bankLabel} baru berhasil ditambahkan ke "${canonicalSub}"${classLabel} dan otomatis masuk ke ${matchingExamCount} jadwal ${bankLabel} aktif/draft.`
          : `Soal ${bankLabel} baru berhasil disimpan ke bank soal "${canonicalSub}"${classLabel}.`
      );
      setIsFormOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const ensureImportTargetSelected = (): boolean => {
    if (!resolvedImportSubject) {
      setImportError('Wajib memilih Mata Pelajaran terlebih dahulu sebelum memproses soal.');
      return false;
    }
    if (importClassChoices.length > 0 && importClassIds.length === 0) {
      setImportError('Wajib memilih minimal 1 Kelas tujuan terlebih dahulu sebelum memproses soal.');
      return false;
    }
    return true;
  };

  const tryAutoPickSubjectFromJson = (rawText: string): string => {
    if (resolvedImportSubject) return resolvedImportSubject;
    try {
      const cleaned = rawText.replace(/^\uFEFF/, '').trim();
      const decoded = JSON.parse(cleaned) as unknown;
      let candidateName = '';
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        const rec = decoded as Record<string, unknown>;
        const topSub = rec.subject ?? rec.mapel ?? rec.mataPelajaran ?? rec.mata_pelajaran;
        if (typeof topSub === 'string' && topSub.trim()) {
          candidateName = topSub.trim();
        }
      } else if (Array.isArray(decoded) && decoded[0] && typeof decoded[0] === 'object') {
        const firstRec = decoded[0] as Record<string, unknown>;
        const itemSub =
          firstRec.subject ?? firstRec.mapel ?? firstRec.mataPelajaran ?? firstRec.mata_pelajaran;
        if (typeof itemSub === 'string' && itemSub.trim()) {
          candidateName = itemSub.trim();
        }
      }
      if (candidateName) {
        const matched = assignedSubjects.find(
          (s) => normalizeSubjectName(s.name) === normalizeSubjectName(candidateName)
        );
        if (matched) {
          setImportSubject(matched.name);
          return matched.name;
        }
      }
    } catch {
      // Ignore pre-scan failures; main parser handles error reporting
    }
    return '';
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportStatus('');
    setImportError('');
    try {
      const targetSubject = resolvedImportSubject || 'Belum Dipilih';
      const buf = await file.arrayBuffer();
      const parsed = parseQuestionsFromExcelBuffer(buf, targetSubject, currentUserName).map((q) => ({
        ...q,
        subject: targetSubject,
        questionCategory,
        targetClassIds: [...importClassIds],
      }));
      setImportPreview(parsed);
      if (parsed.length === 0) {
        setImportError('Tidak ada baris soal yang valid ditemukan di file Excel.');
      } else if (!isImportTargetReady) {
        setImportStatus(
          `File "${file.name}" terbaca (${parsed.length} soal). Silakan pilih Mata Pelajaran & Kelas Tujuan di Langkah 1 agar bisa disimpan.`
        );
      } else {
        setImportStatus(
          `Berhasil membaca ${parsed.length} soal untuk mapel "${targetSubject}" (${importClassIds.join(', ') || 'Semua Kelas'}). Periksa atau edit di preview sebelum menyimpan.`
        );
      }
    } catch {
      setImportError('Gagal membaca file Excel. Pastikan menggunakan template yang sesuai.');
    }
  };

  const handleWordFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportStatus('');
    setImportError('');
    try {
      const targetSubject = resolvedImportSubject || 'Belum Dipilih';
      const lower = file.name.toLowerCase();
      let extracted = '';
      if (lower.endsWith('.docx')) {
        const buf = await file.arrayBuffer();
        extracted = await extractTextFromDocxBuffer(buf);
      } else {
        extracted = await file.text();
      }
      setWordText(extracted);
      const parsed = parseQuestionsFromStructuredText(extracted, targetSubject, currentUserName).map(
        (q) => ({
          ...q,
          subject: targetSubject,
          questionCategory,
          targetClassIds: [...importClassIds],
        })
      );
      setImportPreview(parsed);
      if (parsed.length === 0) {
        setImportError('Format soal tidak terdeteksi. Gunakan penomoran 1., opsi A. B. C. D., dan Kunci: A.');
      } else if (!isImportTargetReady) {
        setImportStatus(
          `File "${file.name}" terbaca (${parsed.length} soal). Silakan pilih Mata Pelajaran & Kelas Tujuan di Langkah 1 agar bisa disimpan.`
        );
      } else {
        setImportStatus(
          `Berhasil mengekstrak ${parsed.length} soal untuk mapel "${targetSubject}" (${importClassIds.join(', ') || 'Semua Kelas'}). Anda bisa mengedit di preview di bawah.`
        );
      }
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file .docx. Anda juga dapat copy-paste langsung isi soal dari Microsoft Word ke kotak teks di bawah.'
      );
    }
  };

  const handleParseWordText = () => {
    setImportStatus('');
    setImportError('');
    const targetSubject = resolvedImportSubject || 'Belum Dipilih';
    const parsed = parseQuestionsFromStructuredText(wordText, targetSubject, currentUserName).map(
      (q) => ({
        ...q,
        subject: targetSubject,
        questionCategory,
        targetClassIds: [...importClassIds],
      })
    );
    setImportPreview(parsed);
    if (parsed.length === 0) {
      setImportError('Belum ada butir soal terdeteksi. Awali setiap soal dengan nomor (contoh: 1. Pertanyaan...).');
    } else if (!isImportTargetReady) {
      setImportStatus(
        `Terdeteksi ${parsed.length} butir soal. Pilih Mata Pelajaran & Kelas Tujuan di Langkah 1 agar bisa disimpan.`
      );
    } else {
      setImportStatus(
        `Terdeteksi ${parsed.length} butir soal untuk mapel "${targetSubject}" (${importClassIds.join(', ') || 'Semua Kelas'}) siap ditinjau dan diedit.`
      );
    }
  };

  const processJsonImportText = (rawText: string, fileLabel?: string) => {
    const autoSubj = tryAutoPickSubjectFromJson(rawText);
    const effectiveSubj = resolvedImportSubject || autoSubj;
    const validChoicesForAuto = effectiveSubj ? getClassChoicesForSubject(effectiveSubj) : [];
    const targetReadyNow =
      Boolean(effectiveSubj) &&
      (validChoicesForAuto.length === 0 || importClassIds.length > 0);

    const parsed = parseQuestionsFromJson(
      rawText,
      effectiveSubj || 'Belum Dipilih',
      currentUserName
    ).map((q) => ({
      ...q,
      subject: effectiveSubj || 'Belum Dipilih',
      questionCategory,
      targetClassIds: [...importClassIds],
    }));

    setImportPreview(parsed);
    const pgCount = parsed.filter((q) => q.type === 'pg').length;
    const otherCount = parsed.length - pgCount;
    const prefix = fileLabel ? `File "${fileLabel}" berhasil diunggah` : 'Scan JSON berhasil';

    if (!targetReadyNow) {
      setImportStatus(
        `${prefix}: ${parsed.length} soal terdeteksi (${pgCount} PG, ${otherCount} lainnya). Silakan pilih Mata Pelajaran & Kelas Tujuan pada Langkah 1 di atas untuk menyimpan & menyinkronkan.`
      );
    } else {
      setImportStatus(
        `${prefix} (${effectiveSubj} · ${importClassIds.join(', ') || 'Semua Kelas'}): ${parsed.length} soal terdeteksi (${pgCount} Pilihan Ganda, ${otherCount} tipe lainnya).`
      );
    }
  };

  const handleJsonFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportStatus('');
    setImportError('');
    setJsonFileName(file.name);
    try {
      const text = await file.text();
      setJsonText(text);
      processJsonImportText(text, file.name);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Format JSON tidak valid.');
    }
  };

  const handleParseJsonText = () => {
    setImportStatus('');
    setImportError('');
    try {
      processJsonImportText(jsonText);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Format JSON tidak valid.');
    }
  };

  const buildJsonTemplateString = () => {
    const sampleSubject =
      resolvedImportSubject ||
      (assignedSubjectNames.length === 1 ? assignedSubjectNames[0] : 'Matematika');
    const templateObj = {
      subject: sampleSubject,
      category: questionCategory,
      questions: [
        {
          type: 'pg',
          topic: 'Aljabar',
          difficulty: 'sedang',
          prompt: 'Hasil dari 3 x 4 adalah?',
          formulaNote: 'a × b = c (opsional)',
          options: ['10', '11', '12', '14'],
          correctAnswer: 'C',
          points: 10,
          explanation: '3 dikalikan 4 sama dengan 12.',
        },
        {
          type: 'benar_salah',
          topic: 'Konsep Dasar',
          difficulty: 'mudah',
          prompt: 'Air mendidih pada suhu 100 derajat Celcius pada tekanan 1 atm.',
          correctAnswer: 'Benar',
          points: 10,
        },
        {
          type: 'isian',
          topic: 'Pengetahuan Umum',
          difficulty: 'mudah',
          prompt: 'Ibu kota negara Indonesia adalah ...',
          correctAnswer: 'Jakarta|DKI Jakarta',
          points: 10,
        },
        {
          type: 'esai',
          topic: 'Uraian',
          difficulty: 'sulit',
          prompt: 'Jelaskan secara singkat proses fotosintesis pada tumbuhan!',
          explanation:
            'Menyebutkan cahaya matahari, klorofil, air, CO2, serta hasil glukosa dan oksigen.',
          points: 20,
        },
      ],
    };
    return JSON.stringify(templateObj, null, 2);
  };

  const handleDownloadSampleJson = () => {
    const jsonContent = buildJsonTemplateString();
    const blob = new Blob([jsonContent], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
      questionCategory === 'remedial' ? 'Template_Soal_Remedial.json' : 'Template_Soal_Ujian.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFillSampleJson = () => {
    setImportError('');
    setImportStatus('');
    setJsonFileName('');
    const jsonContent = buildJsonTemplateString();
    setJsonText(jsonContent);
    try {
      processJsonImportText(jsonContent);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal memuat template JSON.');
    }
  };

  const handleAnalyzeWithAi = async () => {
    if (!ensureImportTargetSelected()) return;
    if (!aiRawText.trim()) {
      setImportError('Tempel (paste) teks kumpulan soal terlebih dahulu sebelum analisis AI.');
      return;
    }
    setIsAnalyzingAi(true);
    setImportStatus('');
    setImportError('');
    try {
      const targetSubject = resolvedImportSubject;
      const res = await fetch('/api/exam/analyze-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: aiRawText,
          subject: targetSubject,
        }),
      });
      const data = (await res.json()) as { questions?: unknown[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menganalisis soal menggunakan AI.');
      }
      const normalized = normalizeRawQuestionList(
        Array.isArray(data.questions) ? data.questions : [],
        targetSubject,
        currentUserName
      ).map((q) => ({
        ...q,
        subject: targetSubject,
        questionCategory,
        targetClassIds: [...importClassIds],
      }));
      if (normalized.length === 0) {
        throw new Error('AI tidak menemukan butir soal yang dapat diparse dari teks yang ditempel.');
      }
      setImportPreview(normalized);
      const pgCount = normalized.filter((q) => q.type === 'pg').length;
      const otherCount = normalized.length - pgCount;
      setImportStatus(
        `Analisis AI selesai (${targetSubject} · ${importClassIds.join(', ') || 'Semua Kelas'}): ${normalized.length} soal (${pgCount} PG, ${otherCount} lainnya). Silakan periksa atau edit langsung di preview sebelum menyimpan.`
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Terjadi kendala saat menghubungi layanan analisis soal AI.'
      );
    } finally {
      setIsAnalyzingAi(false);
    }
  };

  const updatePreviewItem = (idx: number, patch: Partial<ExamQuestion>) => {
    const targetSubject = resolvedImportSubject;
    setImportPreview((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              ...patch,
              subject: targetSubject,
              questionCategory,
              targetClassIds: [...importClassIds],
            }
          : item
      )
    );
  };

  const removePreviewItem = (idx: number) => {
    setImportPreview((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCommitImport = async () => {
    setImportError('');
    if (!ensureImportTargetSelected()) return;
    const targetSubject = resolvedImportSubject.trim();
    if (importPreview.length === 0 || !targetSubject) return;
    setIsImporting(true);
    try {
      const synced = importPreview.map((q) => ({
        ...q,
        subject: targetSubject,
        questionCategory,
        targetClassIds: [...importClassIds],
      }));
      const syncExamIds = autoSyncToExams
        ? selectedSyncExamIds.length > 0
          ? selectedSyncExamIds
          : undefined
        : [];
      await onBatchSaveQuestions(synced, syncExamIds);
      const syncedExamCount =
        autoSyncToExams && selectedSyncExamIds.length > 0
          ? syncCandidateExams.filter((ex) => selectedSyncExamIds.includes(ex.id)).length
          : 0;
      setFilterSubject(targetSubject);
      const bankLabel = questionCategory === 'remedial' ? 'Ujian Remedial' : 'Ujian';
      const classLabel =
        importClassIds.length > 0 ? ` (${importClassIds.join(', ')})` : '';
      setImportSuccessBanner(
        syncedExamCount > 0
          ? `${synced.length} soal ${bankLabel} berhasil diimport ke "${targetSubject}"${classLabel} dan tersinkron otomatis ke ${syncedExamCount} paket ${bankLabel} terkait.`
          : `${synced.length} soal ${bankLabel} berhasil diimport dan tersinkron ke bank soal "${targetSubject}"${classLabel}.`
      );
      setImportPreview([]);
      setWordText('');
      setJsonText('');
      setJsonFileName('');
      setAiRawText('');
      setIsImportOpen(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Gagal menyimpan soal hasil import ke database.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      await onDeleteQuestion(id);
    }
    setSelectedIds(new Set());
  };

  const cardBg = isDark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputCls = isDark
    ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400';

  return (
    <div className="space-y-4">
      {importSuccessBanner && (
        <div className="p-3.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importSuccessBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportSuccessBanner('')}
            className="p-1 rounded-lg hover:bg-emerald-500/20 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className={`p-4 rounded-2xl border shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari teks soal, mapel, atau topik..."
              className={`w-full pl-9 pr-3 py-2 border rounded-xl text-xs font-medium ${inputCls}`}
            />
          </div>

          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className={`px-3 py-2 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="all">
              {isSuperAdmin
                ? `Semua Mapel (${visibleQuestions.length})`
                : `Semua Mapel Saya (${visibleQuestions.length})`}
            </option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {allKnownClasses.length > 0 && (
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className={`px-3 py-2 border rounded-xl text-xs font-semibold ${inputCls}`}
            >
              <option value="all">Semua Kelas</option>
              {allKnownClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className={`px-3 py-2 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="all">Semua Tipe Soal</option>
            <option value="pg">Pilihan Ganda</option>
            <option value="benar_salah">Benar / Salah</option>
            <option value="isian">Isian Singkat</option>
            <option value="esai">Esai / Uraian</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Terpilih ({selectedIds.size})</span>
            </button>
          )}
          <button
            type="button"
            disabled={filteredQuestions.length === 0}
            onClick={() =>
              openPreviewSuite(
                filteredQuestions,
                0,
                `Preview Soal Mapel: ${filterSubject === 'all' ? 'Semua Mapel' : filterSubject}`,
                `${filteredQuestions.length} butir soal bank soal tampil`
              )
            }
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer ${
              isDark
                ? 'border-sky-500/40 bg-sky-950/50 text-sky-300 hover:bg-sky-900/50'
                : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Soal Mapel ({filteredQuestions.length})</span>
          </button>
          <button
            type="button"
            disabled={!canManageQuestions}
            onClick={() => {
              const targetSubj =
                filterSubject !== 'all' &&
                assignedSubjectNameSet.has(normalizeSubjectName(filterSubject))
                  ? assignedSubjects.find(
                      (s) => normalizeSubjectName(s.name) === normalizeSubjectName(filterSubject)
                    )?.name || ''
                  : '';
              const validForTarget = targetSubj ? getClassChoicesForSubject(targetSubj) : [];
              const initialImportClasses =
                filterClass !== 'all' && validForTarget.includes(filterClass)
                  ? [filterClass]
                  : [];
              setImportSubject(targetSubj);
              setImportClassIds(initialImportClasses);
              setAutoSyncToExams(true);
              setSelectedSyncExamIds(
                targetSubj
                  ? computeMatchingSyncExams(targetSubj, initialImportClasses).map((ex) => ex.id)
                  : []
              );
              setImportPreview([]);
              setImportStatus('');
              setImportError('');
              setJsonFileName('');
              setIsImportOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer ${
              isDark
                ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/50'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Excel / JSON / AI</span>
          </button>
          <button
            type="button"
            disabled={!canManageQuestions}
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>
              {questionCategory === 'remedial' ? 'Tambah Soal Remedial' : 'Tambah Soal Ujian'}
            </span>
          </button>
        </div>
      </div>

      {!canManageQuestions && (
        <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-500 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {isSuperAdmin
              ? 'Belum ada Mata Pelajaran terdaftar. Tambahkan Mata Pelajaran di Pengaturan Mapel di atas agar soal wajib sinkron dengan mata pelajaran.'
              : 'Anda belum memiliki mata pelajaran yang ditugaskan oleh Super Admin, sehingga tombol tambah & import soal dinonaktifkan.'}
          </span>
        </div>
      )}

      {/* Panel Mata Pelajaran yang Diujiankan — Preview Paket Soal Ujian */}
      {(testedSubjectExams.length > 0 || (filterSubject !== 'all' && exams.length > 0)) && (
        <div className={`p-4 rounded-2xl border shadow-xs space-y-3 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-sky-500" />
                <span>
                  Mata Pelajaran yang Diujiankan ({testedSubjectExams.length} Paket Ujian)
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Tinjau seluruh butir soal yang terpasang pada jadwal ujian aktif maupun draft sebelum dikerjakan siswa.
              </p>
            </div>
            {filterSubject !== 'all' && (
              <button
                type="button"
                onClick={() => setFilterSubject('all')}
                className="text-[11px] font-bold text-sky-500 hover:underline cursor-pointer"
              >
                Tampilkan Semua Mapel
              </button>
            )}
          </div>

          {testedSubjectExams.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-slate-500/30 text-center text-xs text-slate-400">
              Belum ada jadwal ujian yang terdaftar untuk mata pelajaran &ldquo;{filterSubject}&rdquo;.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {testedSubjectExams.map(({ exam: ex, resolvedQuestions, totalPoints }) => {
                const isFilteredToThis =
                  filterSubject !== 'all' &&
                  normalizeSubjectName(filterSubject) === normalizeSubjectName(ex.subject);
                const statusCls =
                  ex.status === 'aktif'
                    ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                    : ex.status === 'selesai'
                    ? 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                    : 'bg-amber-500/15 text-amber-500 border-amber-500/30';
                return (
                  <div
                    key={ex.id}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                      isDark ? 'bg-slate-900/60 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-600 border border-emerald-500/30 text-[10px] font-extrabold">
                          {ex.subject}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase ${statusCls}`}
                        >
                          {ex.status}
                        </span>
                      </div>
                      <h4 className="text-xs font-extrabold leading-snug">{ex.title}</h4>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <ListChecks className="w-3.5 h-3.5 text-sky-500" />
                          {resolvedQuestions.length} Soal ({totalPoints} poin)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-500" />
                          {ex.durationMinutes} mnt
                        </span>
                      </div>
                      {ex.targetClassIds.length > 0 && (
                        <p className="text-[10px] text-slate-400 truncate">
                          Kelas: {ex.targetClassIds.join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={resolvedQuestions.length === 0}
                        onClick={() =>
                          openPreviewSuite(
                            resolvedQuestions,
                            0,
                            `Preview Soal Ujian: ${ex.title}`,
                            `${ex.subject} · ${resolvedQuestions.length} Soal · ${ex.durationMinutes} menit`,
                            ex
                          )
                        }
                        title={
                          resolvedQuestions.length === 0
                            ? 'Belum ada butir soal terpasang pada ujian ini'
                            : 'Preview semua soal pada ujian ini'
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview Soal ({resolvedQuestions.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterSubject(isFilteredToThis ? 'all' : ex.subject)}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                          isFilteredToThis
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : isDark
                            ? 'border-slate-700 text-slate-300 hover:border-emerald-500'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-500'
                        }`}
                        title="Filter daftar bank soal di bawah ke mapel ini"
                      >
                        {isFilteredToThis ? 'Semua Mapel' : 'Filter Bank'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Question Cards List */}
      {filteredQuestions.length === 0 ? (
        <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardBg}`}>
          <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm font-bold">Bank Soal Masih Kosong / Tidak Ditemukan</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {canManageQuestions
              ? 'Tambahkan soal PG, Benar/Salah, Isian Singkat, atau Esai secara manual atau import langsung dari Excel / Word (.docx).'
              : 'Belum ada soal pada mata pelajaran yang Anda ampu.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredQuestions.map((q, index) => {
            const checked = selectedIds.has(q.id);
            return (
              <div
                key={q.id}
                className={`p-4 rounded-2xl border transition ${cardBg} ${
                  checked ? 'ring-2 ring-emerald-500' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(q.id)) next.delete(q.id);
                          else next.add(q.id);
                          return next;
                        });
                      }}
                      className="mt-1 rounded border-slate-300 text-emerald-600 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white">
                          #{index + 1}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border ${
                            getQuestionCategory(q) === 'remedial'
                              ? 'bg-rose-500/15 text-rose-600 border-rose-500/30'
                              : 'bg-sky-500/15 text-sky-600 border-sky-500/30'
                          }`}
                        >
                          {getQuestionCategory(q) === 'remedial' ? 'Soal Remedial' : 'Soal Ujian'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-600 border border-emerald-500/30">
                          {q.subject}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 border border-indigo-500/30">
                          {q.targetClassIds && q.targetClassIds.length > 0
                            ? `Kelas: ${q.targetClassIds.join(', ')}`
                            : 'Semua Kelas Mapel'}
                        </span>
                        {q.topic && (
                          <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-500">
                            {q.topic}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600">
                          {TYPE_LABELS[q.type]}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-500">
                          Bobot: {q.points}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-400 uppercase">
                          {q.difficulty}
                        </span>
                      </div>

                      <p className="text-sm font-medium whitespace-pre-line leading-relaxed">
                        {q.prompt}
                      </p>

                      {q.formulaNote && (
                        <div
                          className={`px-3 py-2 rounded-xl font-mono text-xs border ${
                            isDark
                              ? 'bg-slate-900 border-slate-700 text-amber-300'
                              : 'bg-amber-50 border-amber-200 text-amber-950'
                          }`}
                        >
                          Rumus: {q.formulaNote}
                        </div>
                      )}

                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt="Lampiran Soal"
                          className="max-h-40 rounded-xl border border-slate-200 object-contain bg-white"
                        />
                      )}

                      {q.type === 'pg' && q.options && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {q.options.map((opt, idx) => {
                            const letter = OPTION_LETTERS[idx] || String(idx + 1);
                            const isKey = (q.correctAnswer || '').toUpperCase() === letter;
                            return (
                              <div
                                key={letter}
                                className={`px-3 py-1.5 rounded-xl text-xs border flex items-center gap-2 ${
                                  isKey
                                    ? 'bg-emerald-600/15 border-emerald-500 font-bold text-emerald-500'
                                    : isDark
                                    ? 'bg-slate-900/60 border-slate-700 text-slate-300'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                <span className="font-mono font-extrabold">{letter}.</span>
                                <span className="truncate">{opt}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(q.type === 'benar_salah' || q.type === 'isian') && q.correctAnswer && (
                        <p className="text-xs font-bold text-emerald-500">
                          Kunci Jawaban: <span className="font-mono">{q.correctAnswer}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        openPreviewSuite(
                          filteredQuestions,
                          index,
                          `Preview Soal — ${q.subject}`,
                          `Bank Soal (${filteredQuestions.length} butir tampil)`
                        )
                      }
                      className="p-2 rounded-xl hover:bg-sky-500/15 text-slate-400 hover:text-sky-500 cursor-pointer"
                      title="Preview Tampilan Soal"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(q)}
                      className="p-2 rounded-xl hover:bg-slate-500/15 text-slate-400 hover:text-emerald-500 cursor-pointer"
                      title="Edit Soal"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(q.id)}
                      className="p-2 rounded-xl hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Hapus Soal"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Preview Soal (Satu Per Satu & Semua Sekaligus) */}
      {previewSuite && previewSuite.questions.length > 0 && (() => {
        const activeIdx = Math.min(previewIndex, previewSuite.questions.length - 1);
        const activeQ = previewSuite.questions[activeIdx];
        const totalQ = previewSuite.questions.length;

        const renderQuestionPreviewCard = (qItem: ExamQuestion, num: number) => (
          <div
            key={qItem.id}
            className={`space-y-4 ${
              previewViewMode === 'all'
                ? `p-4 rounded-2xl border ${
                    isDark ? 'bg-slate-900/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`
                : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-3 py-1 rounded-xl bg-emerald-700 text-white text-xs font-black">
                  Soal #{num}
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-sky-500/15 text-sky-500 text-[11px] font-bold">
                  {TYPE_LABELS[qItem.type]}
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-purple-500/15 text-purple-500 text-[11px] font-bold">
                  {qItem.points} Poin
                </span>
                {qItem.topic && (
                  <span className="px-2.5 py-1 rounded-xl bg-blue-500/15 text-blue-500 text-[11px] font-bold">
                    {qItem.topic}
                  </span>
                )}
              </div>
              {previewViewMode === 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSuite(null);
                    openEditModal(qItem);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/10 text-[11px] font-bold cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              )}
            </div>

            <p className="text-sm sm:text-base font-semibold whitespace-pre-line leading-relaxed">
              {qItem.prompt}
            </p>

            {qItem.formulaNote && (
              <div
                className={`p-3 rounded-xl border font-mono text-sm ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-amber-300'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                {qItem.formulaNote}
              </div>
            )}

            {qItem.imageUrl && (
              <img
                src={qItem.imageUrl}
                alt={`Gambar Soal ${num}`}
                className="max-h-64 rounded-xl border border-slate-300 object-contain bg-white mx-auto"
              />
            )}

            {qItem.type === 'pg' && qItem.options && (
              <div className="space-y-2">
                {qItem.options.map((opt, idx) => {
                  const letter = OPTION_LETTERS[idx] || String(idx + 1);
                  const isKey =
                    previewShowKey && (qItem.correctAnswer || '').toUpperCase() === letter;
                  return (
                    <div
                      key={letter}
                      className={`p-3 rounded-2xl border-2 flex items-start gap-3 text-sm ${
                        isKey
                          ? 'bg-emerald-600/15 border-emerald-500 font-bold'
                          : 'border-slate-500/20'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-black text-xs shrink-0 ${
                          isKey ? 'bg-emerald-600 text-white' : 'bg-slate-500/20'
                        }`}
                      >
                        {letter}
                      </span>
                      <span>{opt}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {qItem.type === 'benar_salah' && (
              <div className="grid grid-cols-2 gap-3">
                {['Benar', 'Salah'].map((choice) => {
                  const isKey = previewShowKey && qItem.correctAnswer === choice;
                  return (
                    <div
                      key={choice}
                      className={`py-3 rounded-2xl border-2 text-center text-sm font-extrabold ${
                        isKey
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-500/25'
                      }`}
                    >
                      {choice}
                    </div>
                  );
                })}
              </div>
            )}

            {qItem.type === 'isian' && (
              <div className="p-3 rounded-xl border border-slate-500/25 text-xs space-y-1">
                <span className="text-slate-400 block font-bold">Kolom Input Jawaban Siswa</span>
                {previewShowKey && (
                  <p className="font-mono font-bold text-emerald-500">
                    Kunci Jawaban: {qItem.correctAnswer || '-'}
                  </p>
                )}
              </div>
            )}

            {qItem.type === 'esai' && (
              <div className="p-3 rounded-xl border border-slate-500/25 text-xs space-y-1">
                <span className="text-slate-400 block font-bold">Area Jawaban Uraian Siswa</span>
                {previewShowKey && qItem.explanation && (
                  <p className="text-emerald-500 font-semibold">
                    Pedoman / Rubrik: {qItem.explanation}
                  </p>
                )}
              </div>
            )}

            {previewShowKey && qItem.explanation && qItem.type !== 'esai' && (
              <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-500 font-medium">
                <span className="font-extrabold">Pembahasan:</span> {qItem.explanation}
              </div>
            )}
          </div>
        );

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
            <div
              className={`w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${cardBg}`}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-500/20">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold flex items-center gap-2">
                    <Eye className="w-4 h-4 text-sky-500 shrink-0" />
                    <span className="truncate">{previewSuite.title}</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{previewSuite.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewSuite(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mode Switch & Key Toggle */}
              <div className="px-5 py-3 border-b border-slate-500/15 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-slate-500/25 p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setPreviewViewMode('single')}
                    className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                      previewViewMode === 'single'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Satu Per Satu (Simulasi Siswa)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewMode('all')}
                    className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                      previewViewMode === 'all'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Lihat Semua Soal ({totalQ})
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewShowKey}
                    onChange={(e) => setPreviewShowKey(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Tampilkan Kunci & Rubrik</span>
                </label>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {previewViewMode === 'single' ? (
                  <>
                    {totalQ > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {previewSuite.questions.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPreviewIndex(idx)}
                            className={`w-8 h-8 rounded-lg text-xs font-extrabold border transition cursor-pointer ${
                              idx === activeIdx
                                ? 'bg-sky-600 border-sky-600 text-white shadow-xs'
                                : isDark
                                ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-sky-500'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-500'
                            }`}
                          >
                            {idx + 1}
                          </button>
                        ))}
                      </div>
                    )}
                    {renderQuestionPreviewCard(activeQ, activeIdx + 1)}
                  </>
                ) : (
                  <div className="space-y-4">
                    {previewSuite.questions.map((qItem, idx) =>
                      renderQuestionPreviewCard(qItem, idx + 1)
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-t border-slate-500/20 text-xs">
                {previewViewMode === 'single' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={activeIdx === 0}
                      onClick={() => setPreviewIndex((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-400/30 font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Sebelumnya</span>
                    </button>
                    <span className="text-[11px] font-bold text-slate-400 px-1">
                      {activeIdx + 1} / {totalQ}
                    </span>
                    <button
                      type="button"
                      disabled={activeIdx >= totalQ - 1}
                      onClick={() => setPreviewIndex((i) => Math.min(totalQ - 1, i + 1))}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-400/30 font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <span>Selanjutnya</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-bold text-slate-400">
                    Menampilkan seluruh {totalQ} butir soal
                  </span>
                )}

                <div className="flex items-center gap-2">
                  {previewViewMode === 'single' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewSuite(null);
                        openEditModal(activeQ);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                    >
                      Edit Soal Ini
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewSuite(null)}
                    className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Tambah / Edit Soal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border shadow-2xl p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-200/20 pb-3">
              <div>
                <h3 className="text-base font-extrabold">
                  {editingId
                    ? questionCategory === 'remedial'
                      ? 'Edit Butir Soal Remedial'
                      : 'Edit Butir Soal Ujian'
                    : questionCategory === 'remedial'
                    ? 'Tambah Soal Remedial Baru'
                    : 'Tambah Soal Ujian Baru'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Pilih Mata Pelajaran yang Anda ampu dan Kelas tujuan terlebih dahulu agar soal otomatis sinkron.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-600 text-[11px] font-bold flex items-start gap-2">
              <RefreshCw className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {editingId
                  ? 'Mode Edit Real-Time: Perubahan teks, kelas, opsi, kunci, maupun bobot soal langsung tampil & terhitung otomatis.'
                  : questionCategory === 'remedial'
                  ? 'Soal Remedial tersimpan khusus untuk Ujian Remedial dan otomatis masuk ke jadwal Ujian Remedial sesuai mapel & kelas yang dipilih.'
                  : 'Soal Ujian tersimpan khusus untuk Ujian Reguler dan otomatis masuk ke jadwal Ujian aktif/draft sesuai mapel & kelas yang dipilih.'}
              </span>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-emerald-600">
                    Langkah 1 (Wajib): Pilih Mata Pelajaran &amp; Kelas Tujuan *
                  </span>
                  {isFormTargetReady && (
                    <span className="text-[11px] font-bold text-emerald-600">
                      {formMatchingExams.length > 0
                        ? `Sinkron otomatis ke ${formMatchingExams.length} jadwal ${
                            questionCategory === 'remedial' ? 'Remedial' : 'Ujian'
                          }`
                        : `Siap disimpan ke Bank Soal ${
                            questionCategory === 'remedial' ? 'Remedial' : 'Ujian'
                          }`}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block font-bold mb-1">
                    Mata Pelajaran {isSuperAdmin ? '' : '(Khusus Mapel yang Diampu)'} *
                  </label>
                  <select
                    required
                    value={subject}
                    onChange={(e) => {
                      const nextSubj = e.target.value;
                      setSubject(nextSubj);
                      const validChoices = getClassChoicesForSubject(nextSubj);
                      const validSet = new Set(validChoices);
                      setSelectedClassIds((prev) => prev.filter((c) => validSet.has(c)));
                      setFormError('');
                    }}
                    className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                  >
                    <option value="">-- Wajib Pilih Mata Pelajaran --</option>
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="font-bold">
                      Kelas Tujuan * ({selectedClassIds.length} dipilih)
                    </label>
                    {subject && formClassChoices.length > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedClassIds(formClassChoices);
                            setFormError('');
                          }}
                          className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
                        >
                          Pilih Semua ({formClassChoices.length})
                        </button>
                        {selectedClassIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedClassIds([])}
                            className="text-[11px] font-bold text-slate-400 hover:underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!subject ? (
                    <p className="text-[11px] text-amber-600 font-semibold">
                      Pilih Mata Pelajaran terlebih dahulu untuk menampilkan daftar kelas yang diajar.
                    </p>
                  ) : formClassChoices.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Belum ada daftar kelas terdaftar; soal akan berlaku untuk semua kelas mapel ini.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {formClassChoices.map((cls) => {
                        const checked = selectedClassIds.includes(cls);
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => {
                              setFormError('');
                              setSelectedClassIds((prev) =>
                                prev.includes(cls)
                                  ? prev.filter((c) => c !== cls)
                                  : [...prev, cls]
                              );
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                              checked
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : 'border-slate-400/30 opacity-80 hover:opacity-100'
                            }`}
                          >
                            {cls}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500 font-bold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Tipe Soal *</label>
                  <select
                    value={type}
                    onChange={(e) => {
                      const nextT = e.target.value as ExamQuestionType;
                      setType(nextT);
                      if (nextT === 'pg') setCorrectAnswer('A');
                      else if (nextT === 'benar_salah') setCorrectAnswer('Benar');
                      else setCorrectAnswer('');
                    }}
                    className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                  >
                    <option value="pg">Pilihan Ganda</option>
                    <option value="benar_salah">Benar / Salah</option>
                    <option value="isian">Isian Singkat</option>
                    <option value="esai">Esai / Uraian</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Kesulitan</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as ExamDifficulty)}
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  >
                    <option value="mudah">Mudah</option>
                    <option value="sedang">Sedang</option>
                    <option value="sulit">Sulit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Bobot Poin</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value))}
                    className={`w-full px-3 py-2 border rounded-xl font-mono ${inputCls}`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Topik / Kompetensi Dasar (Opsional)</label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Contoh: Persamaan Kuadrat / Hukum Newton"
                  className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="font-bold">Pertanyaan / Narasi Soal *</label>
                  <div className="flex flex-wrap gap-1">
                    {MATH_SYMBOLS.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setPrompt((prev) => prev + sym)}
                        className="px-1.5 py-0.5 rounded border border-slate-300/40 hover:bg-emerald-500/20 font-mono text-[11px] cursor-pointer"
                        title={`Sisipkan ${sym}`}
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  required
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Tulis pertanyaan ujian di sini..."
                  className={`w-full px-3 py-2 border rounded-xl leading-relaxed ${inputCls}`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Baris Rumus / Persamaan (Opsional)</label>
                  <input
                    type="text"
                    value={formulaNote}
                    onChange={(e) => setFormulaNote(e.target.value)}
                    placeholder="Contoh: E = m·c² atau ∫ f(x) dx"
                    className={`w-full px-3 py-2 border rounded-xl font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Gambar Soal (Upload / URL)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="https://... atau upload ->"
                      className={`flex-1 px-3 py-2 border rounded-xl ${inputCls}`}
                    />
                    <label className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer shrink-0">
                      Pilih
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {imageUrl && (
                <div className="flex items-center gap-3 p-2 rounded-xl border border-slate-300/30">
                  <img
                    src={imageUrl}
                    alt="Preview"
                    className="h-20 rounded-lg object-contain bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setImageUrl('')}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-bold cursor-pointer"
                  >
                    Hapus Gambar
                  </button>
                </div>
              )}

              {/* Answer section */}
              {type === 'pg' && (
                <div className="space-y-2 p-3 rounded-xl border border-slate-300/30">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">Pilihan Jawaban &amp; Kunci Benar</span>
                    {options.length < 5 && (
                      <button
                        type="button"
                        onClick={() => setOptions((prev) => [...prev, ''])}
                        className="text-emerald-500 font-bold hover:underline cursor-pointer"
                      >
                        + Tambah Opsi E
                      </button>
                    )}
                  </div>
                  {options.map((opt, idx) => {
                    const letter = OPTION_LETTERS[idx];
                    return (
                      <div key={letter} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="pg_key"
                          checked={correctAnswer.toUpperCase() === letter}
                          onChange={() => setCorrectAnswer(letter)}
                          className="cursor-pointer"
                          title={`Jadikan ${letter} sebagai kunci`}
                        />
                        <span className="w-5 font-mono font-extrabold">{letter}.</span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => {
                            const next = [...options];
                            next[idx] = e.target.value;
                            setOptions(next);
                          }}
                          placeholder={`Isi pilihan ${letter}...`}
                          className={`flex-1 px-3 py-1.5 border rounded-xl ${inputCls}`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {type === 'benar_salah' && (
                <div className="p-3 rounded-xl border border-slate-300/30 flex items-center gap-4">
                  <span className="font-bold">Kunci Jawaban:</span>
                  {['Benar', 'Salah'].map((choice) => (
                    <label key={choice} className="inline-flex items-center gap-1.5 cursor-pointer font-bold">
                      <input
                        type="radio"
                        name="bs_key"
                        checked={correctAnswer === choice}
                        onChange={() => setCorrectAnswer(choice)}
                      />
                      <span>{choice}</span>
                    </label>
                  ))}
                </div>
              )}

              {type === 'isian' && (
                <div>
                  <label className="block font-bold mb-1">
                    Kunci Jawaban Singkat (pisahkan variasi jawaban dengan tanda | )
                  </label>
                  <input
                    type="text"
                    value={correctAnswer}
                    onChange={(e) => setCorrectAnswer(e.target.value)}
                    placeholder="Contoh: Soekarno|Ir. Soekarno"
                    className={`w-full px-3 py-2 border rounded-xl font-mono ${inputCls}`}
                  />
                </div>
              )}

              {type === 'esai' && (
                <div>
                  <label className="block font-bold mb-1">
                    Pedoman Penskoran / Rubrik Esai (Untuk Guru)
                  </label>
                  <textarea
                    rows={2}
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder="Kriteria penilaian manual esai..."
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300/40 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !isFormTargetReady || !prompt.trim()}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import Excel / Word / JSON / Paste Analisis AI */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border shadow-2xl p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-200/20 pb-3">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <span>
                    {questionCategory === 'remedial'
                      ? 'Import Soal Remedial (Excel, Word, JSON & Analisis AI)'
                      : 'Import Soal Ujian (Excel, Word, JSON & Analisis AI)'}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Wajib pilih Mata Pelajaran dan Kelas tujuan terlebih dahulu sebelum upload atau proses soal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-3">
              <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-extrabold flex items-center gap-1.5 text-emerald-600">
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      Langkah 1 (Wajib): Pilih Mata Pelajaran &amp; Kelas Tujuan{' '}
                      {isSuperAdmin ? '' : '(Sesuai Mapel Ampu)'} *
                    </span>
                  </label>
                  {resolvedImportSubjectObj && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-600 font-mono text-[10px] font-extrabold">
                      {resolvedImportSubjectObj.code} · {questionCategory === 'remedial' ? 'Remedial' : 'Ujian'}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block font-bold mb-1">Mata Pelajaran Tujuan *</label>
                  <select
                    required
                    value={resolvedImportSubject}
                    onChange={(e) => handleChangeImportSubject(e.target.value)}
                    className={`w-full px-3 py-2 border rounded-xl font-bold ${inputCls}`}
                  >
                    <option value="">-- Wajib Pilih Mata Pelajaran Terlebih Dahulu --</option>
                    {assignedSubjects.map((s) => (
                      <option key={s.id} value={s.name}>
                        [{s.code}] {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="font-bold">
                      Kelas Tujuan Sinkronisasi * ({importClassIds.length} dipilih)
                    </label>
                    {resolvedImportSubject && importClassChoices.length > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdateImportClasses(importClassChoices)}
                          className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
                        >
                          Pilih Semua ({importClassChoices.length})
                        </button>
                        {importClassIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleUpdateImportClasses([])}
                            className="text-[11px] font-bold text-slate-400 hover:underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!resolvedImportSubject ? (
                    <p className="text-[11px] text-amber-600 font-semibold">
                      Pilih Mata Pelajaran terlebih dahulu agar daftar kelas muncul dan sinkron otomatis.
                    </p>
                  ) : importClassChoices.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Belum ada daftar kelas terdaftar; soal akan disinkronkan ke seluruh kelas mapel ini.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {importClassChoices.map((cls) => {
                        const checked = importClassIds.includes(cls);
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() =>
                              handleUpdateImportClasses(
                                checked
                                  ? importClassIds.filter((c) => c !== cls)
                                  : [...importClassIds, cls]
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                              checked
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : 'border-slate-400/30 opacity-80 hover:opacity-100'
                            }`}
                          >
                            {cls}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {isImportTargetReady && syncCandidateExams.length > 0 ? (
                  <div className="pt-2 border-t border-emerald-500/20 space-y-2">
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoSyncToExams}
                        onChange={(e) => setAutoSyncToExams(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>
                        Sinkronkan otomatis soal hasil import ke jadwal{' '}
                        {questionCategory === 'remedial' ? 'Ujian Remedial' : 'Ujian'} mapel &ldquo;
                        {resolvedImportSubject}&rdquo;
                      </span>
                    </label>
                    {autoSyncToExams && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {syncCandidateExams.map((ex) => {
                          const checked = selectedSyncExamIds.includes(ex.id);
                          return (
                            <label
                              key={ex.id}
                              className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-[11px] cursor-pointer ${
                                checked
                                  ? 'border-emerald-500 bg-emerald-500/10 font-bold'
                                  : 'border-slate-500/25 opacity-75'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedSyncExamIds((prev) =>
                                      prev.includes(ex.id)
                                        ? prev.filter((id) => id !== ex.id)
                                        : [...prev, ex.id]
                                    )
                                  }
                                  className="rounded text-emerald-600 shrink-0"
                                />
                                <span className="truncate">{ex.title}</span>
                              </div>
                              <span className="font-mono text-[10px] text-emerald-600 shrink-0">
                                {ex.questionIds.length}
                                {importPreview.length > 0 ? ` → +${importPreview.length}` : ' soal'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : isImportTargetReady ? (
                  <p className="text-[11px] text-slate-400 pt-1 border-t border-emerald-500/15">
                    Soal akan tersimpan ke Bank Soal {questionCategory === 'remedial' ? 'Remedial' : 'Ujian'}{' '}
                    mapel &ldquo;{resolvedImportSubject}&rdquo; ({importClassIds.join(', ') || 'Semua Kelas'})
                    dan otomatis ikut saat jadwal {questionCategory === 'remedial' ? 'remedial' : 'ujian'} dibuat.
                  </p>
                ) : null}
              </div>

              {!isImportTargetReady && (
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-600 font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Pilih Mata Pelajaran dan minimal 1 Kelas di Langkah 1 di atas terlebih dahulu sebelum mengunggah atau menganalisis soal.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  {
                    id: 'excel' as const,
                    label: 'Template Excel',
                    icon: <FileSpreadsheet className="w-4 h-4" />,
                  },
                  {
                    id: 'word' as const,
                    label: 'Word (.docx)',
                    icon: <FileText className="w-4 h-4" />,
                  },
                  {
                    id: 'json' as const,
                    label: 'Import JSON',
                    icon: <FileJson className="w-4 h-4" />,
                  },
                  {
                    id: 'ai' as const,
                    label: 'Paste & Analisis AI',
                    icon: <Wand2 className="w-4 h-4" />,
                  },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setImportMode(m.id);
                      setImportStatus('');
                      setImportError('');
                    }}
                    className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                      importMode === m.id
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'border-slate-300/40 opacity-80 hover:opacity-100'
                    }`}
                  >
                    {m.icon}
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>

              {importMode === 'excel' && (
                <div className="space-y-3 p-4 rounded-xl border border-dashed border-emerald-500/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      1. Unduh template Excel standar jika belum punya format:
                    </span>
                    <button
                      type="button"
                      onClick={() => ExportService.downloadExamQuestionTemplate()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Template Excel</span>
                    </button>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1.5">
                      2. Pilih file Excel (.xlsx / .csv) berisi soal:
                    </label>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleExcelFileChange}
                      className="block w-full text-xs cursor-pointer"
                    />
                  </div>
                </div>
              )}

              {importMode === 'word' && (
                <div className="space-y-3 p-4 rounded-xl border border-dashed border-emerald-500/40">
                  <div>
                    <label className="block font-semibold mb-1.5">
                      Pilih file Microsoft Word (.docx / .txt):
                    </label>
                    <input
                      type="file"
                      accept=".docx,.txt"
                      onChange={handleWordFileChange}
                      className="block w-full text-xs cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      Atau tempel (Paste) teks soal terformat nomor 1., A-D, Kunci:
                    </label>
                    <textarea
                      rows={5}
                      value={wordText}
                      onChange={(e) => setWordText(e.target.value)}
                      placeholder={`1. Berapa hasil dari 5² - 9?\nA. 14\nB. 16\nC. 18\nD. 20\nKunci: B\nBobot: 10`}
                      className={`w-full px-3 py-2 border rounded-xl font-mono text-[11px] ${inputCls}`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!wordText.trim()}
                    onClick={handleParseWordText}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>Proses Teks Soal</span>
                  </button>
                </div>
              )}

              {importMode === 'json' && (
                <div className="space-y-3 p-4 rounded-xl border border-dashed border-emerald-500/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      1. Unduh template JSON standar dahulu agar format soal sesuai:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleFillSampleJson}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold cursor-pointer ${
                          isDark
                            ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/50'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Isi Contoh ke Kotak</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSampleJson}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh Template JSON</span>
                      </button>
                    </div>
                  </div>

                  <div
                    className={`p-3 rounded-xl border text-[11px] space-y-1 ${
                      isDark
                        ? 'bg-slate-900/70 border-slate-700 text-slate-300'
                        : 'bg-amber-50/70 border-amber-200 text-slate-700'
                    }`}
                  >
                    <p className="font-extrabold text-amber-700 dark:text-amber-400">
                      Panduan Field Template JSON:
                    </p>
                    <p>
                      <span className="font-mono font-bold">type</span>:{' '}
                      <span className="font-mono">&quot;pg&quot;</span>,{' '}
                      <span className="font-mono">&quot;benar_salah&quot;</span>,{' '}
                      <span className="font-mono">&quot;isian&quot;</span>, atau{' '}
                      <span className="font-mono">&quot;esai&quot;</span> ·{' '}
                      <span className="font-mono font-bold">prompt</span>: teks pertanyaan (wajib) ·{' '}
                      <span className="font-mono font-bold">options</span>: array opsi{' '}
                      <span className="font-mono">[&quot;...&quot;, ...]</span> atau objek{' '}
                      <span className="font-mono">{'{ "A": "...", "B": "..." }'}</span>
                    </p>
                    <p>
                      <span className="font-mono font-bold">correctAnswer</span>: huruf{' '}
                      <span className="font-mono">&quot;A&quot;-&quot;E&quot;</span> (PG),{' '}
                      <span className="font-mono">&quot;Benar&quot;/&quot;Salah&quot;</span>, atau variasi isian{' '}
                      <span className="font-mono">&quot;jawaban1|jawaban2&quot;</span> ·{' '}
                      <span className="font-mono font-bold">points</span>: bobot poin (angka). Mapel &amp; kelas tujuan mengikuti pilihan Anda pada Langkah 1 di atas.
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1.5">
                      2. Pilih file JSON (.json) dari perangkat — Otomatis scan Pilihan Ganda, Benar/Salah, Isian &amp; Esai:
                    </label>
                    <label
                      className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition hover:border-emerald-500 ${
                        isDark
                          ? 'bg-slate-900/70 border-slate-700 text-slate-200'
                          : 'bg-slate-50 border-slate-300 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileJson className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="font-bold truncate">
                          {jsonFileName ? `File dipilih: ${jsonFileName}` : 'Klik di sini untuk memilih file .json dari perangkat'}
                        </span>
                      </div>
                      <span className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-bold shrink-0">
                        Pilih File JSON
                      </span>
                      <input
                        type="file"
                        accept=".json,.JSON,application/json,text/json,text/plain"
                        onChange={handleJsonFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      3. Atau tempel (Paste) teks JSON soal langsung:
                    </label>
                    <textarea
                      rows={5}
                      value={jsonText}
                      onChange={(e) => setJsonText(e.target.value)}
                      placeholder={`{\n  "questions": [\n    {\n      "type": "pg",\n      "prompt": "Hasil dari 3 x 4 adalah?",\n      "options": ["10", "11", "12", "14"],\n      "correctAnswer": "C",\n      "points": 10\n    }\n  ]\n}`}
                      className={`w-full px-3 py-2 border rounded-xl font-mono text-[11px] ${inputCls}`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!jsonText.trim()}
                    onClick={handleParseJsonText}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold cursor-pointer"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    <span>Scan &amp; Validasi JSON</span>
                  </button>
                </div>
              )}

              {importMode === 'ai' && (
                <div className="space-y-3 p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5">
                  <div className="space-y-1">
                    <p className="font-extrabold text-emerald-600 flex items-center gap-1.5">
                      <Wand2 className="w-4 h-4" />
                      <span>Paste Kumpulan Soal Langsung — AI Deteksi Tipe, Opsi &amp; Kunci Otomatis</span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Tempel kumpulan soal dari PDF/Word/dokumen apa pun meski formatnya beragam. AI akan memisahkan soal PG, Benar/Salah, Isian Singkat, maupun Esai agar bisa Anda edit di preview sebelum disimpan.
                    </p>
                  </div>
                  <textarea
                    rows={7}
                    value={aiRawText}
                    onChange={(e) => setAiRawText(e.target.value)}
                    placeholder={`Tempel soal Anda di sini...\nContoh:\n1. Ibu kota provinsi Riau adalah... a. Medan b. Pekanbaru c. Padang d. Jambi (Jawaban: B)\n2. Benar atau Salah: Air mendidih pada suhu 100 derajat Celcius di tekanan 1 atm.\n3. Sebutkan 3 rukun iman dan jelaskan maknanya!`}
                    className={`w-full px-3 py-2.5 border rounded-xl font-sans text-xs leading-relaxed ${inputCls}`}
                  />
                  <button
                    type="button"
                    disabled={!isImportTargetReady || isAnalyzingAi || !aiRawText.trim()}
                    onClick={handleAnalyzeWithAi}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-extrabold cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{isAnalyzingAi ? 'AI Sedang Menganalisis Soal...' : 'Analisis & Ekstrak Soal dengan AI'}</span>
                  </button>
                </div>
              )}

              {importError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500 font-bold">
                  {importError}
                </div>
              )}

              {importStatus && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 font-bold">
                  {importStatus}
                </div>
              )}

              {/* Editable Import Preview Cards */}
              {importPreview.length > 0 && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm">
                      Preview Hasil Import ({importPreview.length} Soal) — Edit Langsung di Bawah Ini
                    </span>
                    <button
                      type="button"
                      onClick={() => setImportPreview([])}
                      className="text-rose-500 font-bold hover:underline cursor-pointer"
                    >
                      Bersihkan Preview
                    </button>
                  </div>

                  <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
                    {importPreview.map((q, idx) => (
                      <div
                        key={q.id}
                        className={`p-3.5 rounded-xl border space-y-2.5 ${
                          isDark ? 'bg-slate-900/70 border-slate-700' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-extrabold text-[11px]">
                              #{idx + 1}
                            </span>
                            <select
                              value={q.type}
                              onChange={(e) => {
                                const nextType = e.target.value as ExamQuestionType;
                                updatePreviewItem(idx, {
                                  type: nextType,
                                  options:
                                    nextType === 'pg'
                                      ? q.options && q.options.length >= 2
                                        ? q.options
                                        : ['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D']
                                      : nextType === 'benar_salah'
                                      ? ['Benar', 'Salah']
                                      : undefined,
                                  correctAnswer:
                                    nextType === 'pg'
                                      ? 'A'
                                      : nextType === 'benar_salah'
                                      ? 'Benar'
                                      : nextType === 'isian'
                                      ? q.correctAnswer || ''
                                      : undefined,
                                });
                              }}
                              className={`px-2 py-1 border rounded-lg font-bold text-[11px] ${inputCls}`}
                            >
                              <option value="pg">Pilihan Ganda</option>
                              <option value="benar_salah">Benar / Salah</option>
                              <option value="isian">Isian Singkat</option>
                              <option value="esai">Esai / Uraian</option>
                            </select>

                            <div className="inline-flex items-center gap-1">
                              <span className="text-[11px] text-slate-400 font-bold">Bobot:</span>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={q.points}
                                onChange={(e) =>
                                  updatePreviewItem(idx, {
                                    points: Math.max(1, Number(e.target.value) || 10),
                                  })
                                }
                                className={`w-16 px-2 py-1 border rounded-lg font-mono font-bold text-[11px] ${inputCls}`}
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => removePreviewItem(idx)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-bold text-[11px] cursor-pointer"
                            title="Hapus item ini dari preview"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          value={q.prompt}
                          onChange={(e) => updatePreviewItem(idx, { prompt: e.target.value })}
                          placeholder="Teks pertanyaan..."
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-medium ${inputCls}`}
                        />

                        {q.formulaNote !== undefined && (
                          <input
                            type="text"
                            value={q.formulaNote}
                            onChange={(e) =>
                              updatePreviewItem(idx, { formulaNote: e.target.value || undefined })
                            }
                            placeholder="Rumus (opsional)"
                            className={`w-full px-2.5 py-1 border rounded-lg font-mono text-[11px] ${inputCls}`}
                          />
                        )}

                        {q.type === 'pg' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {(q.options || ['', '', '', '']).map((opt, optIdx) => {
                              const letter = OPTION_LETTERS[optIdx];
                              const isKey = (q.correctAnswer || '').toUpperCase() === letter;
                              return (
                                <div key={letter} className="flex items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`preview_key_${q.id}`}
                                    checked={isKey}
                                    onChange={() => updatePreviewItem(idx, { correctAnswer: letter })}
                                    className="cursor-pointer"
                                    title={`Jadikan ${letter} kunci jawaban`}
                                  />
                                  <span className="font-mono font-extrabold w-4">{letter}.</span>
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => {
                                      const nextOpts = [...(q.options || ['', '', '', ''])];
                                      nextOpts[optIdx] = e.target.value;
                                      updatePreviewItem(idx, { options: nextOpts });
                                    }}
                                    className={`flex-1 px-2 py-1 border rounded-lg text-[11px] ${inputCls}`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.type === 'benar_salah' && (
                          <div className="flex items-center gap-3 text-[11px]">
                            <span className="font-bold">Kunci:</span>
                            {['Benar', 'Salah'].map((choice) => (
                              <label key={choice} className="inline-flex items-center gap-1 font-bold cursor-pointer">
                                <input
                                  type="radio"
                                  name={`preview_bs_${q.id}`}
                                  checked={q.correctAnswer === choice}
                                  onChange={() => updatePreviewItem(idx, { correctAnswer: choice })}
                                />
                                <span>{choice}</span>
                              </label>
                            ))}
                          </div>
                        )}

                        {q.type === 'isian' && (
                          <input
                            type="text"
                            value={q.correctAnswer || ''}
                            onChange={(e) =>
                              updatePreviewItem(idx, { correctAnswer: e.target.value })
                            }
                            placeholder="Kunci jawaban isian singkat..."
                            className={`w-full px-2.5 py-1 border rounded-lg font-mono text-[11px] ${inputCls}`}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsImportOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300/40 font-bold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importPreview.length === 0 || isImporting || !isImportTargetReady}
                  onClick={handleCommitImport}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold cursor-pointer"
                >
                  {isImporting
                    ? 'Menyimpan & Menyinkronkan...'
                    : autoSyncToExams && selectedSyncExamIds.length > 0
                    ? `Simpan & Sinkronkan ${importPreview.length} Soal`
                    : `Simpan ${importPreview.length} Soal ke Mapel`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
