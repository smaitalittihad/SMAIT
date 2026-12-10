import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExamAttempt,
  ExamAttemptStatus,
  ExamConfig,
  ExamQuestion,
  ExamSubject,
  LetterheadConfig,
  SchoolClass,
  Student,
  StudentAccountRecord,
} from '../../types';
import { ExportService } from '../../services/exportService';
import {
  computeHorizontalExamMatrix,
  computeRemainingSeconds,
  doesClassMatchExam,
  doesClassMatchExamSubject,
  formatCountdown,
  generateExamToken,
  getSuspicionLevel,
  gradeAttempt,
  isQuestionAnswerCorrect,
  resolveEffectiveAttemptStatus,
} from './examUtils';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  KeyRound,
  Lock,
  MessageSquareWarning,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Unlock,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface ExamMonitorTabProps {
  exams: ExamConfig[];
  selectedExamId: string;
  onSelectExamId: (id: string) => void;
  questions: ExamQuestion[];
  attempts: ExamAttempt[];
  students: Student[];
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
  studentAccounts?: Record<string, StudentAccountRecord>;
  letterhead?: LetterheadConfig;
  currentUserName: string;
  isSuperAdmin?: boolean;
  assignedSubjectNames?: string[];
  externalSubjectFilter?: string;
  onExternalSubjectFilterChange?: (subject: string) => void;
  isDark: boolean;
  initialSubTab?: 'monitoring' | 'nilai';
  onSaveExam?: (exam: ExamConfig) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

function formatQuestionAnswerDisplay(question: ExamQuestion, rawAnswer?: string): string {
  const ans = (rawAnswer || '').trim();
  if (!ans) return '(Tidak dijawab)';
  if (question.type === 'pg' && Array.isArray(question.options) && question.options.length > 0) {
    const upper = ans.toUpperCase();
    const idx = OPTION_LETTERS.indexOf(upper);
    if (idx >= 0 && question.options[idx]) {
      return `${upper}. ${question.options[idx]}`;
    }
  }
  return ans;
}

const PORTAL_ONLINE_WINDOW_MS = 45_000;

const STATUS_BADGES: Record<
  ExamAttemptStatus,
  { label: string; cls: string }
> = {
  belum_login: {
    label: 'Belum Mulai',
    cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
  },
  online: {
    label: 'Online',
    cls: 'bg-sky-500/15 text-sky-500 border-sky-500/30',
  },
  sedang_mengerjakan: {
    label: 'Sedang Mengerjakan',
    cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  },
  selesai: {
    label: 'Selesai',
    cls: 'bg-indigo-500/15 text-indigo-500 border-indigo-500/30',
  },
  terkunci: {
    label: 'Terkunci',
    cls: 'bg-rose-500/20 text-rose-500 border-rose-500/40',
  },
  offline: {
    label: 'Offline / Putus',
    cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
  },
};

export function ExamMonitorTab({
  exams,
  selectedExamId,
  onSelectExamId,
  questions,
  attempts,
  students,
  examSubjects = [],
  schoolClasses = [],
  studentAccounts = {},
  letterhead,
  currentUserName,
  isSuperAdmin = true,
  assignedSubjectNames,
  externalSubjectFilter,
  onExternalSubjectFilterChange,
  isDark,
  initialSubTab = 'monitoring',
  onSaveExam,
  onSaveAttempt,
  onDeleteAttempt,
}: ExamMonitorTabProps) {
  const [subTab, setSubTab] = useState<'monitoring' | 'nilai'>(initialSubTab);
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const [recapDisplayMode, setRecapDisplayMode] = useState<'tabel' | 'lembar'>('tabel');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [subjectFilter, setSubjectFilter] = useState<string>(
    () => externalSubjectFilter ?? 'all'
  );
  useEffect(() => {
    if (externalSubjectFilter !== undefined) {
      setSubjectFilter(externalSubjectFilter);
    }
  }, [externalSubjectFilter]);

  const [searchTerm, setSearchTerm] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [violationFilter, setViolationFilter] = useState<'all' | 'any' | 'critical'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'violations' | 'suspicion' | 'progress' | 'score'>(
    'violations'
  );
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    studentName: string;
    message: string;
    severity: string;
  } | null>(null);

  // Action Modals
  const [warningTarget, setWarningTarget] = useState<ExamAttempt | null>(null);
  const [warningText, setWarningText] = useState('');
  const [extraTimeTarget, setExtraTimeTarget] = useState<ExamAttempt | null>(null);
  const [extraMinutesInput, setExtraMinutesInput] = useState(10);
  const [logTargetId, setLogTargetId] = useState<string | null>(null);
  const [gradingTargetId, setGradingTargetId] = useState<string | null>(null);
  const [essayDraftScores, setEssayDraftScores] = useState<Record<string, number>>({});
  const [essayDraftNotes, setEssayDraftNotes] = useState<Record<string, string>>({});
  const [confirmForceSubmit, setConfirmForceSubmit] = useState<ExamAttempt | null>(null);

  const normSub = (s: string) => (s || '').trim().toLowerCase();

  const availableSubjectNames = useMemo(() => {
    if (!isSuperAdmin && assignedSubjectNames) {
      return [...assignedSubjectNames].filter(Boolean).sort();
    }
    return Array.from(
      new Set([...examSubjects.map((s) => s.name), ...exams.map((e) => e.subject)])
    )
      .filter(Boolean)
      .sort();
  }, [examSubjects, exams, isSuperAdmin, assignedSubjectNames]);

  const filteredExams = useMemo(
    () =>
      subjectFilter === 'all'
        ? exams
        : exams.filter((e) => normSub(e.subject) === normSub(subjectFilter)),
    [exams, subjectFilter]
  );

  const selectedExam = useMemo(
    () => filteredExams.find((e) => e.id === selectedExamId) || filteredExams[0] || null,
    [filteredExams, selectedExamId]
  );

  // Live 2-second UI clock for countdown & heartbeat offline detection
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);

  const examQuestions = useMemo(() => {
    if (!selectedExam) return [];
    const qMap = new Map(questions.map((q) => [q.id, q]));
    return selectedExam.questionIds
      .map((id) => qMap.get(id))
      .filter((q): q is ExamQuestion => Boolean(q));
  }, [selectedExam, questions]);

  const targetStudents = useMemo(() => {
    const activeStudents = students.filter((s) => s.status === 'aktif');
    if (selectedExam) {
      const matchedSub = examSubjects.find((sub) => sub.name === selectedExam.subject);
      return activeStudents.filter((s) =>
        doesClassMatchExam(s.classId, selectedExam, matchedSub, schoolClasses)
      );
    }
    if (subjectFilter !== 'all') {
      const matchedSub = examSubjects.find((sub) => sub.name === subjectFilter);
      if (matchedSub) {
        return activeStudents.filter((s) =>
          doesClassMatchExamSubject(s.classId, matchedSub, schoolClasses)
        );
      }
    }
    return activeStudents;
  }, [selectedExam, students, examSubjects, schoolClasses, subjectFilter]);

  const examAttempts = useMemo(() => {
    if (!selectedExam) return [];
    return attempts.filter((a) => a.examId === selectedExam.id);
  }, [attempts, selectedExam]);

  // Real-time violation audio chime & toast detector
  const prevViolationCountsRef = useRef<Record<string, number>>({});
  const isInitializedCountsRef = useRef(false);

  useEffect(() => {
    if (!selectedExam) return;
    if (!isInitializedCountsRef.current) {
      const init: Record<string, number> = {};
      examAttempts.forEach((a) => {
        init[a.id] = a.violationsCount || 0;
      });
      prevViolationCountsRef.current = init;
      isInitializedCountsRef.current = true;
      return;
    }

    for (const att of examAttempts) {
      const prevCount = prevViolationCountsRef.current[att.id] || 0;
      const curCount = att.violationsCount || 0;
      if (curCount > prevCount) {
        const latest = att.violations[att.violations.length - 1];
        setLiveToast({
          id: `${att.id}-${curCount}`,
          studentName: `${att.studentName} (${att.classId})`,
          message: latest
            ? `${latest.label}: ${latest.detail}`
            : `Pelanggaran terdeteksi (#${curCount})`,
          severity: latest?.severity || 'berat',
        });

        if (soundEnabled) {
          try {
            const AudioCtx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
            if (AudioCtx) {
              const ctx = new AudioCtx();
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.type = 'triangle';
              osc.frequency.setValueAtTime(920, ctx.currentTime);
              osc.frequency.setValueAtTime(640, ctx.currentTime + 0.14);
              gain.gain.setValueAtTime(0.08, ctx.currentTime);
              gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.start();
              osc.stop(ctx.currentTime + 0.36);
            }
          } catch {
            // Ignore autoplay restriction
          }
        }
      }
      prevViolationCountsRef.current[att.id] = curCount;
    }
  }, [examAttempts, selectedExam, soundEnabled]);

  useEffect(() => {
    isInitializedCountsRef.current = false;
    prevViolationCountsRef.current = {};
  }, [selectedExam?.id]);

  const rows = useMemo(() => {
    if (!selectedExam) return [];
    const attemptMap = new Map(examAttempts.map((a) => [a.studentId, a]));

    const matrixList = computeHorizontalExamMatrix(
      examQuestions,
      examAttempts,
      targetStudents,
      nowMs
    );
    const matrixMap = new Map(matrixList.map((m) => [m.studentId, m]));
    const qMap = new Map(examQuestions.map((q) => [q.id, q]));

    const combined = targetStudents.map((stu) => {
      const att = attemptMap.get(stu.id);
      const matrixRow = matrixMap.get(stu.id);
      const effectiveStatus = resolveEffectiveAttemptStatus(att, nowMs);
      const portalAcc = studentAccounts[stu.id];
      const isPortalOnline =
        effectiveStatus === 'sedang_mengerjakan' ||
        effectiveStatus === 'online' ||
        Boolean(
          portalAcc?.isOnline &&
            (!portalAcc.lastSeenAt || nowMs - Date.parse(portalAcc.lastSeenAt) < PORTAL_ONLINE_WINDOW_MS)
        );
      const hasWorked = Boolean(matrixRow?.hasWorked);
      const answeredCount = att
        ? examQuestions.filter((q) => Boolean((att.answers[q.id] || '').trim())).length
        : 0;
      const remainingSeconds =
        selectedExam.isUntimedDuration
          ? Number.MAX_SAFE_INTEGER
          : effectiveStatus === 'selesai'
          ? 0
          : att?.startedAt
          ? computeRemainingSeconds(selectedExam, att, nowMs)
          : selectedExam.durationMinutes * 60;
      const graded = hasWorked && att
        ? gradeAttempt(examQuestions, att.answers, att.manualScores)
        : null;
      const latestViolation =
        att && att.violations && att.violations.length > 0
          ? att.violations[att.violations.length - 1]
          : null;

      const currentQNum = att?.currentQuestionNumber || (hasWorked ? 1 : undefined);
      const currentQObj =
        (att?.currentQuestionId ? qMap.get(att.currentQuestionId) : undefined) ||
        (currentQNum ? examQuestions[currentQNum - 1] : undefined);

      return {
        student: stu,
        attempt: att,
        hasWorked,
        matrixRow,
        currentQNum,
        currentQObj,
        isPortalOnline,
        portalAcc,
        effectiveStatus,
        answeredCount,
        totalQuestions: examQuestions.length,
        remainingSeconds,
        violationsCount: att?.violationsCount || 0,
        totalAwaySeconds: att?.totalAwaySeconds || 0,
        suspicionScore: att?.suspicionScore || 0,
        latestViolation,
        graded,
        liveGradePercent: graded ? graded.finalGradePercent : 0,
        liveTotalScore: graded ? graded.totalScore : 0,
        liveMaxScore: graded ? graded.maxPossibleScore : 0,
      };
    });

    const kw = searchTerm.trim().toLowerCase();
    const filtered = combined.filter((r) => {
      if (classFilter !== 'all' && r.student.classId !== classFilter) return false;
      if (selectedStudentId !== 'all' && r.student.id !== selectedStudentId) return false;
      if (statusFilter === 'portal_online' && !r.isPortalOnline) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'portal_online' &&
        r.effectiveStatus !== statusFilter
      ) {
        return false;
      }
      if (violationFilter === 'any' && r.violationsCount === 0) return false;
      if (
        violationFilter === 'critical' &&
        r.violationsCount < selectedExam.maxViolations &&
        r.effectiveStatus !== 'terkunci'
      ) {
        return false;
      }
      if (
        kw &&
        !r.student.name.toLowerCase().includes(kw) &&
        !r.student.nis.toLowerCase().includes(kw) &&
        !r.student.classId.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'violations') {
        if (b.violationsCount !== a.violationsCount) return b.violationsCount - a.violationsCount;
        return b.suspicionScore - a.suspicionScore;
      }
      if (sortBy === 'suspicion') return b.suspicionScore - a.suspicionScore;
      if (sortBy === 'progress') return b.answeredCount - a.answeredCount;
      if (sortBy === 'score') return b.liveGradePercent - a.liveGradePercent;
      return a.student.name.localeCompare(b.student.name);
    });

    return filtered;
  }, [
    selectedExam,
    targetStudents,
    examAttempts,
    examQuestions,
    studentAccounts,
    nowMs,
    searchTerm,
    classFilter,
    selectedStudentId,
    statusFilter,
    violationFilter,
    sortBy,
  ]);

  const kpi = useMemo(() => {
    const counts = {
      total: targetStudents.length,
      portalOnline: 0,
      mengerjakan: 0,
      selesai: 0,
      terkunci: 0,
      offline: 0,
      belumLogin: 0,
      pelanggaranTotal: 0,
    };
    const attMap = new Map(examAttempts.map((a) => [a.studentId, a]));
    targetStudents.forEach((s) => {
      const a = attMap.get(s.id);
      const eff = resolveEffectiveAttemptStatus(a, nowMs);
      const portalAcc = studentAccounts[s.id];
      const portalOnline =
        eff === 'sedang_mengerjakan' ||
        eff === 'online' ||
        Boolean(
          portalAcc?.isOnline &&
            (!portalAcc.lastSeenAt || nowMs - Date.parse(portalAcc.lastSeenAt) < PORTAL_ONLINE_WINDOW_MS)
        );
      if (portalOnline) counts.portalOnline += 1;
      if (eff === 'sedang_mengerjakan' || eff === 'online') counts.mengerjakan += 1;
      else if (eff === 'selesai') counts.selesai += 1;
      else if (eff === 'terkunci') counts.terkunci += 1;
      else if (eff === 'offline') counts.offline += 1;
      else counts.belumLogin += 1;
      counts.pelanggaranTotal += a?.violationsCount || 0;
    });
    return counts;
  }, [targetStudents, examAttempts, studentAccounts, nowMs]);

  const availableClasses = useMemo(
    () => Array.from(new Set(targetStudents.map((s) => s.classId))).sort(),
    [targetStudents]
  );

  const studentPickerOptions = useMemo(() => {
    const pool =
      classFilter === 'all'
        ? targetStudents
        : targetStudents.filter((s) => s.classId === classFilter);
    return [...pool].sort((a, b) => a.name.localeCompare(b.name));
  }, [targetStudents, classFilter]);

  const exportTargetStudents = useMemo(() => {
    return targetStudents.filter((s) => {
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (selectedStudentId !== 'all' && s.id !== selectedStudentId) return false;
      return true;
    });
  }, [targetStudents, classFilter, selectedStudentId]);

  const recapSummary = useMemo(() => {
    const workedRows = rows.filter((r) => r.hasWorked);
    const essayQs = examQuestions.filter((q) => q.type === 'esai');
    let needEssayGrading = 0;
    if (essayQs.length > 0) {
      workedRows.forEach((r) => {
        const missing = essayQs.some(
          (eq) =>
            typeof r.attempt?.manualScores?.[eq.id] !== 'number' ||
            Number.isNaN(r.attempt?.manualScores?.[eq.id])
        );
        if (missing) needEssayGrading += 1;
      });
    }
    const scores = workedRows.map((r) => r.liveGradePercent);
    const avg =
      scores.length > 0
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
        : null;
    const maxScore = scores.length > 0 ? Math.max(...scores) : null;
    const minScore = scores.length > 0 ? Math.min(...scores) : null;
    return {
      workedCount: workedRows.length,
      unworkedCount: Math.max(0, rows.length - workedRows.length),
      avg,
      maxScore,
      minScore,
      needEssayGrading,
      hasEssay: essayQs.length > 0,
    };
  }, [rows, examQuestions]);

  // Teacher Interventions
  const makeLog = (action: string, detail: string) => ({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: new Date().toISOString(),
    actor: 'guru' as const,
    action,
    detail,
  });

  const handleToggleLock = async (att: ExamAttempt) => {
    const isLocked = att.status === 'terkunci';
    const nextStatus: ExamAttemptStatus = isLocked ? 'sedang_mengerjakan' : 'terkunci';
    await onSaveAttempt({
      ...att,
      status: nextStatus,
      lockedReason: isLocked ? undefined : `Dikunci manual oleh ${currentUserName}`,
      activityLogs: [
        ...(att.activityLogs || []),
        makeLog(
          isLocked ? 'Buka Kunci Ujian' : 'Kunci Ujian',
          isLocked
            ? `Guru ${currentUserName} membuka kunci agar siswa dapat melanjutkan ujian.`
            : `Guru ${currentUserName} mengunci sementara akses ujian siswa.`
        ),
      ],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSendWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warningTarget || !warningText.trim()) return;
    const nowIso = new Date().toISOString();
    await onSaveAttempt({
      ...warningTarget,
      teacherWarningMessage: warningText.trim(),
      teacherWarningSentAt: nowIso,
      teacherWarningDismissedAt: undefined,
      activityLogs: [
        ...(warningTarget.activityLogs || []),
        makeLog('Kirim Peringatan', `Pesan dari ${currentUserName}: "${warningText.trim()}"`),
      ],
      updatedAt: nowIso,
    });
    setWarningTarget(null);
    setWarningText('');
  };

  const handleAddExtraTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraTimeTarget) return;
    const mins = Math.max(1, Math.min(120, Number(extraMinutesInput) || 10));
    await onSaveAttempt({
      ...extraTimeTarget,
      extraTimeMinutes: (extraTimeTarget.extraTimeMinutes || 0) + mins,
      activityLogs: [
        ...(extraTimeTarget.activityLogs || []),
        makeLog('Tambah Waktu', `Guru ${currentUserName} menambah waktu +${mins} menit.`),
      ],
      updatedAt: new Date().toISOString(),
    });
    setExtraTimeTarget(null);
  };

  const handleResetLogin = async (att: ExamAttempt) => {
    await onSaveAttempt({
      ...att,
      activeSessionId: undefined,
      status: att.status === 'selesai' ? 'selesai' : 'online',
      lastHeartbeatAt: new Date().toISOString(),
      activityLogs: [
        ...(att.activityLogs || []),
        makeLog(
          'Reset Login / Sesi',
          `Guru ${currentUserName} mereset ikatan sesi perangkat agar siswa dapat login ulang.`
        ),
      ],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleForceSubmit = async (att: ExamAttempt) => {
    const graded = gradeAttempt(examQuestions, att.answers, att.manualScores);
    const nowIso = new Date().toISOString();
    await onSaveAttempt({
      ...att,
      status: 'selesai',
      submittedAt: nowIso,
      forceSubmittedBy: currentUserName,
      autoScore: graded.autoScore,
      manualScore: graded.manualScore,
      totalScore: graded.totalScore,
      maxPossibleScore: graded.maxPossibleScore,
      finalGradePercent: graded.finalGradePercent,
      activityLogs: [
        ...(att.activityLogs || []),
        makeLog(
          'Paksa Submit',
          `Guru ${currentUserName} mengakhiri & mengumpulkan paksa ujian siswa.`
        ),
      ],
      updatedAt: nowIso,
    });
    setConfirmForceSubmit(null);
  };

  const openGradingModal = (att: ExamAttempt) => {
    setEssayDraftScores({ ...(att.manualScores || {}) });
    setEssayDraftNotes({ ...(att.teacherNotes || {}) });
    setGradingTargetId(att.id);
  };

  const handleSaveEssayGrading = async () => {
    const att = examAttempts.find((a) => a.id === gradingTargetId);
    if (!att) return;
    const graded = gradeAttempt(examQuestions, att.answers, essayDraftScores);
    await onSaveAttempt({
      ...att,
      manualScores: essayDraftScores,
      teacherNotes: essayDraftNotes,
      autoScore: graded.autoScore,
      manualScore: graded.manualScore,
      totalScore: graded.totalScore,
      maxPossibleScore: graded.maxPossibleScore,
      finalGradePercent: graded.finalGradePercent,
      activityLogs: [
        ...(att.activityLogs || []),
        makeLog(
          'Penilaian Esai',
          `Guru ${currentUserName} memperbarui skor esai (Nilai akhir: ${graded.finalGradePercent}).`
        ),
      ],
      updatedAt: new Date().toISOString(),
    });
    setGradingTargetId(null);
  };

  const logTargetAttempt = logTargetId
    ? examAttempts.find((a) => a.id === logTargetId) || null
    : null;
  const gradingTargetAttempt = gradingTargetId
    ? examAttempts.find((a) => a.id === gradingTargetId) || null
    : null;

  const cardBg = isDark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputCls = isDark
    ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400';

  if (!selectedExam) {
    return (
      <div className="space-y-4">
        <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              {isSuperAdmin ? 'Filter Mata Pelajaran' : 'Filter Mapel yang Diampu'}
            </label>
            <select
              value={subjectFilter}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubjectFilter(nextSub);
                onExternalSubjectFilterChange?.(nextSub);
              }}
              className={`px-3 py-2 border rounded-xl text-xs font-bold min-w-[220px] ${inputCls}`}
            >
              <option value="all">
                {isSuperAdmin ? 'Semua Mata Pelajaran' : 'Semua Mapel Ampu'}
              </option>
              {availableSubjectNames.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardBg}`}>
          <Activity className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm font-bold">
            {!isSuperAdmin && availableSubjectNames.length === 0
              ? 'Belum Ada Mata Pelajaran yang Ditugaskan'
              : subjectFilter === 'all'
              ? 'Belum Ada Jadwal Ujian'
              : `Belum Ada Jadwal Ujian untuk Mapel "${subjectFilter}"`}
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {!isSuperAdmin
              ? availableSubjectNames.length === 0
                ? 'Hubungi Super Admin untuk menugaskan Anda sebagai pengampu mata pelajaran di menu Pengaturan Ujian → Mapel.'
                : 'Super Admin belum membuat jadwal ujian untuk mata pelajaran yang Anda ampu, atau pilih mata pelajaran ampu lain.'
              : 'Buat ujian pada tab "Kelola & Buat Ujian" atau pilih mata pelajaran lain.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Real-time Toast Alert */}
      {liveToast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-md w-[calc(100%-2rem)] bg-rose-950 text-white border-2 border-rose-400 rounded-2xl p-4 shadow-2xl space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-rose-300">
                  Peringatan Anti-Curang Real-Time
                </p>
                <p className="text-xs font-bold">{liveToast.studentName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-rose-100">{liveToast.message}</p>
        </div>
      )}

      {/* Top Subject + Exam Selector + Mode Switcher */}
      <div className={`p-4 rounded-2xl border shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              {isSuperAdmin ? 'Mata Pelajaran' : 'Mapel Diampu'}
            </label>
            <select
              value={subjectFilter}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubjectFilter(nextSub);
                onExternalSubjectFilterChange?.(nextSub);
                setClassFilter('all');
                setSelectedStudentId('all');
                const firstMatch =
                  nextSub === 'all'
                    ? exams[0]
                    : exams.find((ex) => normSub(ex.subject) === normSub(nextSub));
                if (firstMatch) onSelectExamId(firstMatch.id);
              }}
              className={`px-3 py-2 border rounded-xl text-xs font-bold min-w-[180px] ${inputCls}`}
            >
              <option value="all">
                {isSuperAdmin ? `Semua Mapel (${exams.length})` : `Semua Mapel Ampu (${exams.length})`}
              </option>
              {availableSubjectNames.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Pilih Ujian ({filteredExams.length})
            </label>
            <select
              value={selectedExam.id}
              onChange={(e) => {
                onSelectExamId(e.target.value);
                setSelectedStudentId('all');
              }}
              className={`px-3 py-2 border rounded-xl text-xs font-bold min-w-[230px] ${inputCls}`}
            >
              {filteredExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.subject}) — {ex.status.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-md font-mono font-bold inline-flex items-center gap-1 ${
                  selectedExam.requireToken
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 text-slate-950'
                }`}
              >
                <KeyRound className="w-3 h-3" />
                {selectedExam.requireToken
                  ? `Token: ${selectedExam.token}`
                  : 'Token Dibuka (Siswa Langsung Masuk)'}
              </span>
              {onSaveExam && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveExam({
                        ...selectedExam,
                        requireToken: !selectedExam.requireToken,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="px-2 py-0.5 rounded-md border border-slate-400/40 hover:border-emerald-500 font-bold text-[11px] cursor-pointer"
                  >
                    {selectedExam.requireToken ? 'Buka Proteksi Token' : 'Aktifkan Token'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveExam({
                        ...selectedExam,
                        token: generateExamToken(),
                        requireToken: true,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 font-bold text-[11px] cursor-pointer"
                  >
                    Acak Token
                  </button>
                </>
              )}
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 font-bold">
                Maks Pelanggaran: {selectedExam.maxViolations}x (
                {selectedExam.violationAutoAction === 'lock' ? 'Kunci Otomatis' : 'Submit Otomatis'})
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {examQuestions.length} Soal ·{' '}
              {selectedExam.isUntimedDuration
                ? 'Durasi Bebas'
                : `${selectedExam.durationMinutes} Menit`}{' '}
              · {selectedExam.isFlexibleSchedule ? 'Jadwal Kapan Saja · ' : ''}Kelas:{' '}
              {availableClasses.length > 0 ? availableClasses.join(', ') : 'Semua Kelas'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
              soundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                : 'border-slate-500/30 text-slate-400'
            }`}
            title="Toggle suara notifikasi pelanggaran"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundEnabled ? 'Suara Aktif' : 'Suara Bisu'}</span>
          </button>

          <div className="inline-flex rounded-xl border border-slate-400/30 p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('monitoring')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'monitoring'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-400 hover:text-emerald-500'
              }`}
            >
              Monitoring &amp; Skor Live
            </button>
            <button
              type="button"
              onClick={() => setSubTab('nilai')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'nilai'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-400 hover:text-emerald-500'
              }`}
            >
              Rekap Hasil Jawaban
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-slate-400">Siswa Peserta</span>
          <p className="text-xl font-black">{kpi.total}</p>
        </div>
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-sky-500">Login Portal Aktif</span>
          <p className="text-xl font-black text-sky-500">{kpi.portalOnline}</p>
        </div>
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-emerald-500">Sedang Ujian</span>
          <p className="text-xl font-black text-emerald-500">{kpi.mengerjakan}</p>
        </div>
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-indigo-500">Selesai</span>
          <p className="text-xl font-black text-indigo-500">{kpi.selesai}</p>
        </div>
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-rose-500">Terkunci</span>
          <p className="text-xl font-black text-rose-500">{kpi.terkunci}</p>
        </div>
        <div className={`p-3 rounded-2xl border ${cardBg}`}>
          <span className="text-[10px] font-bold uppercase text-rose-400">Total Pelanggaran</span>
          <p className="text-xl font-black text-rose-500">{kpi.pelanggaranTotal}</p>
        </div>
      </div>

      {/* Filter Toolbar (Per Kelas, Per Anak, Status Login/Curang) */}
      <div className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[170px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama / NIS siswa..."
              className={`w-full pl-9 pr-3 py-1.5 border rounded-xl text-xs ${inputCls}`}
            />
          </div>

          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setSelectedStudentId('all');
            }}
            className={`px-2.5 py-1.5 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="all">Semua Kelas</option>
            {availableClasses.map((c) => (
              <option key={c} value={c}>
                Kelas {c}
              </option>
            ))}
          </select>

          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className={`px-2.5 py-1.5 border rounded-xl text-xs font-semibold max-w-[200px] ${inputCls}`}
          >
            <option value="all">Semua Siswa (Per Anak)</option>
            {studentPickerOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.nis})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`px-2.5 py-1.5 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="all">Semua Status</option>
            <option value="portal_online">Sedang Login Portal</option>
            <option value="sedang_mengerjakan">Sedang Mengerjakan</option>
            <option value="terkunci">Terkunci</option>
            <option value="offline">Offline / Putus</option>
            <option value="selesai">Selesai</option>
            <option value="belum_login">Belum Mulai Ujian</option>
          </select>

          <select
            value={violationFilter}
            onChange={(e) => setViolationFilter(e.target.value as 'all' | 'any' | 'critical')}
            className={`px-2.5 py-1.5 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="all">Semua Pelanggaran</option>
            <option value="any">Terindikasi Curang (&ge;1)</option>
            <option value="critical">Kritis / Batas Maks</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'name' | 'violations' | 'suspicion' | 'progress' | 'score')
            }
            className={`px-2.5 py-1.5 border rounded-xl text-xs font-semibold ${inputCls}`}
          >
            <option value="violations">Urut: Pelanggaran Terbanyak</option>
            <option value="suspicion">Urut: Kecurigaan Tertinggi</option>
            <option value="score">Urut: Skor Langsung Tertinggi</option>
            <option value="progress">Urut: Progres Jawaban</option>
            <option value="name">Urut: Nama A–Z</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              ExportService.exportExamScoresToExcel(
                selectedExam,
                questions,
                examAttempts,
                exportTargetStudents
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>
              Ekspor Excel{classFilter !== 'all' ? ` (${classFilter})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              ExportService.exportExamScoresToPdf(
                selectedExam,
                questions,
                examAttempts,
                exportTargetStudents,
                letterhead
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              Ekspor PDF{classFilter !== 'all' ? ` (${classFilter})` : ''}
            </span>
          </button>
        </div>
      </div>

      {subTab === 'monitoring' ? (
        <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                <tr className="border-b border-slate-500/20 font-bold">
                  <th className="p-3">Siswa</th>
                  <th className="p-3">Login &amp; Status Ujian</th>
                  <th className="p-3 text-center">Skor Langsung (Live)</th>
                  <th className="p-3">Progres &amp; Sisa Waktu</th>
                  <th className="p-3">Indikasi Curang &amp; Pelanggaran</th>
                  <th className="p-3 text-right">Aksi Pengawas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-500/15 tabular-nums">
                {rows.map((r) => {
                  const badge = STATUS_BADGES[r.effectiveStatus];
                  const pct =
                    r.totalQuestions > 0
                      ? Math.round((r.answeredCount / r.totalQuestions) * 100)
                      : 0;
                  const suspLevel = getSuspicionLevel(r.suspicionScore);
                  const violBadgeCls =
                    r.violationsCount === 0
                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                      : r.violationsCount < selectedExam.maxViolations
                      ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                      : 'bg-rose-500/20 text-rose-500 border-rose-500/40';
                  const scoreCls =
                    !r.attempt
                      ? 'bg-slate-500/15 text-slate-400'
                      : r.liveGradePercent >= 75
                      ? 'bg-emerald-600 text-white'
                      : r.liveGradePercent >= 50
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-rose-600 text-white';

                  return (
                    <tr
                      key={r.student.id}
                      className={`hover:bg-slate-500/5 ${
                        r.violationsCount >= selectedExam.maxViolations ||
                        r.effectiveStatus === 'terkunci'
                          ? 'bg-rose-500/5'
                          : ''
                      }`}
                    >
                      <td className="p-3 min-w-[230px]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-bold">{r.student.name}</p>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${violBadgeCls}`}
                              >
                                {r.violationsCount > 0
                                  ? `Pelanggaran ${r.violationsCount}x`
                                  : 'Aman (0)'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {r.student.nis} · {r.student.classId}
                              {r.attempt?.deviceLabel ? ` · ${r.attempt.deviceLabel}` : ''}
                            </p>
                            {r.effectiveStatus === 'selesai' ? (
                              <p className="text-[10px] font-bold text-indigo-500 mt-0.5">
                                Selesai mengerjakan semua soal
                              </p>
                            ) : r.hasWorked && r.currentQNum ? (
                              <p
                                className="text-[11px] font-semibold text-emerald-500 mt-0.5 truncate max-w-[260px]"
                                title={r.currentQObj?.prompt || `Soal #${r.currentQNum}`}
                              >
                                Sedang: Soal #{r.currentQNum}
                                {r.currentQObj
                                  ? ` — ${r.currentQObj.prompt.slice(0, 42)}${
                                      r.currentQObj.prompt.length > 42 ? '...' : ''
                                    }`
                                  : ''}
                              </p>
                            ) : (
                              <p className="text-[10px] text-slate-400 italic mt-0.5">
                                Belum mengerjakan soal
                              </p>
                            )}
                          </div>
                          {r.attempt?.lastWebcamSnapshotDataUrl && (
                            <button
                              type="button"
                              onClick={() => r.attempt && setLogTargetId(r.attempt.id)}
                              title="Lihat Snapshot Kamera & Log"
                              className="p-1 rounded-lg bg-sky-500/15 text-sky-500 cursor-pointer shrink-0"
                            >
                              <Camera className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="p-3 space-y-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              r.isPortalOnline
                                ? 'bg-sky-500/15 text-sky-500 border-sky-500/30'
                                : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                            }`}
                          >
                            <UserCheck className="w-3 h-3" />
                            {r.isPortalOnline ? 'Login Portal' : 'Offline Portal'}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        {r.attempt?.lockedReason && r.effectiveStatus === 'terkunci' && (
                          <p className="text-[10px] text-rose-400 max-w-[200px] truncate">
                            {r.attempt.lockedReason}
                          </p>
                        )}
                      </td>

                      <td className="p-3 text-center">
                        {r.attempt ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className={`px-2.5 py-0.5 rounded-lg font-mono font-black text-xs ${scoreCls}`}>
                              {r.liveGradePercent}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {r.liveTotalScore}/{r.liveMaxScore} poin
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-mono">-</span>
                        )}
                      </td>

                      <td className="p-3 min-w-[155px]">
                        <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                          <span>
                            {r.answeredCount}/{r.totalQuestions} ({pct}%)
                          </span>
                          <span className="font-mono flex items-center gap-1 text-slate-400">
                            <Clock className="w-3 h-3" />
                            {selectedExam.isUntimedDuration
                              ? 'Bebas'
                              : formatCountdown(r.remainingSeconds)}
                            {!selectedExam.isUntimedDuration &&
                              r.attempt &&
                              r.attempt.extraTimeMinutes > 0 && (
                                <span className="text-emerald-500">
                                  (+{r.attempt.extraTimeMinutes}m)
                                </span>
                              )}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                          <div
                            className={`h-full bg-emerald-500 transition-all ${
                              pct === 0
                                ? 'w-0'
                                : pct < 20
                                ? 'w-1/6'
                                : pct < 40
                                ? 'w-1/3'
                                : pct < 60
                                ? 'w-1/2'
                                : pct < 80
                                ? 'w-3/4'
                                : pct < 100
                                ? 'w-11/12'
                                : 'w-full'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${violBadgeCls}`}
                          >
                            {r.violationsCount > 0 ? 'CURANG ' : 'AMAN '}
                            ({r.violationsCount}/{selectedExam.maxViolations})
                          </span>
                          {r.totalAwaySeconds > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-400 font-mono text-[11px] font-bold">
                              Keluar {r.totalAwaySeconds} dtk
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[10px] font-bold mt-1 ${
                            suspLevel.tone === 'red'
                              ? 'text-rose-500'
                              : suspLevel.tone === 'amber'
                              ? 'text-amber-500'
                              : 'text-emerald-500'
                          }`}
                        >
                          Kecurigaan: {r.suspicionScore}/100 ({suspLevel.label})
                        </p>
                        {r.latestViolation && (
                          <button
                            type="button"
                            onClick={() => r.attempt && setLogTargetId(r.attempt.id)}
                            className="text-[10px] text-rose-400 hover:underline text-left mt-0.5 block max-w-[230px] truncate cursor-pointer"
                            title={r.latestViolation.detail}
                          >
                            Terakhir: {r.latestViolation.label}
                          </button>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        {r.attempt ? (
                          <div className="inline-flex flex-wrap justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setWarningTarget(r.attempt!);
                                setWarningText('Mohon tetap fokus pada layar ujian Anda.');
                              }}
                              title="Kirim Peringatan Langsung"
                              className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 cursor-pointer"
                            >
                              <MessageSquareWarning className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleLock(r.attempt!)}
                              title={
                                r.effectiveStatus === 'terkunci'
                                  ? 'Buka Kunci Siswa'
                                  : 'Kunci Ujian Siswa'
                              }
                              className={`p-1.5 rounded-lg cursor-pointer ${
                                r.effectiveStatus === 'terkunci'
                                  ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-500'
                                  : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-500'
                              }`}
                            >
                              {r.effectiveStatus === 'terkunci' ? (
                                <Unlock className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setExtraTimeTarget(r.attempt!);
                                setExtraMinutesInput(10);
                              }}
                              title="Tambah Waktu Siswa"
                              className="p-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-500 cursor-pointer"
                            >
                              <PlusCircle className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleResetLogin(r.attempt!)}
                              title="Reset Sesi / Izinkan Login Ulang"
                              className="p-1.5 rounded-lg bg-slate-500/15 hover:bg-slate-500/25 text-slate-400 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>

                            {r.effectiveStatus !== 'selesai' && (
                              <button
                                type="button"
                                onClick={() => setConfirmForceSubmit(r.attempt!)}
                                title="Paksa Submit / Akhiri Ujian"
                                className="p-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-500 cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setLogTargetId(r.attempt!.id)}
                              title="Timeline Log Aktivitas & Pelanggaran"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <History className="w-3 h-3" />
                              <span>Log</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Menunggu masuk</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Quick Exam Switcher if multiple exams match the mapel */}
          {filteredExams.length > 1 && (
            <div className={`p-3 rounded-2xl border flex flex-wrap items-center gap-2 ${cardBg}`}>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
                Ujian Mapel Ini:
              </span>
              {filteredExams.map((ex) => {
                const worked = attempts.filter(
                  (a) =>
                    a.examId === ex.id &&
                    (a.status === 'selesai' ||
                      Boolean(a.startedAt) ||
                      Object.keys(a.answers || {}).length > 0)
                ).length;
                const active = ex.id === selectedExam.id;
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => {
                      onSelectExamId(ex.id);
                      setSelectedStudentId('all');
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      active
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'border-slate-500/25 hover:border-emerald-500'
                    }`}
                  >
                    {ex.title} ({ex.subject}) · {worked} Masuk
                  </button>
                );
              })}
            </div>
          )}

          {/* Recap Summary Strip & Display Mode Switcher */}
          <div className={`p-4 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                <span className="text-[10px] text-slate-400 block">Sudah Mengerjakan</span>
                <span className="font-black text-emerald-500">{recapSummary.workedCount} Siswa</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-slate-500/10 border border-slate-500/25">
                <span className="text-[10px] text-slate-400 block">Belum Mengerjakan</span>
                <span className="font-black">{recapSummary.unworkedCount} Siswa</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-sky-500/10 border border-sky-500/25">
                <span className="text-[10px] text-slate-400 block">Rata-Rata Nilai</span>
                <span className="font-black text-sky-500">
                  {recapSummary.avg !== null ? recapSummary.avg : '-'}
                </span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25">
                <span className="text-[10px] text-slate-400 block">Tertinggi / Terendah</span>
                <span className="font-black text-indigo-500">
                  {recapSummary.maxScore !== null
                    ? `${recapSummary.maxScore} / ${recapSummary.minScore}`
                    : '-'}
                </span>
              </div>
              {recapSummary.hasEssay && (
                <div
                  className={`px-3 py-1.5 rounded-xl border ${
                    recapSummary.needEssayGrading > 0
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                      : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-500'
                  }`}
                >
                  <span className="text-[10px] opacity-80 block">Koreksi Esai</span>
                  <span className="font-black">
                    {recapSummary.needEssayGrading > 0
                      ? `${recapSummary.needEssayGrading} Perlu Dinilai`
                      : 'Semua Esai Dinilai'}
                  </span>
                </div>
              )}
            </div>

            <div className="inline-flex rounded-xl border border-slate-400/30 p-0.5 self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setRecapDisplayMode('tabel')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  recapDisplayMode === 'tabel'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-400 hover:text-emerald-500'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Tabel &amp; Matriks Soal 1–N</span>
              </button>
              <button
                type="button"
                onClick={() => setRecapDisplayMode('lembar')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  recapDisplayMode === 'lembar'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-400 hover:text-emerald-500'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Detail Lembar Jawaban ({recapSummary.workedCount})</span>
              </button>
            </div>
          </div>

          {recapDisplayMode === 'lembar' ? (
            <div className="space-y-3">
              {rows.filter((r) => r.hasWorked && r.attempt).length === 0 ? (
                <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardBg}`}>
                  <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold">Belum Ada Jawaban Siswa Masuk</p>
                  <p className="text-xs text-slate-400">
                    Hasil detail jawaban per siswa akan muncul otomatis segera setelah siswa mulai menjawab soal pada filter kelas/siswa yang dipilih.
                  </p>
                </div>
              ) : (
                rows
                  .filter((r) => r.hasWorked && r.attempt)
                  .map((r) => {
                    const att = r.attempt!;
                    const m = r.matrixRow;
                    return (
                      <div key={r.student.id} className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                        <div className="px-4 py-3 border-b border-slate-500/20 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-extrabold">{r.student.name}</h4>
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                                  STATUS_BADGES[r.effectiveStatus].cls
                                }`}
                              >
                                {STATUS_BADGES[r.effectiveStatus].label}
                              </span>
                              {r.violationsCount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                                  Pelanggaran {r.violationsCount}x
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                              NIS {r.student.nis} · Kelas {r.student.classId} · Benar:{' '}
                              {m?.correctCount ?? 0} · Salah: {m?.wrongCount ?? 0}
                              {m && m.wrongQuestionNumbers.length > 0
                                ? ` (No. ${m.wrongQuestionNumbers.join(', ')})`
                                : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 block">Nilai Akhir</span>
                              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-600 text-white font-mono font-black text-xs">
                                {r.graded ? r.graded.finalGradePercent : 0}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openGradingModal(att)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Koreksi &amp; Nilai Esai</span>
                            </button>
                          </div>
                        </div>

                        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                          {examQuestions.map((q, idx) => {
                            const rawAns = att.answers[q.id] || '';
                            const isCorrect = isQuestionAnswerCorrect(q, rawAns);
                            const manualVal = att.manualScores?.[q.id];
                            const hasManual =
                              typeof manualVal === 'number' && !Number.isNaN(manualVal);
                            const displayAns = formatQuestionAnswerDisplay(q, rawAns);
                            const displayKey = q.correctAnswer
                              ? formatQuestionAnswerDisplay(q, q.correctAnswer)
                              : 'Koreksi Manual Esai';

                            return (
                              <div
                                key={q.id}
                                className={`p-3 rounded-xl border space-y-1.5 ${
                                  q.type === 'esai'
                                    ? 'border-slate-500/25'
                                    : isCorrect
                                    ? 'border-emerald-500/30 bg-emerald-500/5'
                                    : 'border-rose-500/30 bg-rose-500/5'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-extrabold">
                                    Soal #{idx + 1}{' '}
                                    <span className="text-[10px] uppercase text-slate-400">
                                      ({q.type})
                                    </span>
                                  </span>
                                  {q.type === 'esai' ? (
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        hasManual
                                          ? 'bg-sky-500/15 text-sky-500'
                                          : 'bg-amber-500/15 text-amber-500'
                                      }`}
                                    >
                                      {hasManual ? `Skor Esai: ${manualVal}/${q.points}` : 'Belum Dinilai'}
                                    </span>
                                  ) : (
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        isCorrect
                                          ? 'bg-emerald-500/15 text-emerald-500'
                                          : 'bg-rose-500/15 text-rose-500'
                                      }`}
                                    >
                                      {isCorrect ? `Benar (+${q.points})` : 'Salah (0)'}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] opacity-90 line-clamp-2 whitespace-pre-line">
                                  {q.prompt}
                                </p>
                                <div className="text-[11px] pt-1 space-y-0.5">
                                  <p>
                                    <span className="text-slate-400">Jawaban Siswa: </span>
                                    <span className="font-bold">{displayAns}</span>
                                  </p>
                                  {q.type !== 'esai' && (
                                    <p>
                                      <span className="text-slate-400">Kunci: </span>
                                      <span className="font-bold text-emerald-500">{displayKey}</span>
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          ) : (
            <>
              {/* Scores & Essay Manual Grading Table */}
              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <div className="px-4 py-3 border-b border-slate-500/20 flex items-center justify-between">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>Rekap Nilai, Benar/Salah &amp; Nomor Soal Salah (Siswa Belum Mengerjakan Dikosongkan)</span>
                  </h4>
                  <span className="text-[11px] text-slate-400">{rows.length} Siswa</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                      <tr className="border-b border-slate-500/20 font-bold">
                        <th className="p-3">Siswa</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-center">Benar</th>
                        <th className="p-3 text-center">Salah</th>
                        <th className="p-3">Soal Salah (No.)</th>
                        <th className="p-3 text-center">Skor Otomatis</th>
                        <th className="p-3 text-center">Skor Esai</th>
                        <th className="p-3 text-center">Nilai Akhir</th>
                        <th className="p-3 text-center">Pelanggaran</th>
                        <th className="p-3 text-right">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-500/15 tabular-nums">
                      {rows.map((r) => {
                        const m = r.matrixRow;
                        return (
                          <tr key={r.student.id} className="hover:bg-slate-500/5">
                            <td className="p-3">
                              <p className="font-bold">{r.student.name}</p>
                              <p className="text-[11px] text-slate-400 font-mono">
                                {r.student.nis} · {r.student.classId}
                              </p>
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                                  STATUS_BADGES[r.effectiveStatus].cls
                                }`}
                              >
                                {STATUS_BADGES[r.effectiveStatus].label}
                              </span>
                            </td>
                            <td className="p-3 text-center font-mono font-bold text-emerald-500">
                              {r.hasWorked && m?.correctCount !== null ? m?.correctCount : ''}
                            </td>
                            <td className="p-3 text-center font-mono font-bold text-rose-500">
                              {r.hasWorked && m?.wrongCount !== null ? m?.wrongCount : ''}
                            </td>
                            <td className="p-3 text-xs font-mono text-rose-500 max-w-[170px]">
                              {!r.hasWorked
                                ? ''
                                : m && m.wrongQuestionNumbers.length > 0
                                ? m.wrongQuestionNumbers.map((n) => `#${n}`).join(', ')
                                : 'Tidak ada'}
                            </td>
                            <td className="p-3 text-center font-mono font-bold">
                              {r.hasWorked && r.graded ? r.graded.autoScore : ''}
                            </td>
                            <td className="p-3 text-center font-mono font-bold">
                              {r.hasWorked && r.graded ? r.graded.manualScore : ''}
                            </td>
                            <td className="p-3 text-center">
                              {r.hasWorked && r.graded ? (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-mono font-black">
                                  {r.graded.finalGradePercent}
                                </span>
                              ) : null}
                            </td>
                            <td className="p-3 text-center font-mono text-[11px]">
                              {r.attempt
                                ? `${r.violationsCount}x · ${r.totalAwaySeconds} dtk · ${r.suspicionScore}/100`
                                : ''}
                            </td>
                            <td className="p-3 text-right space-x-1 whitespace-nowrap">
                              {r.attempt && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openGradingModal(r.attempt!)}
                                    className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Detail Jawaban &amp; Esai
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteAttempt(r.attempt!.id)}
                                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-[11px] font-bold cursor-pointer"
                                    title="Hapus & Izinkan Ulang Ujian dari Awal"
                                  >
                                    Reset Total
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Matriks Jawaban Horizontal: Nama | Jumlah Benar | Soal 1 .. Soal N */}
              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <div className="px-4 py-3 border-b border-slate-500/20 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-emerald-500" />
                    <span>Matriks Rekapan Jawaban Siswa (Soal 1 s/d Soal {examQuestions.length})</span>
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Hijau = Benar · Merah = Salah/Kosong · Klik nama siswa untuk lihat detail jawaban
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                      <tr className="border-b border-slate-500/20 font-bold">
                        <th className="p-2.5 sticky left-0 z-10 bg-inherit min-w-[180px] border-r border-slate-500/20">
                          Nama Siswa
                        </th>
                        <th className="p-2.5 text-center whitespace-nowrap border-r border-slate-500/20">
                          Jumlah Benar
                        </th>
                        {examQuestions.map((q, idx) => (
                          <th
                            key={q.id}
                            className="p-2.5 text-center whitespace-nowrap min-w-[85px] border-r border-slate-500/15"
                            title={q.prompt}
                          >
                            Soal {idx + 1}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-500/15 tabular-nums">
                      {rows.map((r) => {
                        const m = r.matrixRow;
                        return (
                          <tr key={r.student.id} className="hover:bg-slate-500/5">
                            <td
                              className={`p-2.5 sticky left-0 z-10 border-r border-slate-500/20 ${
                                isDark ? 'bg-slate-800' : 'bg-white'
                              }`}
                            >
                              {r.attempt ? (
                                <button
                                  type="button"
                                  onClick={() => openGradingModal(r.attempt!)}
                                  className="text-left hover:text-emerald-500 transition cursor-pointer"
                                  title="Klik untuk membuka lembar jawaban lengkap siswa"
                                >
                                  <p className="font-bold whitespace-nowrap underline-offset-2 hover:underline">
                                    {r.student.name}
                                  </p>
                                </button>
                              ) : (
                                <p className="font-bold whitespace-nowrap">{r.student.name}</p>
                              )}
                              <p className="text-[10px] text-slate-400 font-mono">
                                {r.student.classId} · {r.student.nis}
                              </p>
                            </td>
                            <td className="p-2.5 text-center font-mono font-black border-r border-slate-500/20 text-emerald-500">
                              {r.hasWorked && m?.correctCount !== null ? m?.correctCount : ''}
                            </td>
                            {examQuestions.map((q, idx) => {
                              const cell = m?.cells[idx];
                              if (!r.hasWorked || !cell) {
                                return (
                                  <td
                                    key={q.id}
                                    className="p-2.5 text-center border-r border-slate-500/15"
                                  />
                                );
                              }
                              const cellCls =
                                cell.isCorrect === true
                                  ? 'bg-emerald-500/15 text-emerald-600 font-bold'
                                  : cell.isCorrect === false
                                  ? 'bg-rose-500/15 text-rose-500 font-bold'
                                  : 'text-slate-400';
                              const fullTitle = `${formatQuestionAnswerDisplay(q, cell.answer)}${
                                q.correctAnswer ? ` | Kunci: ${q.correctAnswer}` : ''
                              }`;
                              return (
                                <td
                                  key={q.id}
                                  onClick={() => r.attempt && openGradingModal(r.attempt)}
                                  className={`p-2 text-center font-mono text-[11px] max-w-[140px] truncate border-r border-slate-500/15 cursor-pointer ${cellCls}`}
                                  title={fullTitle}
                                >
                                  {cell.answer || '-'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

          {/* Tabel Keterangan Daftar Soal & Kunci */}
          <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
            <div className="px-4 py-3 border-b border-slate-500/20">
              <h4 className="text-xs font-extrabold uppercase tracking-wider">
                Keterangan Tabel Soal &amp; Kunci Jawaban ({examQuestions.length} Soal)
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                  <tr className="border-b border-slate-500/20 font-bold">
                    <th className="p-2.5 w-20">Nomor</th>
                    <th className="p-2.5 w-28">Tipe</th>
                    <th className="p-2.5">Isi Pertanyaan</th>
                    <th className="p-2.5 w-32">Kunci Jawaban</th>
                    <th className="p-2.5 w-20 text-center">Bobot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/15">
                  {examQuestions.map((q, idx) => (
                    <tr key={q.id} className="hover:bg-slate-500/5">
                      <td className="p-2.5 font-mono font-extrabold">Soal {idx + 1}</td>
                      <td className="p-2.5 uppercase text-[11px] font-bold">{q.type}</td>
                      <td className="p-2.5 whitespace-pre-line">{q.prompt}</td>
                      <td className="p-2.5 font-mono font-bold text-emerald-500">
                        {q.correctAnswer || 'Koreksi Manual'}
                      </td>
                      <td className="p-2.5 text-center font-mono font-bold">{q.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Item Analysis Table */}
          <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
            <div className="px-4 py-3 border-b border-slate-500/20 flex items-center justify-between">
              <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-amber-500" />
                <span>Analisis Butir Soal ({examQuestions.length} Butir)</span>
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                  <tr className="border-b border-slate-500/20 font-bold">
                    <th className="p-3">No</th>
                    <th className="p-3">Pertanyaan</th>
                    <th className="p-3">Tipe &amp; Bobot</th>
                    <th className="p-3 text-center">Menjawab</th>
                    <th className="p-3 text-center">% Benar</th>
                    <th className="p-3">Daya Serap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/15 tabular-nums">
                  {examQuestions.map((q, idx) => {
                    let answered = 0;
                    let correct = 0;
                    examAttempts.forEach((a) => {
                      if ((a.answers[q.id] || '').trim()) {
                        answered += 1;
                        if (isQuestionAnswerCorrect(q, a.answers[q.id]) === true) correct += 1;
                      }
                    });
                    const pct = answered > 0 ? Math.round((correct / answered) * 100) : 0;
                    const diffLabel =
                      q.type === 'esai'
                        ? 'Dinilai Manual'
                        : pct >= 70
                        ? 'Mudah'
                        : pct >= 35
                        ? 'Sedang'
                        : 'Sulit';

                    return (
                      <tr key={q.id}>
                        <td className="p-3 font-mono font-bold">#{idx + 1}</td>
                        <td className="p-3 max-w-md">
                          <p className="line-clamp-2 font-medium">{q.prompt}</p>
                        </td>
                        <td className="p-3 uppercase font-bold text-[11px]">
                          {q.type} · {q.points} poin
                        </td>
                        <td className="p-3 text-center font-mono">{answered}</td>
                        <td className="p-3 text-center font-mono font-bold">
                          {q.type === 'esai' ? '-' : `${pct}% (${correct}/${answered})`}
                        </td>
                        <td className="p-3 font-bold">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] ${
                              q.type === 'esai'
                                ? 'bg-slate-500/15 text-slate-400'
                                : pct >= 70
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : pct >= 35
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-rose-500/15 text-rose-500'
                            }`}
                          >
                            {diffLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
            </>
          )}
        </div>
      )}

      {/* Modal: Send Teacher Warning */}
      {warningTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSendWarning}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-500" />
                <span>Kirim Peringatan ke {warningTarget.studentName}</span>
              </h3>
              <button type="button" onClick={() => setWarningTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={warningText}
              onChange={(e) => setWarningText(e.target.value)}
              placeholder="Tulis pesan peringatan langsung yang akan muncul di layar siswa..."
              className={`w-full px-3 py-2 border rounded-xl text-xs ${inputCls}`}
            />
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setWarningTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
              >
                Kirim Sekarang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Extra Time */}
      {extraTimeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddExtraTime}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">
                Tambah Waktu — {extraTimeTarget.studentName}
              </h3>
              <button type="button" onClick={() => setExtraTimeTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <label className="block font-bold">Tambahan Waktu (Menit)</label>
              <input
                type="number"
                min={1}
                max={120}
                value={extraMinutesInput}
                onChange={(e) => setExtraMinutesInput(Number(e.target.value))}
                className={`w-full px-3 py-2 border rounded-xl font-mono ${inputCls}`}
              />
              <div className="flex gap-2">
                {[5, 10, 15, 30].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtraMinutesInput(m)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-500 font-bold cursor-pointer"
                  >
                    +{m}m
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setExtraTimeTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
              >
                Terapkan Waktu
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Confirm Force Submit */}
      {confirmForceSubmit && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center gap-2 text-rose-500 font-extrabold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>Konfirmasi Paksa Submit</span>
            </div>
            <p className="text-xs leading-relaxed">
              Akhiri dan kumpulkan paksa ujian milik <strong>{confirmForceSubmit.studentName}</strong>?
              Siswa tidak dapat mengubah jawaban lagi setelah ujian dihentikan.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmForceSubmit(null)}
                className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleForceSubmit(confirmForceSubmit)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Ya, Paksa Submit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Student Activity & Violations Timeline */}
      {logTargetAttempt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
              <div>
                <h3 className="text-sm font-extrabold">
                  Log Aktivitas &amp; Pelanggaran — {logTargetAttempt.studentName}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  {logTargetAttempt.studentNis} · {logTargetAttempt.classId} · Total Keluar:{' '}
                  {logTargetAttempt.totalAwaySeconds} dtk · Kecurigaan:{' '}
                  {logTargetAttempt.suspicionScore}/100
                </p>
              </div>
              <button type="button" onClick={() => setLogTargetId(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {logTargetAttempt.lastWebcamSnapshotDataUrl && (
              <div className="p-3 rounded-xl border border-slate-500/20 flex items-center gap-3">
                <img
                  src={logTargetAttempt.lastWebcamSnapshotDataUrl}
                  alt="Snapshot Kamera"
                  className="w-28 h-20 object-cover rounded-lg border border-slate-400/30"
                />
                <div className="text-xs">
                  <p className="font-bold flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-sky-500" />
                    <span>Snapshot Verifikasi Kamera Terakhir</span>
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Diambil:{' '}
                    {logTargetAttempt.lastWebcamSnapshotAt
                      ? new Date(logTargetAttempt.lastWebcamSnapshotAt).toLocaleString('id-ID')
                      : '-'}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-500">
                Catatan Pelanggaran ({logTargetAttempt.violations.length})
              </h4>
              {logTargetAttempt.violations.length === 0 ? (
                <p className="text-xs text-slate-400 italic">
                  Tidak ada pelanggaran tercatat.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {[...logTargetAttempt.violations].reverse().map((v) => (
                    <div
                      key={v.id}
                      className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs flex items-start justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-rose-500">
                          {v.label}{' '}
                          {v.durationSeconds ? `(Keluar ${v.durationSeconds} detik)` : ''}
                        </p>
                        <p className="text-[11px] opacity-90">{v.detail}</p>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {new Date(v.timestamp).toLocaleTimeString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-500">
                Timeline Aktivitas Lengkap ({logTargetAttempt.activityLogs.length})
              </h4>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {[...logTargetAttempt.activityLogs].reverse().map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-xl border border-slate-500/20 text-xs flex items-start justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold">
                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-500/20 mr-1.5">
                          {log.actor}
                        </span>
                        {log.action}
                      </p>
                      <p className="text-[11px] text-slate-400">{log.detail}</p>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Manual Essay Grading & Answer Review */}
      {gradingTargetAttempt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
              <div>
                <h3 className="text-sm font-extrabold">
                  Detail Hasil Jawaban &amp; Koreksi — {gradingTargetAttempt.studentName}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  {gradingTargetAttempt.studentNis} · {gradingTargetAttempt.classId}
                </p>
              </div>
              <button type="button" onClick={() => setGradingTargetId(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {examQuestions.map((q, idx) => {
                const ans = gradingTargetAttempt.answers[q.id] || '';
                const isCorrect = isQuestionAnswerCorrect(q, ans);
                return (
                  <div key={q.id} className="p-3.5 rounded-xl border border-slate-500/25 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold">
                        Soal #{idx + 1} · {q.type.toUpperCase()} (Maks {q.points} poin)
                      </span>
                      {q.type !== 'esai' && (
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                            isCorrect
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {isCorrect ? `Benar (+${q.points})` : 'Salah (0)'}
                        </span>
                      )}
                    </div>
                    <p className="font-medium whitespace-pre-line">{q.prompt}</p>
                    <div className={`p-2.5 rounded-lg border ${inputCls}`}>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                        Jawaban Siswa:
                      </span>
                      <p className="whitespace-pre-line font-semibold">
                        {formatQuestionAnswerDisplay(q, ans)}
                      </p>
                    </div>
                    {q.correctAnswer && q.type !== 'esai' && (
                      <p className="text-[11px] text-emerald-500 font-bold">
                        Kunci: {formatQuestionAnswerDisplay(q, q.correctAnswer)}
                      </p>
                    )}

                    {q.type === 'esai' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <div>
                          <label className="block font-bold mb-1">
                            Skor Esai (0 – {q.points})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={q.points}
                            value={essayDraftScores[q.id] ?? 0}
                            onChange={(e) =>
                              setEssayDraftScores((prev) => ({
                                ...prev,
                                [q.id]: Math.max(0, Math.min(q.points, Number(e.target.value) || 0)),
                              }))
                            }
                            className={`w-full px-3 py-1.5 border rounded-lg font-mono font-bold ${inputCls}`}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-bold mb-1">Catatan Koreksi Guru</label>
                          <input
                            type="text"
                            value={essayDraftNotes[q.id] || ''}
                            onChange={(e) =>
                              setEssayDraftNotes((prev) => ({
                                ...prev,
                                [q.id]: e.target.value,
                              }))
                            }
                            placeholder="Opsional..."
                            className={`w-full px-3 py-1.5 border rounded-lg ${inputCls}`}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => setGradingTargetId(null)}
                className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveEssayGrading}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
              >
                Simpan Skor &amp; Hitung Nilai Akhir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
