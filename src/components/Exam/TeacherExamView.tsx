import React, { useEffect, useMemo, useState } from 'react';
import {
  ExamAttempt,
  ExamAutoAction,
  ExamConfig,
  ExamQuestion,
  ExamStatus,
  ExamSubject,
  LetterheadConfig,
  SchoolClass,
  Student,
  StudentAccountRecord,
  StudentPortalConfig,
  Teacher,
  User,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import {
  DEFAULT_STUDENT_MENUS,
  getUserAllowedMenus,
} from '../../utils/permissions';
import {
  doesQuestionMatchExamTarget,
  extractExamGradeLevel,
  formatSubjectTargetSummary,
  generateExamToken,
  getAvailableGradeLevels,
  getQuestionCategory,
  resolveSubjectEffectiveClassIds,
} from './examUtils';
import { resolveTeacherAssignedSubjects } from '../../utils/subjectAttendance';
import { QuestionBankTab } from './QuestionBankTab';
import { ExamMonitorTab } from './ExamMonitorTab';
import { SubjectManagerTab } from './SubjectManagerTab';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle,
  ClipboardList,
  Copy,
  Edit3,
  Eye,
  GraduationCap,
  Layers,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserCog,
  X,
} from 'lucide-react';

type TeacherExamSubTab =
  | 'ujian'
  | 'mapel'
  | 'bank'
  | 'monitoring'
  | 'nilai'
  | 'akses_ujian';

interface TeacherExamViewProps {
  initialSection?: 'ujian' | 'ujian_soal' | 'ujian_pantau' | 'ujian_rekap' | 'pengaturan_ujian';
  currentUser: User;
  users: User[];
  teachers?: Teacher[];
  examSubjects: ExamSubject[];
  schoolClasses?: SchoolClass[];
  studentAccounts: Record<string, StudentAccountRecord>;
  studentPortalConfig?: StudentPortalConfig;
  questions: ExamQuestion[];
  exams: ExamConfig[];
  attempts: ExamAttempt[];
  students: Student[];
  availableClasses: string[];
  letterhead?: LetterheadConfig;
  onSaveExamSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteExamSubject: (subjectId: string) => Promise<void>;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[], syncExamIds?: string[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onSaveExam: (exam: ExamConfig) => Promise<void>;
  onDeleteExam: (examId: string) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
  onUpdateUser?: (id: string, data: Partial<User>) => Promise<void> | void;
  onSaveStudentPortalConfig?: (cfg: StudentPortalConfig) => Promise<void> | void;
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function TeacherExamView({
  initialSection = 'ujian',
  currentUser,
  users,
  teachers = [],
  examSubjects,
  schoolClasses = [],
  studentAccounts,
  studentPortalConfig,
  questions,
  exams,
  attempts,
  students,
  availableClasses,
  letterhead,
  onSaveExamSubject,
  onDeleteExamSubject,
  onSaveQuestion,
  onBatchSaveQuestions,
  onDeleteQuestion,
  onSaveExam,
  onDeleteExam,
  onSaveAttempt,
  onDeleteAttempt,
  onUpdateUser,
  onSaveStudentPortalConfig,
}: TeacherExamViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const myAllowedMenus = useMemo(() => getUserAllowedMenus(currentUser), [currentUser]);
  const canTeacherViewSchedule = isSuperAdmin || myAllowedMenus.has('ujian');
  const canTeacherManageQuestions =
    isSuperAdmin || myAllowedMenus.has('ujian_soal') || initialSection === 'ujian_soal';
  const canTeacherMonitor =
    isSuperAdmin ||
    myAllowedMenus.has('ujian_pantau') ||
    initialSection === 'ujian_pantau' ||
    initialSection === 'ujian_rekap';

  const sectionToTab = (
    sec: 'ujian' | 'ujian_soal' | 'ujian_pantau' | 'ujian_rekap' | 'pengaturan_ujian'
  ): TeacherExamSubTab => {
    if (sec === 'pengaturan_ujian') return isSuperAdmin ? 'ujian' : 'bank';
    if (sec === 'ujian_soal') return 'bank';
    if (sec === 'ujian_pantau') return 'monitoring';
    if (sec === 'ujian_rekap') return canTeacherMonitor ? 'nilai' : 'bank';
    if (sec === 'ujian') return canTeacherViewSchedule ? 'ujian' : 'bank';
    return 'bank';
  };

  const [activeTab, setActiveTab] = useState<TeacherExamSubTab>(() =>
    sectionToTab(initialSection)
  );
  useEffect(() => {
    setActiveTab(sectionToTab(initialSection));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSection, isSuperAdmin]);

  const [selectedMonitorExamId, setSelectedMonitorExamId] = useState<string>(
    () => exams[0]?.id || ''
  );
  const [monitorSubjectFilter, setMonitorSubjectFilter] = useState<string>('all');
  const [isDark, setIsDark] = useState<boolean>(false);
  const [copiedTokenId, setCopiedTokenId] = useState<string>('');

  const availableLevels = useMemo(
    () => getAvailableGradeLevels(availableClasses, schoolClasses),
    [availableClasses, schoolClasses]
  );

  const regularQuestions = useMemo(
    () => questions.filter((q) => getQuestionCategory(q) === 'reguler'),
    [questions]
  );

  const currentTeacher = useMemo(
    () =>
      currentUser.teacherId
        ? teachers.find((t) => t.id === currentUser.teacherId) || null
        : null,
    [teachers, currentUser.teacherId]
  );

  const teacherIdentityIds = useMemo(() => {
    const ids = new Set<string>([currentUser.id]);
    if (currentUser.teacherId) {
      ids.add(currentUser.teacherId);
      ids.add(`tchacc-${currentUser.teacherId}`);
      users.forEach((u) => {
        if (u.teacherId === currentUser.teacherId) ids.add(u.id);
      });
    }
    return ids;
  }, [currentUser.id, currentUser.teacherId, users]);

  const assignedSubjectNames = useMemo(() => {
    if (isSuperAdmin) {
      return examSubjects.map((s) => s.name).filter(Boolean);
    }
    const set = new Map<string, string>();
    const addName = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!set.has(key)) set.set(key, clean);
    };
    resolveTeacherAssignedSubjects(currentTeacher, teachers, examSubjects, false).forEach(
      addName
    );
    examSubjects
      .filter((s) => s.teacherUserIds.some((id) => teacherIdentityIds.has(id)))
      .forEach((s) => addName(s.name));
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b));
  }, [isSuperAdmin, currentTeacher, teachers, examSubjects, teacherIdentityIds]);

  const assignedSubjectNameSet = useMemo(
    () => new Set(assignedSubjectNames.map((n) => n.trim().toLowerCase())),
    [assignedSubjectNames]
  );

  const assignedSubjects = useMemo(() => {
    if (isSuperAdmin) return examSubjects;
    const byNorm = new Map<string, ExamSubject>();
    examSubjects
      .filter(
        (s) =>
          s.teacherUserIds.some((id) => teacherIdentityIds.has(id)) ||
          assignedSubjectNameSet.has((s.name || '').trim().toLowerCase())
      )
      .forEach((s) => {
        byNorm.set(s.name.trim().toLowerCase(), s);
      });
    assignedSubjectNames.forEach((name) => {
      const k = name.trim().toLowerCase();
      if (k && !byNorm.has(k)) {
        byNorm.set(k, {
          id: `sub-tch-${k}`,
          code: name.slice(0, 6).toUpperCase(),
          name,
          teacherUserIds: [currentUser.id],
          classIds: [],
          createdAt: '',
        });
      }
    });
    return Array.from(byNorm.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [examSubjects, isSuperAdmin, currentUser.id, teacherIdentityIds, assignedSubjectNameSet, assignedSubjectNames]);

  const visibleExams = useMemo(
    () =>
      isSuperAdmin
        ? exams
        : exams.filter((ex) => assignedSubjectNameSet.has((ex.subject || '').trim().toLowerCase())),
    [exams, isSuperAdmin, assignedSubjectNameSet]
  );

  const visibleQuestions = useMemo(
    () =>
      isSuperAdmin
        ? regularQuestions
        : regularQuestions.filter((q) =>
            assignedSubjectNameSet.has((q.subject || '').trim().toLowerCase())
          ),
    [regularQuestions, isSuperAdmin, assignedSubjectNameSet]
  );

  useEffect(() => {
    if (visibleExams.length === 0) {
      if (selectedMonitorExamId) setSelectedMonitorExamId('');
    } else if (!visibleExams.some((e) => e.id === selectedMonitorExamId)) {
      setSelectedMonitorExamId(visibleExams[0].id);
    }
  }, [visibleExams, selectedMonitorExamId]);

  // Guard non-super-admin tabs so they only stay on tabs they are permitted to use
  const allowedSubTabs = useMemo<
    Array<{ id: TeacherExamSubTab; label: string; icon: React.ReactNode }>
  >(() => {
    if (isSuperAdmin) {
      return [
        {
          id: 'ujian',
          label: `Kelola & Buat Ujian (${visibleExams.length})`,
          icon: <ClipboardList className="w-4 h-4" />,
        },
        {
          id: 'mapel',
          label: `Mapel Per Angkatan & Kelas (${examSubjects.length})`,
          icon: <GraduationCap className="w-4 h-4" />,
        },
        {
          id: 'bank',
          label: `Bank Soal (${visibleQuestions.length})`,
          icon: <BookOpen className="w-4 h-4" />,
        },
        {
          id: 'monitoring',
          label: 'Pemantauan Live',
          icon: <Activity className="w-4 h-4" />,
        },
        {
          id: 'nilai',
          label: 'Rekap Hasil Jawaban & Nilai',
          icon: <BarChart3 className="w-4 h-4" />,
        },
        {
          id: 'akses_ujian',
          label: 'Akses Guru & Siswa',
          icon: <UserCog className="w-4 h-4" />,
        },
      ];
    }

    const tabs: Array<{ id: TeacherExamSubTab; label: string; icon: React.ReactNode }> = [];
    if (canTeacherManageQuestions) {
      tabs.push({
        id: 'bank',
        label: `Bank Soal Mapel Ampu (${visibleQuestions.length})`,
        icon: <BookOpen className="w-4 h-4" />,
      });
    }
    if (canTeacherMonitor) {
      tabs.push(
        {
          id: 'monitoring',
          label: 'Pemantauan & Skor Live',
          icon: <Activity className="w-4 h-4" />,
        },
        {
          id: 'nilai',
          label: `Rekap Hasil Jawaban (${visibleExams.length})`,
          icon: <BarChart3 className="w-4 h-4" />,
        }
      );
    }
    if (canTeacherViewSchedule) {
      tabs.push({
        id: 'ujian',
        label: `Daftar Ujian & Token (${visibleExams.length})`,
        icon: <ClipboardList className="w-4 h-4" />,
      });
    }
    return tabs;
  }, [
    isSuperAdmin,
    visibleExams.length,
    examSubjects.length,
    visibleQuestions.length,
    canTeacherManageQuestions,
    canTeacherMonitor,
    canTeacherViewSchedule,
  ]);

  const effectiveActiveTab: TeacherExamSubTab = useMemo(() => {
    if (allowedSubTabs.some((t) => t.id === activeTab)) return activeTab;
    return allowedSubTabs[0]?.id || 'bank';
  }, [allowedSubTabs, activeTab]);

  // Exam create/edit modal state (SUPER ADMIN ONLY)
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(assignedSubjects[0]?.name || '');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(
    '1. Berdoalah sebelum mengerjakan soal.\n2. Dilarang berpindah tab, membuka aplikasi lain, atau menyalin soal.\n3. Pastikan koneksi internet stabil hingga tombol Selesai diklik.'
  );
  const [targetGradeLevels, setTargetGradeLevels] = useState<string[]>([]);
  const [targetClassIds, setTargetClassIds] = useState<string[]>([]);
  const [scheduledStart, setScheduledStart] = useState(() => toLocalDateTimeInput(new Date()));
  const [scheduledEnd, setScheduledEnd] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 2 * 60 * 60 * 1000))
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
  const [showResultToStudent, setShowResultToStudent] = useState(false);
  const [examStatus, setExamStatus] = useState<ExamStatus>('aktif');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [pickerSubjectFilter, setPickerSubjectFilter] = useState('all');
  const [isSavingExam, setIsSavingExam] = useState(false);

  const openCreateExamModal = () => {
    if (!isSuperAdmin) return;
    const firstSub = assignedSubjects[0];
    const defaultSubName = firstSub?.name || '';
    const resolvedClasses = resolveSubjectEffectiveClassIds(
      firstSub,
      availableClasses,
      schoolClasses
    );
    const matchingQs = defaultSubName.trim()
      ? visibleQuestions.filter((q) =>
          doesQuestionMatchExamTarget(
            q,
            {
              subject: defaultSubName,
              examCategory: 'reguler',
              targetClassIds: resolvedClasses,
              targetGradeLevels: firstSub?.gradeLevels || [],
            },
            firstSub,
            availableClasses,
            schoolClasses
          )
        )
      : [];

    setEditingExamId(null);
    setTitle('');
    setSubject(defaultSubName);
    setDescription('');
    setInstructions(
      '1. Berdoalah sebelum mengerjakan soal.\n2. Dilarang berpindah tab, split-screen, atau keluar dari mode layar penuh.\n3. Setiap pelanggaran tercatat real-time di dashboard guru pengawas.'
    );
    setTargetGradeLevels([...(firstSub?.gradeLevels || [])]);
    setTargetClassIds(resolvedClasses);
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
    setShowResultToStudent(Boolean(firstSub?.allowStudentSeeScore));
    setExamStatus('aktif');
    setPickerSubjectFilter(defaultSubName || 'all');
    setSelectedQuestionIds(matchingQs.map((q) => q.id));
    setIsExamModalOpen(true);
  };

  const openEditExamModal = (ex: ExamConfig) => {
    if (!isSuperAdmin) return;
    setEditingExamId(ex.id);
    setTitle(ex.title);
    setSubject(ex.subject);
    setDescription(ex.description || '');
    setInstructions(ex.instructions || '');
    setTargetGradeLevels([...(ex.targetGradeLevels || [])]);
    setTargetClassIds([...(ex.targetClassIds || [])]);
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
    setPickerSubjectFilter(ex.subject || 'all');
    setSelectedQuestionIds([...(ex.questionIds || [])]);
    setIsExamModalOpen(true);
  };

  const handleSaveExamForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    if (!title.trim() || !subject.trim()) return;
    setIsSavingExam(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingExamId ? exams.find((x) => x.id === editingExamId) : undefined;
      const newId =
        editingExamId ||
        sanitizeDocId(`ex-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, 'exm');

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

      const payload: ExamConfig = {
        id: newId,
        title: title.trim(),
        subject: subject.trim(),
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
        questionIds: selectedQuestionIds,
        status: examStatus,
        createdBy: existing?.createdBy || currentUser.id,
        createdByName: existing?.createdByName || currentUser.name,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveExam(payload);
      setSelectedMonitorExamId(payload.id);
      setIsExamModalOpen(false);
    } finally {
      setIsSavingExam(false);
    }
  };

  const filteredPickerQuestions = useMemo(() => {
    if (pickerSubjectFilter === 'all') return visibleQuestions;
    return visibleQuestions.filter((q) => q.subject === pickerSubjectFilter);
  }, [visibleQuestions, pickerSubjectFilter]);

  const pickerSubjects = useMemo(
    () => Array.from(new Set(visibleQuestions.map((q) => q.subject).filter(Boolean))).sort(),
    [visibleQuestions]
  );

  const selectedPointsTotal = useMemo(() => {
    const idSet = new Set(selectedQuestionIds);
    return regularQuestions
      .filter((q) => idSet.has(q.id))
      .reduce((acc, q) => acc + (q.points || 0), 0);
  }, [regularQuestions, selectedQuestionIds]);

  const staffTeachers = useMemo(
    () =>
      users
        .filter((u) => u.role !== 'super_admin' && u.role !== 'siswa' && u.approvalStatus !== 'rejected')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  const studentExamMenuEnabled = useMemo(() => {
    const list = Array.isArray(studentPortalConfig?.allowedStudentMenus)
      ? studentPortalConfig.allowedStudentMenus
      : DEFAULT_STUDENT_MENUS;
    return list.includes('ujian');
  }, [studentPortalConfig]);

  const handleToggleStudentExamAccess = async () => {
    if (!isSuperAdmin || !onSaveStudentPortalConfig) return;
    const baseCfg: StudentPortalConfig = studentPortalConfig || { editableFields: [] };
    const currentList = Array.isArray(baseCfg.allowedStudentMenus)
      ? baseCfg.allowedStudentMenus
      : DEFAULT_STUDENT_MENUS;
    const nextList = currentList.includes('ujian')
      ? currentList.filter((id) => id !== 'ujian')
      : [...currentList, 'ujian'];
    await onSaveStudentPortalConfig({
      ...baseCfg,
      allowedStudentMenus: nextList,
    });
  };

  const handleToggleTeacherExamMenu = async (
    targetUser: User,
    menuId: 'ujian_soal' | 'ujian_pantau'
  ) => {
    if (!isSuperAdmin || !onUpdateUser) return;
    const currentSet = getUserAllowedMenus(targetUser);
    const isEnabled = currentSet.has(menuId);
    const nextMenus = isEnabled
      ? Array.from(currentSet).filter(
          (id) => id !== menuId && (menuId !== 'ujian_pantau' || id !== 'ujian_rekap')
        )
      : [...Array.from(currentSet), menuId];
    await onUpdateUser(targetUser.id, { allowedMenus: nextMenus });
  };

  const wrapperCls = isDark
    ? 'bg-slate-900 text-slate-100 p-4 sm:p-6 rounded-3xl border border-slate-800 space-y-5'
    : 'space-y-5';
  const cardBg = isDark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputCls = isDark
    ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400';

  return (
    <div className={wrapperCls}>
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-emerald-900 via-emerald-950 to-slate-950 text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase inline-flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3" />
              {isSuperAdmin ? 'Pengaturan Ujian Terpadu (Super Admin)' : 'Portal Ujian Guru & Pengawas'}
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-white/10 text-emerald-200 text-[11px] font-bold">
              Anti-Curang Real-Time
            </span>
          </div>
          <h2 className="text-xl font-black mt-1.5">
            {isSuperAdmin
              ? 'Pusat Pengaturan Ujian, Mapel, Bank Soal & Monitoring'
              : 'Bank Soal Mapel Ampu & Pemantauan Ujian Live'}
          </h2>
          <p className="text-xs text-emerald-200/80 mt-0.5">
            {isSuperAdmin
              ? 'Semua menu ujian terkumpul dalam 1 tempat: buat jadwal ujian, kelola mapel per angkatan/per kelas, bank soal, pantau live, rekap nilai, dan akses guru/siswa.'
              : 'Anda dapat menambah/mengelola soal untuk mata pelajaran yang ditugaskan serta memantau pelaksanaan ujian dan nilai siswa. Pembuatan jadwal ujian baru hanya dilakukan oleh Super Admin.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsDark((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={openCreateExamModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Ujian Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {allowedSubTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              effectiveActiveTab === tab.id
                ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-emerald-500/50'
                : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-500'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Dedicated Tab: Mapel (Super Admin) */}
      {isSuperAdmin && effectiveActiveTab === 'mapel' && (
        <SubjectManagerTab
          examSubjects={examSubjects}
          questions={regularQuestions}
          users={users}
          teachers={teachers}
          availableClasses={availableClasses}
          schoolClasses={schoolClasses}
          currentUser={currentUser}
          isDark={isDark}
          onSaveSubject={onSaveExamSubject}
          onDeleteSubject={onDeleteExamSubject}
        />
      )}

      {/* Bank Soal Tab (Guru sees assigned mapel card + QuestionBankTab; Super Admin manages all questions) */}
      {canTeacherManageQuestions && effectiveActiveTab === 'bank' && (
        <div className="space-y-4">
          {!isSuperAdmin && (
            <SubjectManagerTab
              examSubjects={examSubjects}
              questions={regularQuestions}
              users={users}
              teachers={teachers}
              availableClasses={availableClasses}
              schoolClasses={schoolClasses}
              currentUser={currentUser}
              isDark={isDark}
              onSaveSubject={onSaveExamSubject}
              onDeleteSubject={onDeleteExamSubject}
            />
          )}
          <QuestionBankTab
            questions={regularQuestions}
            exams={visibleExams}
            examSubjects={examSubjects}
            assignedSubjectNames={assignedSubjectNames}
            questionCategory="reguler"
            availableClasses={availableClasses}
            schoolClasses={schoolClasses}
            isSuperAdmin={isSuperAdmin}
            currentUserId={currentUser.id}
            currentUserName={currentUser.name}
            isDark={isDark}
            onSaveQuestion={onSaveQuestion}
            onBatchSaveQuestions={onBatchSaveQuestions}
            onDeleteQuestion={onDeleteQuestion}
          />
        </div>
      )}

      {/* Monitoring & Nilai Tab */}
      {canTeacherMonitor &&
        (effectiveActiveTab === 'monitoring' || effectiveActiveTab === 'nilai') && (
        <div className="space-y-4">
          {!isSuperAdmin && effectiveActiveTab === 'nilai' && (
            <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-emerald-500" />
                    <span>Rekap Hasil Jawaban Sesuai Mapel yang Diampu</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Pilih kartu mata pelajaran di bawah untuk melihat rekap jawaban siswa, nilai benar/salah, dan koreksi esai per mapel yang Anda ampu.
                  </p>
                </div>
                {assignedSubjects.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMonitorSubjectFilter('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      monitorSubjectFilter === 'all'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'border-slate-500/30 hover:border-emerald-500'
                    }`}
                  >
                    Semua Mapel Ampu ({assignedSubjects.length})
                  </button>
                )}
              </div>

              {assignedSubjects.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-500 font-semibold">
                  Anda belum ditugaskan sebagai pengampu mata pelajaran oleh Super Admin. Hubungi Super Admin untuk penugasan mapel agar rekapan hasil jawaban muncul di sini.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {assignedSubjects.map((sub) => {
                    const subNorm = sub.name.trim().toLowerCase();
                    const subExams = visibleExams.filter(
                      (ex) => (ex.subject || '').trim().toLowerCase() === subNorm
                    );
                    const subExamIds = new Set(subExams.map((ex) => ex.id));
                    const subAttempts = attempts.filter((a) => subExamIds.has(a.examId));
                    const workedAttempts = subAttempts.filter(
                      (a) =>
                        a.status === 'selesai' ||
                        a.startedAt ||
                        Object.keys(a.answers || {}).length > 0
                    );
                    const avgScore =
                      workedAttempts.length > 0
                        ? Math.round(
                            (workedAttempts.reduce(
                              (sum, a) => sum + (a.finalGradePercent || 0),
                              0
                            ) /
                              workedAttempts.length) *
                              10
                          ) / 10
                        : null;
                    const isPicked =
                      monitorSubjectFilter.trim().toLowerCase() === subNorm;

                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setMonitorSubjectFilter(sub.name);
                          if (subExams[0]) setSelectedMonitorExamId(subExams[0].id);
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          isPicked
                            ? 'bg-emerald-500/15 border-emerald-500 ring-1 ring-emerald-500'
                            : 'border-slate-500/20 hover:border-emerald-500/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-xs truncate">{sub.name}</span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold shrink-0">
                            {subExams.length} Ujian
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1 truncate">
                          {formatSubjectTargetSummary(sub, availableClasses, schoolClasses)}
                        </p>
                        <div className="flex items-center justify-between text-[11px] font-mono mt-2 pt-2 border-t border-slate-500/15">
                          <span className="text-slate-400">
                            {workedAttempts.length} Jawaban Masuk
                          </span>
                          <span className="font-bold text-emerald-500">
                            {avgScore !== null ? `Rata: ${avgScore}` : 'Belum ada nilai'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <ExamMonitorTab
            exams={visibleExams}
            selectedExamId={selectedMonitorExamId || visibleExams[0]?.id || ''}
            onSelectExamId={setSelectedMonitorExamId}
            questions={questions}
            attempts={attempts}
            students={students}
            examSubjects={examSubjects}
            schoolClasses={schoolClasses}
            studentAccounts={studentAccounts}
            letterhead={letterhead}
            currentUserName={currentUser.name}
            isSuperAdmin={isSuperAdmin}
            assignedSubjectNames={assignedSubjectNames}
            externalSubjectFilter={monitorSubjectFilter}
            onExternalSubjectFilterChange={setMonitorSubjectFilter}
            isDark={isDark}
            initialSubTab={effectiveActiveTab === 'nilai' ? 'nilai' : 'monitoring'}
            onSaveExam={onSaveExam}
            onSaveAttempt={onSaveAttempt}
            onDeleteAttempt={onDeleteAttempt}
          />
        </div>
      )}

      {/* Super Admin Quick Access Control Tab (Guru & Siswa Exam Menus) */}
      {isSuperAdmin && effectiveActiveTab === 'akses_ujian' && (
        <div className="space-y-4">
          <div className={`p-4 sm:p-5 rounded-2xl border shadow-xs space-y-3 ${cardBg}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>Kontrol Akses Ujian Portal Siswa &amp; Kebijakan Guru</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pembuatan/penambahan ujian baru hanya dapat dilakukan oleh Super Admin. Guru secara default hanya memiliki menu Tambah Soal dan Pemantauan.
                </p>
              </div>
              {onSaveStudentPortalConfig && (
                <button
                  type="button"
                  onClick={handleToggleStudentExamAccess}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                    studentExamMenuEnabled
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {studentExamMenuEnabled
                    ? 'Menu Ujian Siswa: AKTIF (Klik untuk Nonaktifkan)'
                    : 'Menu Ujian Siswa: NONAKTIF (Klik untuk Aktifkan)'}
                </button>
              )}
            </div>
          </div>

          <div className={`p-4 sm:p-5 rounded-2xl border shadow-xs space-y-3 ${cardBg}`}>
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <UserCog className="w-4 h-4 text-emerald-500" />
              <span>Hak Akses Menu Ujian Per Guru / Wali Kelas ({staffTeachers.length})</span>
            </h3>
            {staffTeachers.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada akun guru/wali kelas terdaftar.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-500/20">
                <table className="w-full text-xs text-left">
                  <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                    <tr className="border-b border-slate-500/20 font-bold">
                      <th className="p-3">Nama Guru / Walas</th>
                      <th className="p-3">Peran</th>
                      <th className="p-3">Mapel Diampu</th>
                      <th className="p-3 text-center">Tambah &amp; Kelola Soal</th>
                      <th className="p-3 text-center">Pemantauan &amp; Rekap</th>
                      <th className="p-3 text-center">Buat Ujian Baru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-500/15">
                    {staffTeachers.map((u) => {
                      const menuSet = getUserAllowedMenus(u);
                      const teacherSubs = examSubjects.filter((s) => s.teacherUserIds.includes(u.id));
                      return (
                        <tr key={u.id} className="hover:bg-slate-500/5">
                          <td className="p-3 font-bold">
                            {u.name}
                            <span className="block text-[10px] font-mono text-slate-400">
                              @{u.username}
                            </span>
                          </td>
                          <td className="p-3 uppercase text-[10px] font-extrabold text-slate-400">
                            {u.role.replace('_', ' ')}
                            {u.assignedClassId ? ` · ${u.assignedClassId}` : ''}
                          </td>
                          <td className="p-3">
                            {teacherSubs.length === 0 ? (
                              <span className="text-[11px] text-amber-500 font-semibold">
                                Belum ditugaskan di Kelola Mapel
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {teacherSubs.map((s) => (
                                  <span
                                    key={s.id}
                                    className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold"
                                  >
                                    {s.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={menuSet.has('ujian_soal')}
                              onChange={() => handleToggleTeacherExamMenu(u, 'ujian_soal')}
                              className="rounded text-emerald-600 cursor-pointer w-4 h-4"
                            />
                          </td>
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={menuSet.has('ujian_pantau')}
                              onChange={() => handleToggleTeacherExamMenu(u, 'ujian_pantau')}
                              className="rounded text-emerald-600 cursor-pointer w-4 h-4"
                            />
                          </td>
                          <td className="p-3 text-center">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-500/15 text-slate-400 text-[10px] font-bold">
                              <Lock className="w-3 h-3" />
                              Khusus Super Admin
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Exam Schedule List Tab */}
      {canTeacherViewSchedule && effectiveActiveTab === 'ujian' && (
        <>
          {!isSuperAdmin && (
            <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-600 font-semibold flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Mode Lihat &amp; Token Guru: Penambahan, pengeditan, dan penghapusan jadwal ujian hanya dapat dilakukan oleh Super Admin.
              </span>
            </div>
          )}

          {visibleExams.length === 0 ? (
            <div className={`p-10 rounded-2xl border text-center space-y-3 ${cardBg}`}>
              <CalendarClock className="w-10 h-10 text-emerald-600 mx-auto" />
              <h3 className="text-base font-extrabold">
                {assignedSubjects.length === 0
                  ? 'Belum Ada Mata Pelajaran yang Tersedia'
                  : 'Belum Ada Ujian Online'}
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {isSuperAdmin
                  ? assignedSubjects.length === 0
                    ? 'Silakan tambahkan Mata Pelajaran per angkatan atau per kelas di tab Mapel terlebih dahulu sebelum membuat jadwal ujian.'
                    : 'Klik "Buat Ujian Baru" untuk mengatur jadwal, kelas/angkatan target, token ujian, dan batas pelanggaran anti-curang.'
                  : 'Belum ada jadwal ujian yang dibuat Super Admin untuk mata pelajaran yang Anda ampu.'}
              </p>
              {isSuperAdmin && assignedSubjects.length > 0 && (
                <button
                  type="button"
                  onClick={openCreateExamModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Ujian Pertama</span>
                </button>
              )}
              {isSuperAdmin && assignedSubjects.length === 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('mapel')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>Buka Kelola Mapel</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {visibleExams.map((ex) => {
                const exAttempts = attempts.filter((a) => a.examId === ex.id);
                const liveCount = exAttempts.filter(
                  (a) => a.status === 'sedang_mengerjakan' || a.status === 'online'
                ).length;
                const lockedCount = exAttempts.filter((a) => a.status === 'terkunci').length;
                const matchedSub = examSubjects.find((s) => s.name === ex.subject);
                const targetDisplay =
                  (ex.targetGradeLevels || []).length > 0
                    ? `Angkatan ${ex.targetGradeLevels?.join(', ')}${
                        ex.targetClassIds.length > 0
                          ? ` (${ex.targetClassIds.join(', ')})`
                          : ''
                      }`
                    : ex.targetClassIds.length > 0
                    ? ex.targetClassIds.join(', ')
                    : matchedSub
                    ? formatSubjectTargetSummary(matchedSub, availableClasses, schoolClasses)
                    : 'Semua Kelas';

                return (
                  <div
                    key={ex.id}
                    className={`p-5 rounded-2xl border shadow-xs flex flex-col justify-between gap-4 ${cardBg}`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                ex.status === 'aktif'
                                  ? 'bg-emerald-500/20 text-emerald-500'
                                  : ex.status === 'selesai'
                                  ? 'bg-indigo-500/20 text-indigo-500'
                                  : 'bg-slate-500/20 text-slate-400'
                              }`}
                            >
                              {ex.status}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 text-[10px] font-bold">
                              {ex.subject}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-400 text-[10px] font-mono font-bold">
                              {ex.questionIds.length} Soal · {ex.durationMinutes} mnt
                            </span>
                          </div>
                          <h3 className="text-base font-extrabold">{ex.title}</h3>
                        </div>

                        {isSuperAdmin && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditExamModal(ex)}
                              className="p-1.5 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-emerald-500 cursor-pointer"
                              title="Edit Ujian"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteExam(ex.id)}
                              className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 cursor-pointer"
                              title="Hapus Ujian"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="p-2 rounded-xl border border-slate-500/20">
                          <span className="text-slate-400 block">Target Peserta</span>
                          <span className="font-bold">{targetDisplay}</span>
                        </div>
                        <div className="p-2 rounded-xl border border-slate-500/20 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-slate-400 block">Token Ujian</span>
                            <span
                              className={`font-mono font-black ${
                                ex.requireToken ? 'text-emerald-500' : 'text-amber-500'
                              }`}
                            >
                              {ex.requireToken ? ex.token : 'Token Dibuka'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {ex.requireToken && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(ex.token).catch(() => {});
                                  setCopiedTokenId(ex.id);
                                  setTimeout(() => setCopiedTokenId(''), 1500);
                                }}
                                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
                                title="Salin Token"
                              >
                                {copiedTokenId === ex.id ? (
                                  <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onSaveExam({
                                  ...ex,
                                  token: generateExamToken(),
                                  requireToken: true,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              className="p-1.5 rounded-lg hover:bg-slate-500/15 text-slate-400 hover:text-amber-500 cursor-pointer"
                              title="Acak Token Baru"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveExam({
                                  ...ex,
                                  requireToken: !ex.requireToken,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                ex.requireToken
                                  ? 'bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25'
                                  : 'bg-amber-500/15 text-amber-500 hover:bg-amber-500/25'
                              }`}
                              title="Buka atau Wajibkan Proteksi Token"
                            >
                              {ex.requireToken ? 'Buka Token' : 'Wajibkan'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                          Batas {ex.maxViolations}x (
                          {ex.violationAutoAction === 'lock' ? 'Kunci' : 'Auto-Submit'})
                        </span>
                        {ex.requireFullscreen && <span>· Wajib Fullscreen</span>}
                        {ex.shuffleQuestions && <span>· Acak Soal</span>}
                        {ex.enableWebcamSnapshot && <span>· Snapshot Webcam</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-500/15">
                      <div className="text-[11px] font-bold flex items-center gap-2">
                        <span className="text-emerald-500">{liveCount} Aktif</span>
                        <span className="text-rose-500">{lockedCount} Terkunci</span>
                        <span className="text-slate-400">{exAttempts.length} Masuk</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              onSaveExam({
                                ...ex,
                                status: ex.status === 'aktif' ? 'selesai' : 'aktif',
                                updatedAt: new Date().toISOString(),
                              })
                            }
                            className="px-3 py-1.5 rounded-xl border border-slate-500/30 text-[11px] font-bold cursor-pointer hover:border-emerald-500"
                          >
                            {ex.status === 'aktif' ? 'Akhiri Ujian' : 'Aktifkan'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMonitorExamId(ex.id);
                            setActiveTab('monitoring');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Pantau Live</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal Buat / Edit Ujian (SUPER ADMIN ONLY) */}
      {isSuperAdmin && isExamModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
              <h3 className="text-base font-extrabold">
                {editingExamId ? 'Edit Konfigurasi Ujian' : 'Buat Ujian Online Baru (Khusus Super Admin)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsExamModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExamForm} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Judul Ujian *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Penilaian Akhir Semester Matematika XII"
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Mata Pelajaran *</label>
                  {assignedSubjects.length > 0 ? (
                    <select
                      required
                      value={subject}
                      onChange={(e) => {
                        const nextSub = e.target.value;
                        setSubject(nextSub);
                        const matched = examSubjects.find((s) => s.name === nextSub);
                        if (!editingExamId) {
                          const nextClasses = matched
                            ? resolveSubjectEffectiveClassIds(
                                matched,
                                availableClasses,
                                schoolClasses
                              )
                            : targetClassIds;
                          const nextGrades = matched ? [...(matched.gradeLevels || [])] : targetGradeLevels;
                          if (matched) {
                            setTargetGradeLevels(nextGrades);
                            setTargetClassIds(nextClasses);
                            setShowResultToStudent(Boolean(matched.allowStudentSeeScore));
                          }
                          setPickerSubjectFilter(nextSub);
                          setSelectedQuestionIds(
                            visibleQuestions
                              .filter((q) =>
                                doesQuestionMatchExamTarget(
                                  q,
                                  {
                                    subject: nextSub,
                                    examCategory: 'reguler',
                                    targetClassIds: nextClasses,
                                    targetGradeLevels: nextGrades,
                                  },
                                  matched,
                                  availableClasses,
                                  schoolClasses
                                )
                              )
                              .map((q) => q.id)
                          );
                        }
                      }}
                      className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                    >
                      {assignedSubjects.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-[11px] font-bold text-amber-500">
                      Belum ada mapel terdaftar. Atur di tab Mapel terlebih dahulu.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">Jadwal Mulai</label>
                  <input
                    type="datetime-local"
                    value={scheduledStart}
                    onChange={(e) => setScheduledStart(e.target.value)}
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Jadwal Selesai</label>
                  <input
                    type="datetime-local"
                    value={scheduledEnd}
                    onChange={(e) => setScheduledEnd(e.target.value)}
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Durasi (Menit)</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className={`w-full px-3 py-2 border rounded-xl font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Status Ujian</label>
                  <select
                    value={examStatus}
                    onChange={(e) => setExamStatus(e.target.value as ExamStatus)}
                    className={`w-full px-3 py-2 border rounded-xl font-bold ${inputCls}`}
                  >
                    <option value="draft">Draft (Tersembunyi)</option>
                    <option value="aktif">Aktif (Bisa Dikerjakan)</option>
                    <option value="selesai">Selesai (Ditutup)</option>
                  </select>
                </div>
              </div>

              {/* Token & Anti-Cheat */}
              <div className="p-3.5 rounded-xl border border-emerald-500/30 space-y-3">
                <p className="font-extrabold uppercase tracking-wider text-[11px] text-emerald-500">
                  Token Ujian &amp; Aturan Anti-Curang
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Token Ujian</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={token}
                        onChange={(e) => setToken(e.target.value.toUpperCase())}
                        className={`flex-1 px-3 py-1.5 border rounded-xl font-mono font-bold uppercase ${inputCls}`}
                      />
                      <button
                        type="button"
                        onClick={() => setToken(generateExamToken())}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold cursor-pointer"
                        title="Acak Token Baru"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Batas Maksimal Pelanggaran</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={maxViolations}
                      onChange={(e) => setMaxViolations(Number(e.target.value))}
                      className={`w-full px-3 py-1.5 border rounded-xl font-mono font-bold ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Aksi Saat Mencapai Batas</label>
                    <select
                      value={violationAutoAction}
                      onChange={(e) => setViolationAutoAction(e.target.value as ExamAutoAction)}
                      className={`w-full px-3 py-1.5 border rounded-xl font-semibold ${inputCls}`}
                    >
                      <option value="lock">Kunci Ujian (Perlu Buka Kunci Guru)</option>
                      <option value="auto_submit">Otomatis Kumpulkan (Auto-Submit)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  {[
                    { checked: requireToken, set: setRequireToken, label: 'Wajib Masukkan Token' },
                    { checked: requireFullscreen, set: setRequireFullscreen, label: 'Wajib Mode Fullscreen' },
                    { checked: shuffleQuestions, set: setShuffleQuestions, label: 'Acak Urutan Soal' },
                    { checked: shuffleOptions, set: setShuffleOptions, label: 'Acak Opsi PG' },
                    { checked: showResultToStudent, set: setShowResultToStudent, label: 'Tampilkan Skor PG ke Siswa' },
                    {
                      checked: enableWebcamSnapshot,
                      set: setEnableWebcamSnapshot,
                      label: 'Opsional Snapshot Webcam Berkala',
                    },
                  ].map((opt) => (
                    <label key={opt.label} className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={opt.checked}
                        onChange={(e) => opt.set(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Target Angkatan & Target Classes */}
              <div className="p-3.5 rounded-xl border border-slate-500/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold">
                    Target Angkatan &amp; Kelas Peserta Ujian (kosongkan = Semua Kelas)
                  </label>
                  {(targetGradeLevels.length > 0 || targetClassIds.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTargetGradeLevels([]);
                        setTargetClassIds([]);
                      }}
                      className="text-emerald-500 font-bold hover:underline cursor-pointer"
                    >
                      Pilih Semua Kelas
                    </button>
                  )}
                </div>

                {/* Per Angkatan quick selector */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-indigo-500 mr-1 inline-flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" />
                    Per Angkatan:
                  </span>
                  {availableLevels.map((lvl) => {
                    const active = targetGradeLevels.includes(lvl);
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          const nextLevels = active
                            ? targetGradeLevels.filter((g) => g !== lvl)
                            : [...targetGradeLevels, lvl];
                          setTargetGradeLevels(nextLevels);
                          const lvlClasses = availableClasses.filter(
                            (cls) => extractExamGradeLevel(cls, schoolClasses) === lvl
                          );
                          setTargetClassIds((prev) =>
                            active
                              ? prev.filter((c) => !lvlClasses.includes(c))
                              : Array.from(new Set([...prev, ...lvlClasses]))
                          );
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold cursor-pointer ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-indigo-500/30 text-indigo-500 hover:bg-indigo-500/10'
                        }`}
                      >
                        Angkatan {lvl}
                      </button>
                    );
                  })}
                </div>

                {/* Per Kelas */}
                <div className="flex flex-wrap gap-1.5">
                  {availableClasses.map((cls) => {
                    const active = targetClassIds.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() =>
                          setTargetClassIds((prev) =>
                            active ? prev.filter((c) => c !== cls) : [...prev, cls]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          active
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'border-slate-400/30 opacity-75'
                        }`}
                      >
                        {cls}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Instruksi Sebelum Ujian</label>
                <textarea
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                />
              </div>

              {/* Question Picker */}
              <div className="p-3.5 rounded-xl border border-slate-500/25 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-extrabold">
                      Pilih Soal dari Bank Soal ({selectedQuestionIds.length} terpilih · Total{' '}
                      {selectedPointsTotal} Poin)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={pickerSubjectFilter}
                      onChange={(e) => setPickerSubjectFilter(e.target.value)}
                      className={`px-2.5 py-1 border rounded-lg text-[11px] ${inputCls}`}
                    >
                      <option value="all">Semua Mapel</option>
                      {pickerSubjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedQuestionIds(filteredPickerQuestions.map((q) => q.id))
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 font-bold cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQuestionIds([])}
                      className="px-2.5 py-1 rounded-lg bg-slate-500/15 text-slate-400 font-bold cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                {filteredPickerQuestions.length === 0 ? (
                  <p className="text-[11px] text-amber-500 font-semibold">
                    Bank Soal belum memiliki soal untuk mapel ini. Tambahkan soal di tab Bank Soal terlebih dahulu.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto border border-slate-500/20 rounded-xl divide-y divide-slate-500/15">
                    {filteredPickerQuestions.map((q) => {
                      const picked = selectedQuestionIds.includes(q.id);
                      return (
                        <label
                          key={q.id}
                          className="p-2.5 flex items-start gap-2.5 cursor-pointer hover:bg-slate-500/5"
                        >
                          <input
                            type="checkbox"
                            checked={picked}
                            onChange={() =>
                              setSelectedQuestionIds((prev) =>
                                picked ? prev.filter((id) => id !== q.id) : [...prev, q.id]
                              )
                            }
                            className="mt-0.5 rounded text-emerald-600"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase">
                              <span className="text-emerald-500">{q.subject}</span>
                              <span>· {q.type}</span>
                              <span>· {q.points} poin</span>
                            </div>
                            <p className="text-xs line-clamp-1 font-medium">{q.prompt}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsExamModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingExam || !subject.trim() || assignedSubjects.length === 0}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isSavingExam ? 'Menyimpan...' : 'Simpan Ujian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
