import React, { useEffect, useMemo, useState } from 'react';
import {
  ExamAttempt,
  ExamAutoAction,
  ExamConfig,
  ExamQuestion,
  ExamStatus,
  ExamSubject,
  LetterheadConfig,
  RemedialConfig,
  RemedialRecord,
  SchoolClass,
  Student,
  StudentPortalConfig,
  Teacher,
  User,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import { DEFAULT_STUDENT_MENUS } from '../../utils/permissions';
import { getPassingGradeForSubject } from '../../utils/remedial';
import { resolveTeacherAssignedSubjects } from '../../utils/subjectAttendance';
import {
  doesQuestionMatchExamTarget,
  extractExamGradeLevel,
  generateExamToken,
  getAvailableGradeLevels,
  getQuestionCategory,
  resolveSubjectEffectiveClassIds,
} from './examUtils';
import { QuestionBankTab } from './QuestionBankTab';
import { ExamMonitorTab } from './ExamMonitorTab';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Edit3,
  Eye,
  Lock,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';

type RemedialExamSubTab = 'kelola' | 'bank' | 'monitoring' | 'nilai';

interface RemedialExamViewProps {
  currentUser: User;
  teachers?: Teacher[];
  examSubjects: ExamSubject[];
  schoolClasses?: SchoolClass[];
  studentPortalConfig: StudentPortalConfig;
  questions: ExamQuestion[];
  exams: ExamConfig[];
  attempts: ExamAttempt[];
  students: Student[];
  availableClasses: string[];
  letterhead?: LetterheadConfig;
  remedialRecords?: RemedialRecord[];
  remedialConfig?: RemedialConfig;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[], syncExamIds?: string[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onSaveExam: (exam: ExamConfig) => Promise<void>;
  onDeleteExam: (examId: string) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
  onSaveStudentPortalConfig: (cfg: StudentPortalConfig) => Promise<void> | void;
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

const normalizeSubjectName = (value?: string) => (value || '').trim().toLowerCase();

export function RemedialExamView({
  currentUser,
  teachers = [],
  examSubjects,
  schoolClasses = [],
  studentPortalConfig,
  questions,
  exams,
  attempts,
  students,
  availableClasses,
  letterhead,
  remedialRecords = [],
  remedialConfig = { defaultPassingGrade: 75, subjectPassingGrades: {} },
  onSaveQuestion,
  onBatchSaveQuestions,
  onDeleteQuestion,
  onSaveExam,
  onDeleteExam,
  onSaveAttempt,
  onDeleteAttempt,
  onSaveStudentPortalConfig,
}: RemedialExamViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const isApprovedAdmin =
    isSuperAdmin ||
    (currentUser.isAdmin === true &&
      currentUser.approvalStatus !== 'pending' &&
      currentUser.approvalStatus !== 'rejected') ||
    (!currentUser.teacherId &&
      currentUser.role !== 'siswa' &&
      currentUser.approvalStatus !== 'pending' &&
      currentUser.approvalStatus !== 'rejected');

  const [activeTab, setActiveTab] = useState<RemedialExamSubTab>(() =>
    isApprovedAdmin ? 'kelola' : 'bank'
  );
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [copiedTokenId, setCopiedTokenId] = useState('');
  const [isTogglingPortal, setIsTogglingPortal] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [confirmDeleteExam, setConfirmDeleteExam] = useState<ExamConfig | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4000);
  };

  // Strict separation: Remedial bank ONLY contains remedial questions
  const remedialQuestions = useMemo(
    () => questions.filter((q) => getQuestionCategory(q) === 'remedial'),
    [questions]
  );

  const currentTeacher = useMemo(
    () =>
      currentUser.teacherId
        ? teachers.find((t) => t.id === currentUser.teacherId) || null
        : null,
    [teachers, currentUser.teacherId]
  );

  const teacherAssignedSubjectNames = useMemo(() => {
    if (isSuperAdmin) {
      return examSubjects.map((s) => s.name).filter(Boolean);
    }
    const idSet = new Set<string>([currentUser.id]);
    if (currentUser.teacherId) {
      idSet.add(currentUser.teacherId);
      idSet.add(`tchacc-${currentUser.teacherId}`);
    }
    const set = new Map<string, string>();
    const addName = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = normalizeSubjectName(clean);
      if (!set.has(key)) set.set(key, clean);
    };
    resolveTeacherAssignedSubjects(currentTeacher, teachers, examSubjects, false).forEach(
      addName
    );
    examSubjects
      .filter((s) => s.teacherUserIds.some((id) => idSet.has(id)))
      .forEach((s) => addName(s.name));
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b));
  }, [isSuperAdmin, currentTeacher, teachers, examSubjects, currentUser.id, currentUser.teacherId]);

  const teacherAssignedNameSet = useMemo(
    () => new Set(teacherAssignedSubjectNames.map((n) => normalizeSubjectName(n))),
    [teacherAssignedSubjectNames]
  );

  // Merge formal examSubjects with remedial-question subjects (Super Admin) or teacher's assigned subjects
  const mergedSubjects = useMemo<ExamSubject[]>(() => {
    const byNorm = new Map<string, ExamSubject>();
    examSubjects.forEach((s) => {
      const k = normalizeSubjectName(s.name);
      if (k && !byNorm.has(k)) byNorm.set(k, s);
    });
    remedialQuestions.forEach((q) => {
      const name = (q.subject || '').trim();
      const k = normalizeSubjectName(name);
      if (k && !byNorm.has(k)) {
        byNorm.set(k, {
          id: `sub-virtual-${k}`,
          code: name.slice(0, 6).toUpperCase(),
          name,
          teacherUserIds: [],
          classIds: [],
          createdAt: '',
        });
      }
    });
    const allList = Array.from(byNorm.values());
    if (isSuperAdmin) {
      return allList.sort((a, b) => a.name.localeCompare(b.name));
    }
    const scoped = new Map<string, ExamSubject>();
    allList.forEach((s) => {
      const k = normalizeSubjectName(s.name);
      if (teacherAssignedNameSet.has(k)) scoped.set(k, s);
    });
    teacherAssignedSubjectNames.forEach((name) => {
      const k = normalizeSubjectName(name);
      if (k && !scoped.has(k)) {
        scoped.set(k, {
          id: `sub-tch-${k}`,
          code: name.slice(0, 6).toUpperCase(),
          name,
          teacherUserIds: [currentUser.id],
          classIds: [],
          createdAt: '',
        });
      }
    });
    return Array.from(scoped.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [
    examSubjects,
    remedialQuestions,
    isSuperAdmin,
    teacherAssignedNameSet,
    teacherAssignedSubjectNames,
    currentUser.id,
  ]);

  const subjectQuestionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    remedialQuestions.forEach((q) => {
      const k = normalizeSubjectName(q.subject);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    });
    return counts;
  }, [remedialQuestions]);

  const remedialExams = useMemo(
    () =>
      exams
        .filter((ex) => {
          if (ex.examCategory !== 'remedial') return false;
          if (!isSuperAdmin && !teacherAssignedNameSet.has(normalizeSubjectName(ex.subject))) {
            return false;
          }
          return true;
        })
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [exams, isSuperAdmin, teacherAssignedNameSet]
  );

  const [selectedMonitorExamId, setSelectedMonitorExamId] = useState<string>(
    () => remedialExams[0]?.id || ''
  );

  useEffect(() => {
    if (remedialExams.length === 0) {
      if (selectedMonitorExamId) setSelectedMonitorExamId('');
    } else if (!remedialExams.some((e) => e.id === selectedMonitorExamId)) {
      setSelectedMonitorExamId(remedialExams[0].id);
    }
  }, [remedialExams, selectedMonitorExamId]);

  const studentRemedialMenuEnabled = useMemo(() => {
    const list = Array.isArray(studentPortalConfig?.allowedStudentMenus)
      ? studentPortalConfig.allowedStudentMenus
      : DEFAULT_STUDENT_MENUS;
    return list.includes('ujian_remedial');
  }, [studentPortalConfig]);

  const handleToggleStudentPortalAccess = async () => {
    if (!isApprovedAdmin) return;
    setIsTogglingPortal(true);
    try {
      const currentList = Array.isArray(studentPortalConfig?.allowedStudentMenus)
        ? [...studentPortalConfig.allowedStudentMenus]
        : [...DEFAULT_STUDENT_MENUS];
      if (
        studentPortalConfig?.remedialMenuConfigured !== true &&
        !currentList.includes('remedial')
      ) {
        currentList.push('remedial');
      }
      const nextList = currentList.includes('ujian_remedial')
        ? currentList.filter((id) => id !== 'ujian_remedial')
        : [...currentList, 'ujian_remedial'];

      await onSaveStudentPortalConfig({
        ...studentPortalConfig,
        allowedStudentMenus: nextList,
        remedialMenuConfigured: true,
      });
      showToast(
        nextList.includes('ujian_remedial')
          ? 'Menu Ujian Remedial untuk siswa berhasil DIAKTIFKAN.'
          : 'Menu Ujian Remedial untuk siswa DINONAKTIFKAN.'
      );
    } finally {
      setIsTogglingPortal(false);
    }
  };

  // Compute missing remedial questions for a remedial exam (class & category aware)
  const getMissingSubjectQuestionIds = (exam: ExamConfig): string[] => {
    const normSubj = normalizeSubjectName(exam.subject);
    if (!normSubj) return [];
    const matchedSubObj = examSubjects.find(
      (s) => normalizeSubjectName(s.name) === normSubj
    );
    const existingSet = new Set(exam.questionIds || []);
    return remedialQuestions
      .filter(
        (q) =>
          !existingSet.has(q.id) &&
          doesQuestionMatchExamTarget(
            q,
            exam,
            matchedSubObj,
            availableClasses,
            schoolClasses
          )
      )
      .map((q) => q.id);
  };

  const handleSyncSingleExam = async (exam: ExamConfig) => {
    const missing = getMissingSubjectQuestionIds(exam);
    if (missing.length === 0) {
      showToast(`Semua soal remedial mapel ${exam.subject} sudah sinkron di ujian ini.`);
      return;
    }
    const updated: ExamConfig = {
      ...exam,
      autoSyncSubjectQuestions: true,
      questionIds: [...(exam.questionIds || []), ...missing],
      updatedAt: new Date().toISOString(),
    };
    await onSaveExam(updated);
    showToast(`${missing.length} soal remedial baru mapel ${exam.subject} berhasil ditambahkan.`);
  };

  const handleSyncAllRemedialExams = async () => {
    setIsSyncingAll(true);
    try {
      let syncedExams = 0;
      let addedCount = 0;
      const nowIso = new Date().toISOString();
      for (const ex of remedialExams) {
        if (ex.status === 'selesai') continue;
        const missing = getMissingSubjectQuestionIds(ex);
        if (missing.length > 0) {
          syncedExams += 1;
          addedCount += missing.length;
          await onSaveExam({
            ...ex,
            autoSyncSubjectQuestions: ex.autoSyncSubjectQuestions ?? true,
            questionIds: [...(ex.questionIds || []), ...missing],
            updatedAt: nowIso,
          });
        }
      }
      if (syncedExams > 0) {
        showToast(
          `Sinkronisasi selesai: ${addedCount} soal remedial baru mapel ditambahkan ke ${syncedExams} ujian remedial.`
        );
      } else {
        showToast('Seluruh ujian remedial aktif/draft sudah menggunakan soal remedial terbaru.');
      }
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleQuickStatusChange = async (exam: ExamConfig, nextStatus: ExamStatus) => {
    await onSaveExam({
      ...exam,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    const label =
      nextStatus === 'aktif' ? 'DIAKTIFKAN' : nextStatus === 'selesai' ? 'DITUTUP' : 'DIJADIKAN DRAFT';
    showToast(`Ujian remedial "${exam.title}" berhasil ${label}.`);
  };

  const handleToggleRequireToken = async (exam: ExamConfig) => {
    await onSaveExam({
      ...exam,
      requireToken: !exam.requireToken,
      updatedAt: new Date().toISOString(),
    });
  };

  // Modal Create / Edit Remedial Exam State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(
    '1. Ini adalah Ujian Remedial resmi sekolah.\n2. Kerjakan secara jujur; perpindahan tab, split-screen, dan keluar layar penuh tercatat otomatis.\n3. Nilai remedial dikirim ke sistem setelah ujian selesai.'
  );
  const [autoSyncSubjectQuestions, setAutoSyncSubjectQuestions] = useState(true);
  const [remedialPassingGrade, setRemedialPassingGrade] = useState(75);
  const [targetGradeLevels, setTargetGradeLevels] = useState<string[]>([]);
  const [targetClassIds, setTargetClassIds] = useState<string[]>([]);
  const [targetStudentMode, setTargetStudentMode] = useState<'kelas' | 'remedial_only'>('kelas');
  const [eligibleStudentIds, setEligibleStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [isFlexibleSchedule, setIsFlexibleSchedule] = useState(false);
  const [isUntimedDuration, setIsUntimedDuration] = useState(false);
  const [scheduledStart, setScheduledStart] = useState(() => toLocalDateTimeInput(new Date()));
  const [scheduledEnd, setScheduledEnd] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 3 * 60 * 60 * 1000))
  );
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [token, setToken] = useState(() => generateExamToken());
  const [requireToken, setRequireToken] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [maxViolations, setMaxViolations] = useState(3);
  const [violationAutoAction, setViolationAutoAction] = useState<ExamAutoAction>('lock');
  const [requireFullscreen, setRequireFullscreen] = useState(true);
  const [enableWebcamSnapshot, setEnableWebcamSnapshot] = useState(false);
  const [showResultToStudent, setShowResultToStudent] = useState(true);
  const [examStatus, setExamStatus] = useState<ExamStatus>('draft');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [isSavingExam, setIsSavingExam] = useState(false);

  const availableLevels = useMemo(
    () => getAvailableGradeLevels(availableClasses, schoolClasses),
    [availableClasses, schoolClasses]
  );

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'aktif'),
    [students]
  );

  // Students who have remedial score below KKM for the currently chosen subject
  const failedRemedialStudentIdsForSubject = useMemo(() => {
    const normSub = normalizeSubjectName(subject);
    if (!normSub) return [];
    const kkm = remedialPassingGrade || getPassingGradeForSubject(subject, remedialConfig);
    const failedIds = new Set<string>();
    remedialRecords.forEach((rec) => {
      if (normalizeSubjectName(rec.subject) !== normSub) return;
      if (Number(rec.score) < kkm && rec.studentId) {
        failedIds.add(rec.studentId);
      }
    });
    return Array.from(failedIds);
  }, [remedialRecords, remedialConfig, subject, remedialPassingGrade]);

  const applySubjectAutoFill = (nextSubjectName: string, syncQuestionsNow: boolean) => {
    setSubject(nextSubjectName);
    const normSub = normalizeSubjectName(nextSubjectName);
    const matchedSubObj = mergedSubjects.find(
      (s) => normalizeSubjectName(s.name) === normSub
    );

    const kkm = getPassingGradeForSubject(nextSubjectName, remedialConfig);
    setRemedialPassingGrade(kkm);

    let nextClasses: string[] = [];
    let nextLevels: string[] = [];
    if (matchedSubObj) {
      nextClasses = resolveSubjectEffectiveClassIds(
        matchedSubObj,
        availableClasses,
        schoolClasses
      );
      nextLevels = [...(matchedSubObj.gradeLevels || [])];
      setTargetGradeLevels(nextLevels);
      setTargetClassIds(nextClasses);
      if (matchedSubObj.allowStudentSeeScore !== undefined) {
        setShowResultToStudent(Boolean(matchedSubObj.allowStudentSeeScore));
      }
    }

    if (syncQuestionsNow && normSub) {
      const probeExam: ExamConfig = {
        id: editingExamId || '__probe__',
        title: title || '',
        subject: nextSubjectName,
        examCategory: 'remedial',
        targetGradeLevels: nextLevels,
        targetClassIds: nextClasses,
        scheduledStart,
        scheduledEnd,
        durationMinutes,
        token,
        requireToken,
        shuffleQuestions,
        shuffleOptions,
        maxViolations,
        violationAutoAction,
        requireFullscreen,
        enableWebcamSnapshot,
        showResultToStudent,
        questionIds: [],
        status: examStatus,
        createdBy: '',
        createdByName: '',
        createdAt: '',
      };
      const matchingIds = remedialQuestions
        .filter((q) =>
          doesQuestionMatchExamTarget(
            q,
            probeExam,
            matchedSubObj,
            availableClasses,
            schoolClasses
          )
        )
        .map((q) => q.id);
      setSelectedQuestionIds(matchingIds);
    }

    if (!editingExamId && nextSubjectName) {
      setTitle(`Ujian Remedial ${nextSubjectName}`);
    }
  };

  const openCreateModal = () => {
    if (!isApprovedAdmin) return;
    const subjectWithQuestions =
      mergedSubjects.find((s) => (subjectQuestionCounts.get(normalizeSubjectName(s.name)) || 0) > 0) ||
      mergedSubjects[0];
    const defaultSubName = subjectWithQuestions?.name || '';
    const normSub = normalizeSubjectName(defaultSubName);
    const resolvedClasses = resolveSubjectEffectiveClassIds(
      subjectWithQuestions,
      availableClasses,
      schoolClasses
    );
    const probeExam: ExamConfig = {
      id: '__probe__',
      title: '',
      subject: defaultSubName,
      examCategory: 'remedial',
      targetGradeLevels: [...(subjectWithQuestions?.gradeLevels || [])],
      targetClassIds: resolvedClasses,
      scheduledStart: '',
      scheduledEnd: '',
      durationMinutes: 60,
      token: '',
      requireToken: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      violationAutoAction: 'lock',
      requireFullscreen: true,
      enableWebcamSnapshot: false,
      showResultToStudent: true,
      questionIds: [],
      status: 'aktif',
      createdBy: '',
      createdByName: '',
      createdAt: '',
    };
    const matchingQs = normSub
      ? remedialQuestions.filter((q) =>
          doesQuestionMatchExamTarget(
            q,
            probeExam,
            subjectWithQuestions,
            availableClasses,
            schoolClasses
          )
        )
      : [];
    const kkm = defaultSubName
      ? getPassingGradeForSubject(defaultSubName, remedialConfig)
      : remedialConfig.defaultPassingGrade || 75;

    setEditingExamId(null);
    setTitle(defaultSubName ? `Ujian Remedial ${defaultSubName}` : '');
    setSubject(defaultSubName);
    setDescription('');
    setInstructions(
      '1. Ini adalah Ujian Remedial resmi sekolah.\n2. Dilarang berpindah tab, split-screen, atau keluar dari mode layar penuh.\n3. Setiap pelanggaran tercatat real-time pada dashboard pengawas.'
    );
    setAutoSyncSubjectQuestions(true);
    setRemedialPassingGrade(kkm);
    setTargetGradeLevels([...(subjectWithQuestions?.gradeLevels || [])]);
    setTargetClassIds(resolvedClasses);
    setTargetStudentMode('kelas');
    setEligibleStudentIds([]);
    setStudentSearch('');
    setIsFlexibleSchedule(false);
    setIsUntimedDuration(false);
    setScheduledStart(toLocalDateTimeInput(new Date()));
    setScheduledEnd(toLocalDateTimeInput(new Date(Date.now() + 3 * 60 * 60 * 1000)));
    setDurationMinutes(60);
    setToken(generateExamToken());
    setRequireToken(true);
    setShuffleQuestions(true);
    setShuffleOptions(true);
    setMaxViolations(3);
    setViolationAutoAction('lock');
    setRequireFullscreen(true);
    setEnableWebcamSnapshot(false);
    setShowResultToStudent(
      subjectWithQuestions?.allowStudentSeeScore !== undefined
        ? Boolean(subjectWithQuestions.allowStudentSeeScore)
        : true
    );
    setExamStatus('aktif');
    setSelectedQuestionIds(matchingQs.map((q) => q.id));
    setIsModalOpen(true);
  };

  const openEditModal = (ex: ExamConfig) => {
    if (!isApprovedAdmin) return;
    setEditingExamId(ex.id);
    setTitle(ex.title);
    setSubject(ex.subject);
    setDescription(ex.description || '');
    setInstructions(ex.instructions || '');
    setAutoSyncSubjectQuestions(ex.autoSyncSubjectQuestions !== false);
    setRemedialPassingGrade(
      ex.remedialPassingGrade ?? getPassingGradeForSubject(ex.subject, remedialConfig)
    );
    setTargetGradeLevels([...(ex.targetGradeLevels || [])]);
    setTargetClassIds([...(ex.targetClassIds || [])]);
    const hasSpecificStudents =
      Array.isArray(ex.eligibleStudentIds) && ex.eligibleStudentIds.length > 0;
    setTargetStudentMode(hasSpecificStudents ? 'remedial_only' : 'kelas');
    setEligibleStudentIds([...(ex.eligibleStudentIds || [])]);
    setStudentSearch('');
    setIsFlexibleSchedule(Boolean(ex.isFlexibleSchedule));
    setIsUntimedDuration(Boolean(ex.isUntimedDuration));
    setScheduledStart(ex.scheduledStart.slice(0, 16));
    setScheduledEnd(ex.scheduledEnd.slice(0, 16));
    setDurationMinutes(ex.durationMinutes || 60);
    setToken(ex.token || generateExamToken());
    setRequireToken(ex.requireToken);
    setShuffleQuestions(ex.shuffleQuestions);
    setShuffleOptions(ex.shuffleOptions);
    setMaxViolations(ex.maxViolations || 3);
    setViolationAutoAction(ex.violationAutoAction || 'lock');
    setRequireFullscreen(ex.requireFullscreen);
    setEnableWebcamSnapshot(ex.enableWebcamSnapshot);
    setShowResultToStudent(ex.showResultToStudent);
    setExamStatus(ex.status);
    setSelectedQuestionIds([...(ex.questionIds || [])]);
    setIsModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isApprovedAdmin || !title.trim() || !subject.trim()) return;
    setIsSavingExam(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingExamId
        ? remedialExams.find((x) => x.id === editingExamId)
        : undefined;
      const newId =
        editingExamId ||
        sanitizeDocId(`exrem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, 'exm');

      const mergedClasses =
        targetGradeLevels.length > 0
          ? Array.from(
              new Set([
                ...availableClasses.filter((cls) =>
                  targetGradeLevels.includes(extractExamGradeLevel(cls, schoolClasses))
                ),
                ...targetClassIds,
              ])
            )
          : targetClassIds;

      // Ensure auto-sync includes matching remedial questions for chosen subject & classes
      const normSub = normalizeSubjectName(subject);
      const matchedSubObj = examSubjects.find(
        (s) => normalizeSubjectName(s.name) === normSub
      );
      const probeExam: ExamConfig = {
        id: newId,
        title: title.trim(),
        subject: subject.trim(),
        examCategory: 'remedial',
        targetGradeLevels,
        targetClassIds: mergedClasses,
        scheduledStart,
        scheduledEnd,
        durationMinutes: Math.max(5, Number(durationMinutes) || 60),
        token: (token.trim() || generateExamToken()).toUpperCase(),
        requireToken,
        shuffleQuestions,
        shuffleOptions,
        maxViolations: Math.max(1, Math.min(10, Number(maxViolations) || 3)),
        violationAutoAction,
        requireFullscreen,
        enableWebcamSnapshot,
        showResultToStudent,
        questionIds: [],
        status: examStatus,
        createdBy: '',
        createdByName: '',
        createdAt: nowIso,
      };
      const finalQuestionIds = autoSyncSubjectQuestions
        ? Array.from(
            new Set([
              ...selectedQuestionIds,
              ...remedialQuestions
                .filter((q) =>
                  doesQuestionMatchExamTarget(
                    q,
                    probeExam,
                    matchedSubObj,
                    availableClasses,
                    schoolClasses
                  )
                )
                .map((q) => q.id),
            ])
          )
        : selectedQuestionIds;

      const payload: ExamConfig = {
        id: newId,
        title: title.trim(),
        subject: subject.trim(),
        examCategory: 'remedial',
        autoSyncSubjectQuestions,
        isFlexibleSchedule,
        isUntimedDuration,
        remedialPassingGrade: Number(remedialPassingGrade) || 75,
        eligibleStudentIds:
          targetStudentMode === 'remedial_only' ? eligibleStudentIds : [],
        description: description.trim() || undefined,
        instructions: instructions.trim() || undefined,
        targetGradeLevels,
        targetClassIds: mergedClasses,
        scheduledStart,
        scheduledEnd,
        durationMinutes: Math.max(5, Number(durationMinutes) || 60),
        token: (token.trim() || generateExamToken()).toUpperCase(),
        requireToken,
        shuffleQuestions,
        shuffleOptions,
        maxViolations: Math.max(1, Math.min(10, Number(maxViolations) || 3)),
        violationAutoAction,
        requireFullscreen,
        enableWebcamSnapshot,
        showResultToStudent,
        questionIds: finalQuestionIds,
        status: examStatus,
        createdBy: existing?.createdBy || currentUser.id,
        createdByName: existing?.createdByName || currentUser.name,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveExam(payload);
      setSelectedMonitorExamId(payload.id);
      setIsModalOpen(false);
      showToast(
        editingExamId
          ? `Ujian remedial "${payload.title}" berhasil diperbarui.`
          : `Ujian remedial "${payload.title}" berhasil dibuat (${payload.questionIds.length} soal).`
      );
    } finally {
      setIsSavingExam(false);
    }
  };

  const subjectQuestionsForModal = useMemo(() => {
    const normSub = normalizeSubjectName(subject);
    if (!normSub) return [];
    const matchedSubObj = examSubjects.find((s) => normalizeSubjectName(s.name) === normSub);
    const mergedClasses =
      targetGradeLevels.length > 0
        ? Array.from(
            new Set([
              ...availableClasses.filter((cls) =>
                targetGradeLevels.includes(extractExamGradeLevel(cls, schoolClasses))
              ),
              ...targetClassIds,
            ])
          )
        : targetClassIds;
    const probeExam: ExamConfig = {
      id: editingExamId || '__probe__',
      title: title || '',
      subject,
      examCategory: 'remedial',
      targetGradeLevels,
      targetClassIds: mergedClasses,
      scheduledStart,
      scheduledEnd,
      durationMinutes,
      token,
      requireToken,
      shuffleQuestions,
      shuffleOptions,
      maxViolations,
      violationAutoAction,
      requireFullscreen,
      enableWebcamSnapshot,
      showResultToStudent,
      questionIds: [],
      status: examStatus,
      createdBy: '',
      createdByName: '',
      createdAt: '',
    };
    return remedialQuestions.filter((q) =>
      doesQuestionMatchExamTarget(
        q,
        probeExam,
        matchedSubObj,
        availableClasses,
        schoolClasses
      )
    );
  }, [
    remedialQuestions,
    subject,
    examSubjects,
    targetGradeLevels,
    targetClassIds,
    availableClasses,
    schoolClasses,
    editingExamId,
    title,
    scheduledStart,
    scheduledEnd,
    durationMinutes,
    token,
    requireToken,
    shuffleQuestions,
    shuffleOptions,
    maxViolations,
    violationAutoAction,
    requireFullscreen,
    enableWebcamSnapshot,
    showResultToStudent,
    examStatus,
  ]);

  const filteredModalStudents = useMemo(() => {
    const kw = studentSearch.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (!kw) return true;
        return (
          s.name.toLowerCase().includes(kw) ||
          s.nis.toLowerCase().includes(kw) ||
          s.classId.toLowerCase().includes(kw)
        );
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
  }, [activeStudents, studentSearch]);

  const filteredRemedialExams = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    return remedialExams.filter((ex) => {
      if (filterSubject !== 'all' && normalizeSubjectName(ex.subject) !== normalizeSubjectName(filterSubject)) {
        return false;
      }
      if (filterStatus !== 'all' && ex.status !== filterStatus) return false;
      if (
        kw &&
        !ex.title.toLowerCase().includes(kw) &&
        !ex.subject.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [remedialExams, filterSubject, filterStatus, searchTerm]);

  const activeCount = useMemo(
    () => remedialExams.filter((e) => e.status === 'aktif').length,
    [remedialExams]
  );

  const remedialExamIds = useMemo(
    () => new Set(remedialExams.map((e) => e.id)),
    [remedialExams]
  );
  const remedialAttempts = useMemo(
    () => attempts.filter((a) => remedialExamIds.has(a.examId)),
    [attempts, remedialExamIds]
  );

  const totalPendingSyncQuestions = useMemo(
    () =>
      remedialExams
        .filter((e) => e.status !== 'selesai')
        .reduce((acc, ex) => acc + getMissingSubjectQuestionIds(ex).length, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [remedialExams, remedialQuestions]
  );

  return (
    <div className="space-y-5">
      {/* Header Banner & Admin Activation Control */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold uppercase tracking-wide">
              Ujian Remedial
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase border ${
                studentRemedialMenuEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {studentRemedialMenuEnabled
                ? 'Portal Siswa: AKTIF'
                : 'Portal Siswa: NONAKTIF (Menunggu Aktivasi Admin)'}
            </span>
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Manajemen Ujian Remedial &amp; Auto-Sinkron Soal Mapel
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl">
            Soal dari Bank Soal mata pelajaran otomatis masuk ke ujian remedial. Siswa hanya dapat
            melihat dan mengerjakan ujian remedial jika portal &amp; jadwal diaktifkan oleh Admin.
          </p>
        </div>

        {isApprovedAdmin && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isTogglingPortal}
              onClick={handleToggleStudentPortalAccess}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition whitespace-nowrap shrink-0 cursor-pointer ${
                studentRemedialMenuEnabled
                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                  : 'bg-emerald-700 hover:bg-emerald-800 border-emerald-700 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>
                {studentRemedialMenuEnabled
                  ? 'Nonaktifkan untuk Siswa'
                  : 'Aktifkan untuk Siswa'}
              </span>
            </button>

            <button
              type="button"
              disabled={isSyncingAll}
              onClick={handleSyncAllRemedialExams}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
              <span>
                Sinkronkan Soal Mapel
                {totalPendingSyncQuestions > 0 ? ` (+${totalPendingSyncQuestions})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Ujian Remedial</span>
            </button>
          </div>
        )}
      </div>

      {/* Toast Feedback */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-500">Ujian Remedial Aktif</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{activeCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-500">Total Jadwal Remedial</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{remedialExams.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-500">Bank Soal Remedial</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{remedialQuestions.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-500">Peserta Mengerjakan / Selesai</p>
          <p className="text-2xl font-black text-indigo-700 mt-1">
            {remedialAttempts.filter((a) => a.status === 'sedang_mengerjakan').length} /{' '}
            {remedialAttempts.filter((a) => a.status === 'selesai').length}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          {
            id: 'kelola' as const,
            label: `Daftar & Aktivasi Ujian (${remedialExams.length})`,
            icon: <ClipboardList className="w-4 h-4" />,
          },
          {
            id: 'bank' as const,
            label: `Bank Soal Remedial (${remedialQuestions.length})`,
            icon: <BookOpen className="w-4 h-4" />,
          },
          {
            id: 'monitoring' as const,
            label: 'Pemantauan Live',
            icon: <Activity className="w-4 h-4" />,
          },
          {
            id: 'nilai' as const,
            label: 'Rekap Hasil Jawaban & Nilai',
            icon: <BarChart3 className="w-4 h-4" />,
          },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Manage & Activate Remedial Exams */}
      {activeTab === 'kelola' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari judul ujian remedial atau mata pelajaran..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterSubject}
                onChange={(e) => setFilterSubject(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
              >
                <option value="all">Semua Mata Pelajaran</option>
                {mergedSubjects.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name} ({subjectQuestionCounts.get(normalizeSubjectName(s.name)) || 0} soal)
                  </option>
                ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
              >
                <option value="all">Semua Status</option>
                <option value="aktif">Aktif</option>
                <option value="draft">Draft</option>
                <option value="selesai">Selesai / Ditutup</option>
              </select>
            </div>
          </div>

          {filteredRemedialExams.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <ClipboardList className="w-10 h-10 text-slate-300 mx-auto" />
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Belum Ada Jadwal Ujian Remedial
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Klik &ldquo;Buat Ujian Remedial&rdquo; untuk membuat jadwal baru dan menarik soal
                  secara otomatis dari mata pelajaran yang sudah mengunggah soal.
                </p>
              </div>
              {isApprovedAdmin && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Ujian Remedial Pertama</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredRemedialExams.map((ex) => {
                const missingIds = getMissingSubjectQuestionIds(ex);
                const exAttempts = remedialAttempts.filter((a) => a.examId === ex.id);
                const activeWorkers = exAttempts.filter(
                  (a) => a.status === 'sedang_mengerjakan'
                ).length;
                const finishedCount = exAttempts.filter((a) => a.status === 'selesai').length;
                const isTargetedStudents =
                  Array.isArray(ex.eligibleStudentIds) && ex.eligibleStudentIds.length > 0;

                return (
                  <div
                    key={ex.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                            {ex.subject}
                          </span>
                          {ex.autoSyncSubjectQuestions !== false && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold">
                              <Sparkles className="w-3 h-3" />
                              Auto-Soal Mapel
                            </span>
                          )}
                          {ex.isFlexibleSchedule || ex.isUntimedDuration ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold">
                              <Clock className="w-3 h-3" />
                              {ex.isFlexibleSchedule && ex.isUntimedDuration
                                ? 'Bebas Waktu'
                                : ex.isFlexibleSchedule
                                ? 'Jadwal Bebas'
                                : 'Durasi Bebas'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">
                              <Clock className="w-3 h-3" />
                              Terjadwal
                            </span>
                          )}
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold uppercase ${
                            ex.status === 'aktif'
                              ? 'bg-emerald-600 text-white'
                              : ex.status === 'draft'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {ex.status === 'aktif'
                            ? 'Aktif'
                            : ex.status === 'draft'
                            ? 'Draft'
                            : 'Selesai'}
                        </span>
                      </div>

                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">{ex.title}</h3>
                        <div className="mt-1.5 text-xs text-slate-600 space-y-1 tabular-nums">
                          <p>
                            Soal: <strong>{ex.questionIds.length} Butir</strong> · Durasi:{' '}
                            <strong>
                              {ex.isUntimedDuration ? 'Bebas (Tanpa Timer)' : `${ex.durationMinutes} Menit`}
                            </strong>
                            {typeof ex.remedialPassingGrade === 'number' && (
                              <>
                                {' '}
                                · KKM: <strong>{ex.remedialPassingGrade}</strong>
                              </>
                            )}
                          </p>
                          <p>
                            Jadwal:{' '}
                            {ex.isFlexibleSchedule ? (
                              <strong className="text-indigo-700">Bebas Kapan Saja</strong>
                            ) : (
                              <>
                                {ex.scheduledStart.replace('T', ' ')} s/d{' '}
                                {ex.scheduledEnd.replace('T', ' ')}
                              </>
                            )}
                          </p>
                          <p>
                            Peserta:{' '}
                            {isTargetedStudents ? (
                              <span className="font-semibold text-rose-700">
                                Khusus {ex.eligibleStudentIds?.length} Siswa Remedial
                              </span>
                            ) : (ex.targetClassIds || []).length > 0 ? (
                              <span>Kelas {ex.targetClassIds.join(', ')}</span>
                            ) : (
                              <span>Semua Kelas Aktif</span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Live: <strong>{activeWorkers}</strong> mengerjakan ·{' '}
                            <strong>{finishedCount}</strong> selesai
                          </p>
                        </div>
                      </div>

                      {/* Missing questions alert */}
                      {missingIds.length > 0 && ex.status !== 'selesai' && isApprovedAdmin && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
                          <span className="text-amber-900 font-semibold">
                            +{missingIds.length} soal baru ditemukan pada mapel {ex.subject}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSyncSingleExam(ex)}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Tarik Soal Baru
                          </button>
                        </div>
                      )}

                      {/* Token bar */}
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500 font-semibold">Token:</span>
                          <code className="font-mono font-black text-slate-900 tracking-wider bg-white px-2 py-0.5 rounded border border-slate-200">
                            {ex.token}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(ex.token).catch(() => {});
                              setCopiedTokenId(ex.id);
                              setTimeout(() => setCopiedTokenId(''), 1800);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>{copiedTokenId === ex.id ? 'Disalin' : 'Salin'}</span>
                          </button>
                        </div>

                        {isApprovedAdmin && (
                          <button
                            type="button"
                            onClick={() => handleToggleRequireToken(ex)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              ex.requireToken
                                ? 'bg-slate-200 text-slate-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {ex.requireToken ? (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>Wajib Token</span>
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3" />
                                <span>Bebas Token</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isApprovedAdmin && (
                          <>
                            {ex.status !== 'aktif' ? (
                              <button
                                type="button"
                                onClick={() => handleQuickStatusChange(ex, 'aktif')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>Aktifkan</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleQuickStatusChange(ex, 'selesai')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Tutup Ujian</span>
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMonitorExamId(ex.id);
                            setActiveTab('monitoring');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Pantau</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMonitorExamId(ex.id);
                            setActiveTab('nilai');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>Nilai</span>
                        </button>
                      </div>

                      {isApprovedAdmin && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(ex)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Edit Ujian Remedial"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExam(ex)}
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Hapus Ujian Remedial"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Bank Soal Remedial (Terpisah dari Soal Ujian Reguler) */}
      {activeTab === 'bank' && (
        <div className="space-y-3">
          <div className="bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-xs text-sky-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
            <span>
              Bank Soal Remedial terpisah dari Bank Soal Ujian Reguler. Pilih Mata Pelajaran yang Anda
              ampu &amp; Kelas tujuan terlebih dahulu; soal yang ditambahkan atau diimpor (Excel, Word,
              JSON, AI) akan otomatis sinkron ke jadwal Ujian Remedial mapel dan kelas tersebut.
            </span>
          </div>
          <QuestionBankTab
            questions={remedialQuestions}
            exams={remedialExams}
            examSubjects={examSubjects}
            assignedSubjectNames={teacherAssignedSubjectNames}
            questionCategory="remedial"
            availableClasses={availableClasses}
            schoolClasses={schoolClasses}
            isSuperAdmin={isSuperAdmin}
            currentUserId={currentUser.id}
            currentUserName={currentUser.name}
            isDark={false}
            onSaveQuestion={onSaveQuestion}
            onBatchSaveQuestions={onBatchSaveQuestions}
            onDeleteQuestion={onDeleteQuestion}
          />
        </div>
      )}

      {/* TAB 3 & 4: Live Monitoring & Results Recap */}
      {(activeTab === 'monitoring' || activeTab === 'nilai') && (
        <ExamMonitorTab
          exams={remedialExams}
          selectedExamId={selectedMonitorExamId}
          onSelectExamId={setSelectedMonitorExamId}
          questions={remedialQuestions}
          attempts={remedialAttempts}
          students={students}
          examSubjects={mergedSubjects}
          schoolClasses={schoolClasses}
          letterhead={letterhead}
          currentUserName={currentUser.name}
          isSuperAdmin={isApprovedAdmin}
          assignedSubjectNames={teacherAssignedSubjectNames}
          isDark={false}
          initialSubTab={activeTab === 'nilai' ? 'nilai' : 'monitoring'}
          onSaveExam={onSaveExam}
          onSaveAttempt={onSaveAttempt}
          onDeleteAttempt={onDeleteAttempt}
        />
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteExam && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Hapus Ujian Remedial?</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Jadwal <strong>{confirmDeleteExam.title}</strong> beserta riwayat pengerjaan
                  siswa akan dihapus permanen.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteExam(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmDeleteExam.id;
                  setConfirmDeleteExam(null);
                  await onDeleteExam(targetId);
                  showToast('Ujian remedial berhasil dihapus.');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Remedial Exam Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveModal}
            className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-5 sm:p-6 space-y-5 shadow-2xl my-6 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {editingExamId ? 'Edit Ujian Remedial' : 'Buat Jadwal Ujian Remedial Baru'}
                </h3>
                <p className="text-xs text-slate-500">
                  Pilih mata pelajaran untuk menarik soal secara otomatis dari Bank Soal Mapel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mata Pelajaran *
                </label>
                <select
                  required
                  value={subject}
                  onChange={(e) => applySubjectAutoFill(e.target.value, autoSyncSubjectQuestions)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                >
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {mergedSubjects.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({subjectQuestionCounts.get(normalizeSubjectName(s.name)) || 0} soal tersedia)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Judul Ujian Remedial *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Ujian Remedial Matematika"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Batas Nilai Lulus Remedial (KKM)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={remedialPassingGrade}
                  onChange={(e) => setRemedialPassingGrade(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Status Jadwal
                </label>
                <select
                  value={examStatus}
                  onChange={(e) => setExamStatus(e.target.value as ExamStatus)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                >
                  <option value="aktif">Aktif (Langsung bisa dikerjakan jika portal siswa aktif)</option>
                  <option value="draft">Draft (Belum tampil ke siswa)</option>
                  <option value="selesai">Selesai / Ditutup</option>
                </select>
              </div>
            </div>

            {/* Auto-sync toggle & Subject questions preview */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncSubjectQuestions}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      setAutoSyncSubjectQuestions(nextVal);
                      if (nextVal && subject) {
                        const matchingIds = subjectQuestionsForModal.map((q) => q.id);
                        setSelectedQuestionIds(matchingIds);
                      }
                    }}
                    className="rounded border-slate-300"
                  />
                  <span>
                    Otomatis ambil &amp; sinkronkan soal dari Mata Pelajaran {subject || '...'}
                  </span>
                </label>

                {subject && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedQuestionIds(subjectQuestionsForModal.map((q) => q.id))
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Pilih Semua Soal Mapel ({subjectQuestionsForModal.length})
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-600">
                Terpilih: <strong>{selectedQuestionIds.length}</strong> soal dari{' '}
                <strong>{subjectQuestionsForModal.length}</strong> soal yang tersedia untuk mapel{' '}
                <strong>{subject || '-'}</strong>. Saat guru mengunggah soal baru untuk mapel ini,
                soal otomatis ikut masuk ke ujian remedial ini jika opsi di atas dicentang.
              </p>

              {subjectQuestionsForModal.length > 0 && (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                  {subjectQuestionsForModal.map((q, idx) => {
                    const checked = selectedQuestionIds.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className="flex items-start gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedQuestionIds((prev) =>
                              prev.includes(q.id)
                                ? prev.filter((id) => id !== q.id)
                                : [...prev, q.id]
                            )
                          }
                          className="mt-0.5 rounded border-slate-300"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-slate-700 mr-1.5">#{idx + 1}</span>
                          <span className="text-slate-800 line-clamp-1">{q.prompt}</span>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0 uppercase">
                          {q.type} · {q.points}p
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Target Peserta: Kelas/Angkatan vs Siswa Belum Lulus Remedial */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-slate-600" />
                  <span>Target Peserta Ujian Remedial</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTargetStudentMode('kelas')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      targetStudentMode === 'kelas'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Per Kelas / Angkatan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetStudentMode('remedial_only');
                      if (
                        eligibleStudentIds.length === 0 &&
                        failedRemedialStudentIdsForSubject.length > 0
                      ) {
                        setEligibleStudentIds(failedRemedialStudentIdsForSubject);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      targetStudentMode === 'remedial_only'
                        ? 'bg-rose-700 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Siswa Tertentu / Belum Lulus ({eligibleStudentIds.length})
                  </button>
                </div>
              </div>

              {targetStudentMode === 'kelas' ? (
                <div className="space-y-2.5">
                  {availableLevels.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500 mb-1">
                        Pilih Angkatan (opsional):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {availableLevels.map((lvl) => {
                          const active = targetGradeLevels.includes(lvl);
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                setTargetGradeLevels((prev) =>
                                  prev.includes(lvl)
                                    ? prev.filter((x) => x !== lvl)
                                    : [...prev, lvl]
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                                active
                                  ? 'bg-emerald-700 border-emerald-700 text-white'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              Angkatan {lvl}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="text-[11px] font-semibold text-slate-500 mb-1">
                      Pilih Kelas (kosongkan = semua kelas peserta mapel):
                    </p>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {availableClasses.map((cls) => {
                        const active = targetClassIds.includes(cls);
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() =>
                              setTargetClassIds((prev) =>
                                prev.includes(cls)
                                  ? prev.filter((c) => c !== cls)
                                  : [...prev, cls]
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                              active
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            {cls}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari nama/NIS/kelas siswa..."
                      className="flex-1 min-w-[180px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setEligibleStudentIds(failedRemedialStudentIdsForSubject)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                    >
                      Ambil Siswa Nilai &lt; KKM ({failedRemedialStudentIdsForSubject.length})
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {filteredModalStudents.map((stu) => {
                      const checked = eligibleStudentIds.includes(stu.id);
                      return (
                        <label
                          key={stu.id}
                          className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEligibleStudentIds((prev) =>
                                  prev.includes(stu.id)
                                    ? prev.filter((id) => id !== stu.id)
                                    : [...prev, stu.id]
                                )
                              }
                            />
                            <span className="font-semibold text-slate-800">{stu.name}</span>
                            <span className="text-slate-400 font-mono">({stu.nis})</span>
                          </span>
                          <span className="text-[11px] font-bold text-slate-500">
                            {stu.classId}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Schedule, Duration & Time Flexibility Mode */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3 bg-slate-50/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-slate-600" />
                  <span>Pengaturan Waktu &amp; Jadwal Pengerjaan</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsFlexibleSchedule(false);
                      setIsUntimedDuration(false);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      !isFlexibleSchedule && !isUntimedDuration
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    Ditentukan Waktu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFlexibleSchedule(true);
                      setIsUntimedDuration(true);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      isFlexibleSchedule && isUntimedDuration
                        ? 'bg-indigo-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    Bebas Waktu (Kapan Saja)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFlexibleSchedule}
                    onChange={(e) => setIsFlexibleSchedule(e.target.checked)}
                  />
                  <div>
                    <span className="font-bold text-slate-800 block">
                      Bebas Jadwal (Kerjakan Kapan Saja)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Siswa bisa membuka ujian kapan pun selama status Aktif.
                    </span>
                  </div>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isUntimedDuration}
                    onChange={(e) => setIsUntimedDuration(e.target.checked)}
                  />
                  <div>
                    <span className="font-bold text-slate-800 block">
                      Bebas Durasi (Tanpa Batas Timer)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Tidak ada hitung mundur batas waktu pengerjaan.
                    </span>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Waktu Mulai
                  </label>
                  <input
                    type="datetime-local"
                    disabled={isFlexibleSchedule}
                    value={scheduledStart}
                    onChange={(e) => setScheduledStart(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Waktu Selesai
                  </label>
                  <input
                    type="datetime-local"
                    disabled={isFlexibleSchedule}
                    value={scheduledEnd}
                    onChange={(e) => setScheduledEnd(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    disabled={isUntimedDuration}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs tabular-nums disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Token Ujian
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={token}
                      onChange={(e) => setToken(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono text-xs font-bold uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => setToken(generateExamToken())}
                      className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                      title="Acak Token"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Security Switches */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireToken}
                  onChange={(e) => setRequireToken(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Wajib Masukkan Token</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireFullscreen}
                  onChange={(e) => setRequireFullscreen(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Wajib Fullscreen Anti-Curang</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Acak Urutan Soal</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Acak Opsi PG (A-E)</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showResultToStudent}
                  onChange={(e) => setShowResultToStudent(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Tampilkan Skor ke Siswa</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableWebcamSnapshot}
                  onChange={(e) => setEnableWebcamSnapshot(e.target.checked)}
                />
                <span className="font-semibold text-slate-800">Webcam Pengawas Opsional</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Batas Pelanggaran Maksimal
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxViolations}
                  onChange={(e) => setMaxViolations(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Aksi Otomatis Saat Batas Tercapai
                </label>
                <select
                  value={violationAutoAction}
                  onChange={(e) => setViolationAutoAction(e.target.value as ExamAutoAction)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                >
                  <option value="lock">Kunci Ujian (Dibuka Admin/Guru)</option>
                  <option value="auto_submit">Kumpulkan Jawaban Otomatis</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Instruksi Peserta Ujian Remedial
              </label>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingExam}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                {isSavingExam
                  ? 'Menyimpan...'
                  : editingExamId
                  ? 'Simpan Perubahan'
                  : 'Simpan Jadwal Ujian Remedial'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
