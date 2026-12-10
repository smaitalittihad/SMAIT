import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExamActivityLog,
  ExamAttempt,
  ExamConfig,
  ExamQuestion,
  ExamSubject,
  ExamViolationLog,
  ExamViolationType,
  SchoolClass,
  Student,
  User,
} from '../../types';
import { FirestoreService } from '../../services/firestoreService';
import { detectSplitScreen, getDeviceLabel } from '../../utils/presence';
import {
  clearExamOfflineDraft,
  computeRemainingSeconds,
  computeSuspicionScore,
  doesClassMatchExam,
  formatCountdown,
  getExamScheduleWindowStatus,
  gradeAttempt,
  loadExamOfflineDraft,
  saveExamOfflineDraft,
  seededShuffle,
} from './examUtils';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  KeyRound,
  LayoutGrid,
  Lock,
  Maximize2,
  Moon,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

interface StudentExamRunnerProps {
  currentUser: User;
  student: Student | null;
  exams: ExamConfig[];
  examSubjects?: ExamSubject[];
  schoolClasses?: SchoolClass[];
  questions: ExamQuestion[];
  attempts: ExamAttempt[];
  examCategory?: 'reguler' | 'remedial';
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onActivityChange?: (detail: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

export function StudentExamRunner({
  currentUser,
  student,
  exams,
  examSubjects = [],
  schoolClasses = [],
  questions,
  attempts,
  examCategory = 'reguler',
  onSaveAttempt,
  onActivityChange,
}: StudentExamRunnerProps) {
  const isRemedialMode = examCategory === 'remedial';
  const [phase, setPhase] = useState<'list' | 'instructions' | 'active' | 'finished'>('list');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState('');

  const [isDark, setIsDark] = useState(false);
  const [fontScale, setFontScale] = useState<'normal' | 'large' | 'xlarge'>('normal');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  // Active Runner State
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [localAttempt, setLocalAttempt] = useState<ExamAttempt | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(3600);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isConfirmSubmitOpen, setIsConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Violation / Anti-Cheat Overlay State
  const [violationOverlay, setViolationOverlay] = useState<{
    count: number;
    max: number;
    title: string;
    detail: string;
    severe: boolean;
  } | null>(null);
  const [needsFullscreenPrompt, setNeedsFullscreenPrompt] = useState(false);

  // Optional Webcam state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const [webcamStatus, setWebcamStatus] = useState<'idle' | 'ready' | 'denied'>('idle');

  const sessionIdRef = useRef<string>(
    `stusess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  );
  const deviceLabelRef = useRef<string>(getDeviceLabel());
  const awayStartRef = useRef<number | null>(null);
  const lastViolationAtRef = useRef<Record<string, number>>({});
  const attemptRef = useRef<ExamAttempt | null>(null);
  attemptRef.current = localAttempt;
  const answersRef = useRef<Record<string, string>>(answers);
  answersRef.current = answers;
  const flaggedRef = useRef<string[]>(flaggedIds);
  flaggedRef.current = flaggedIds;
  const currentIdxRef = useRef<number>(currentIdx);
  currentIdxRef.current = currentIdx;
  const pendingFlushRef = useRef<boolean>(false);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const canStudentSeeScore = useCallback(
    (ex: ExamConfig): boolean => {
      const matchedSub = examSubjects.find((s) => s.name === ex.subject);
      return matchedSub ? Boolean(matchedSub.allowStudentSeeScore) : Boolean(ex.showResultToStudent);
    },
    [examSubjects]
  );

  const availableExams = useMemo(() => {
    if (!student) return [];
    return exams.filter((ex) => {
      const exIsRemedial = ex.examCategory === 'remedial';
      if (isRemedialMode !== exIsRemedial) return false;
      if (ex.status === 'draft') return false;
      if (
        isRemedialMode &&
        Array.isArray(ex.eligibleStudentIds) &&
        ex.eligibleStudentIds.length > 0 &&
        !ex.eligibleStudentIds.includes(student.id)
      ) {
        return false;
      }
      const matchedSub = examSubjects.find((s) => s.name === ex.subject);
      return doesClassMatchExam(student.classId, ex, matchedSub, schoolClasses);
    });
  }, [exams, examSubjects, schoolClasses, student, isRemedialMode]);

  const examQuestionsMap = useMemo(() => {
    const map = new Map<string, ExamQuestion>();
    questions.forEach((q) => map.set(q.id, q));
    return map;
  }, [questions]);

  const orderedExamQuestions = useMemo(() => {
    if (!selectedExam) return [];
    const examIdSet = new Set(selectedExam.questionIds);
    const baseOrder =
      localAttempt?.questionOrder && localAttempt.questionOrder.length > 0
        ? localAttempt.questionOrder.filter((qid) => examIdSet.has(qid))
        : selectedExam.questionIds;
    const baseSet = new Set(baseOrder);
    const newlyAddedIds = selectedExam.questionIds.filter((qid) => !baseSet.has(qid));
    const mergedOrder = [...baseOrder, ...newlyAddedIds];
    return mergedOrder
      .map((qid) => examQuestionsMap.get(qid))
      .filter((q): q is ExamQuestion => Boolean(q));
  }, [selectedExam, localAttempt?.questionOrder, examQuestionsMap]);

  const orderedQuestionsRef = useRef<ExamQuestion[]>(orderedExamQuestions);
  orderedQuestionsRef.current = orderedExamQuestions;

  useEffect(() => {
    if (orderedExamQuestions.length > 0 && currentIdx >= orderedExamQuestions.length) {
      setCurrentIdx(orderedExamQuestions.length - 1);
    }
  }, [orderedExamQuestions.length, currentIdx]);

  const getEffectiveOptionOrder = useCallback(
    (q: ExamQuestion): number[] => {
      const opts = q.options || [];
      const stored = localAttempt?.optionOrders?.[q.id];
      if (!stored || stored.length === 0) return opts.map((_, i) => i);
      const validStored = stored.filter((idx) => idx >= 0 && idx < opts.length);
      const missing = opts.map((_, i) => i).filter((idx) => !validStored.includes(idx));
      return [...validStored, ...missing];
    },
    [localAttempt?.optionOrders]
  );

  const remoteAttemptForSelected = useMemo(() => {
    if (!selectedExam || !student) return undefined;
    const expectedId = `exa-${selectedExam.id}__${student.id}`;
    return attempts.find((a) => a.id === expectedId);
  }, [attempts, selectedExam, student]);

  // Network online/offline listeners + auto sync pending localStorage draft
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (pendingFlushRef.current && attemptRef.current) {
        pendingFlushRef.current = false;
        const flushed: ExamAttempt = {
          ...attemptRef.current,
          answers: answersRef.current,
          flaggedQuestionIds: flaggedRef.current,
          status:
            attemptRef.current.status === 'offline'
              ? 'sedang_mengerjakan'
              : attemptRef.current.status,
          lastHeartbeatAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setLocalAttempt(flushed);
        setSaveIndicator('saved');
        onSaveAttempt(flushed).catch(() => {
          pendingFlushRef.current = true;
          setSaveIndicator('offline');
        });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSaveIndicator('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [onSaveAttempt]);

  // Helper: request fullscreen safely
  const enterFullscreen = useCallback(() => {
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (document.fullscreenElement) return;
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        Promise.resolve(el.webkitRequestFullscreen()).catch(() => {});
      }
      setNeedsFullscreenPrompt(false);
    } catch {
      // Ignore browser block
    }
  }, []);

  // Optional Webcam init & cleanup
  const stopWebcam = useCallback(() => {
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
    }
  }, []);

  const requestOptionalWebcam = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setWebcamStatus('denied');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
      webcamStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setWebcamStatus('ready');
    } catch {
      setWebcamStatus('denied');
    }
  }, []);

  useEffect(() => {
    return () => stopWebcam();
  }, [stopWebcam]);

  // Sync teacher live updates (Lock, Unlock, Extra Time, Warning, Force Submit)
  useEffect(() => {
    if (!remoteAttemptForSelected || phase !== 'active') return;
    setLocalAttempt((prev) => {
      if (!prev) return remoteAttemptForSelected;
      const merged: ExamAttempt = {
        ...prev,
        status: remoteAttemptForSelected.status,
        extraTimeMinutes: remoteAttemptForSelected.extraTimeMinutes,
        teacherWarningMessage: remoteAttemptForSelected.teacherWarningMessage,
        teacherWarningSentAt: remoteAttemptForSelected.teacherWarningSentAt,
        teacherWarningDismissedAt: remoteAttemptForSelected.teacherWarningDismissedAt,
        lockedReason: remoteAttemptForSelected.lockedReason,
        forceSubmittedBy: remoteAttemptForSelected.forceSubmittedBy,
        activeSessionId: remoteAttemptForSelected.activeSessionId,
        manualScores: remoteAttemptForSelected.manualScores,
      };
      return merged;
    });

    if (remoteAttemptForSelected.status === 'selesai') {
      stopWebcam();
      setPhase('finished');
    }
  }, [remoteAttemptForSelected, phase, stopWebcam]);

  // Final Submit handler
  const handleFinalSubmit = useCallback(
    async (reason: 'student' | 'timeout' | 'auto_violation' = 'student') => {
      if (!selectedExam || !attemptRef.current || isSubmitting) return;
      setIsSubmitting(true);
      try {
        const currentAtt = attemptRef.current;
        const examQs = orderedQuestionsRef.current;
        const graded = gradeAttempt(examQs, answersRef.current, currentAtt.manualScores);
        const nowIso = new Date().toISOString();
        const logEntry: ExamActivityLog = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: nowIso,
          actor: reason === 'student' ? 'siswa' : 'sistem',
          action:
            reason === 'timeout'
              ? 'Waktu Habis (Submit Otomatis)'
              : reason === 'auto_violation'
              ? 'Auto-Submit Pelanggaran'
              : 'Mengumpulkan Ujian',
          detail: `Skor otomatis: ${graded.autoScore}/${graded.maxPossibleScore}.`,
        };

        const finalAttempt: ExamAttempt = {
          ...currentAtt,
          questionOrder: examQs.map((q) => q.id),
          answers: answersRef.current,
          flaggedQuestionIds: flaggedRef.current,
          status: 'selesai',
          submittedAt: nowIso,
          lastHeartbeatAt: nowIso,
          remainingSecondsEstimate: 0,
          autoScore: graded.autoScore,
          manualScore: graded.manualScore,
          totalScore: graded.totalScore,
          maxPossibleScore: graded.maxPossibleScore,
          finalGradePercent: graded.finalGradePercent,
          activityLogs: [...(currentAtt.activityLogs || []), logEntry],
          updatedAt: nowIso,
        };

        setLocalAttempt(finalAttempt);
        await onSaveAttempt(finalAttempt);
        if (student) clearExamOfflineDraft(selectedExam.id, student.id);
        stopWebcam();
        setIsConfirmSubmitOpen(false);
        setPhase('finished');
      } finally {
        setIsSubmitting(false);
      }
    },
    [selectedExam, isSubmitting, onSaveAttempt, student, stopWebcam]
  );

  // Record Violation helper with cooldown & graded action
  const recordViolation = useCallback(
    (
      type: ExamViolationType,
      label: string,
      detail: string,
      severity: 'ringan' | 'sedang' | 'berat' = 'berat',
      durationSeconds?: number
    ) => {
      if (phase !== 'active' || !selectedExam || !attemptRef.current) return;
      if (attemptRef.current.status === 'selesai' || attemptRef.current.status === 'terkunci') {
        return;
      }

      const now = Date.now();
      const last = lastViolationAtRef.current[type] || 0;
      const cooldown = type === 'salin_tempel_klik_kanan' || type === 'shortcut_terlarang' ? 2000 : 1500;
      if (now - last < cooldown) return;
      lastViolationAtRef.current[type] = now;

      const cur = attemptRef.current;
      const nowIso = new Date(now).toISOString();
      const newViol: ExamViolationLog = {
        id: `viol-${now}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: nowIso,
        type,
        label,
        detail,
        durationSeconds,
        severity,
      };
      const newLog: ExamActivityLog = {
        id: `log-${now}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: nowIso,
        actor: 'sistem',
        action: `Pelanggaran: ${label}`,
        detail,
      };

      const nextViolations = [...(cur.violations || []), newViol];
      const nextCount = (cur.violationsCount || 0) + 1;
      const nextAway = (cur.totalAwaySeconds || 0) + (durationSeconds || 0);
      const nextSusp = computeSuspicionScore(nextViolations, nextAway);

      const reachedMax = nextCount >= (selectedExam.maxViolations || 3);
      let nextStatus = cur.status;
      let lockedReason = cur.lockedReason;

      if (reachedMax) {
        if (selectedExam.violationAutoAction === 'lock') {
          nextStatus = 'terkunci';
          lockedReason = `Terkunci otomatis: mencapai ${nextCount}x pelanggaran (${label}).`;
        }
      }

      const updated: ExamAttempt = {
        ...cur,
        status: nextStatus,
        lockedReason,
        answers: answersRef.current,
        flaggedQuestionIds: flaggedRef.current,
        violationsCount: nextCount,
        totalAwaySeconds: nextAway,
        suspicionScore: nextSusp,
        violations: nextViolations,
        activityLogs: [...(cur.activityLogs || []), newLog],
        lastHeartbeatAt: nowIso,
        updatedAt: nowIso,
      };

      setLocalAttempt(updated);
      if (navigator.onLine) {
        onSaveAttempt(updated).catch(() => {
          pendingFlushRef.current = true;
        });
      } else {
        pendingFlushRef.current = true;
      }

      if (reachedMax && selectedExam.violationAutoAction === 'auto_submit') {
        handleFinalSubmit('auto_violation');
        return;
      }

      setViolationOverlay({
        count: nextCount,
        max: selectedExam.maxViolations || 3,
        title:
          nextCount >= 2
            ? 'PERINGATAN KERAS: Pelanggaran Terdeteksi!'
            : 'Anda Keluar dari Halaman Ujian!',
        detail: `${label} — ${detail}. Kejadian ini otomatis dilaporkan ke Guru Pengawas.`,
        severe: nextCount >= 2,
      });
    },
    [phase, selectedExam, onSaveAttempt, handleFinalSubmit]
  );

  // Update duration on latest away violation when student returns to active tab
  const closeAwayWindow = useCallback(() => {
    if (!awayStartRef.current || !attemptRef.current) return;
    const elapsedSec = Math.max(1, Math.round((Date.now() - awayStartRef.current) / 1000));
    awayStartRef.current = null;

    const cur = attemptRef.current;
    const lastIdx = cur.violations.length - 1;
    if (lastIdx >= 0) {
      const target = cur.violations[lastIdx];
      const nextViolations = cur.violations.map((v, idx) =>
        idx === lastIdx
          ? {
              ...v,
              durationSeconds: (v.durationSeconds || 0) + elapsedSec,
              detail: `${v.detail} (Keluar selama ${elapsedSec} detik)`,
            }
          : v
      );
      const nextAway = (cur.totalAwaySeconds || 0) + elapsedSec;
      const nextSusp = computeSuspicionScore(nextViolations, nextAway);
      const updated: ExamAttempt = {
        ...cur,
        violations: nextViolations,
        totalAwaySeconds: nextAway,
        suspicionScore: nextSusp,
        activityLogs: [
          ...(cur.activityLogs || []),
          {
            id: `log-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: 'siswa',
            action: 'Kembali ke Halaman Ujian',
            detail: `Kembali aktif setelah ${elapsedSec} detik keluar dari ${target.label}.`,
          },
        ],
        updatedAt: new Date().toISOString(),
      };
      setLocalAttempt(updated);
      onSaveAttempt(updated).catch(() => {});
    }
  }, [onSaveAttempt]);

  // Countdown Timer (1s interval) + Auto-submit at 00:00 (skipped for untimed exams)
  useEffect(() => {
    if (phase !== 'active' || !selectedExam || !localAttempt) return;
    if (localAttempt.status === 'terkunci' || localAttempt.status === 'selesai') return;
    if (selectedExam.isUntimedDuration) {
      setRemainingSeconds(Number.MAX_SAFE_INTEGER);
      return;
    }

    const tick = () => {
      const rem = computeRemainingSeconds(selectedExam, attemptRef.current || undefined);
      setRemainingSeconds(rem);
      if (rem <= 0) {
        handleFinalSubmit('timeout');
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [phase, selectedExam, localAttempt?.startedAt, localAttempt?.extraTimeMinutes, localAttempt?.status, handleFinalSubmit]);

  // 20-Second Real-Time Heartbeat + Optional Webcam Snapshot (every ~60s)
  useEffect(() => {
    if (phase !== 'active' || !selectedExam || !localAttempt) return;
    if (localAttempt.status === 'terkunci' || localAttempt.status === 'selesai') return;

    let tickCount = 0;
    const hb = setInterval(() => {
      tickCount += 1;
      const cur = attemptRef.current;
      if (!cur || !navigator.onLine) return;
      const nowIso = new Date().toISOString();
      const rem = selectedExam.isUntimedDuration
        ? undefined
        : computeRemainingSeconds(selectedExam, cur);

      let snapUrl: string | undefined;
      let snapAt: string | undefined;
      if (
        selectedExam.enableWebcamSnapshot &&
        webcamStreamRef.current &&
        videoRef.current &&
        tickCount % 3 === 0
      ) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 160;
          canvas.height = 120;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(videoRef.current, 0, 0, 160, 120);
            snapUrl = canvas.toDataURL('image/jpeg', 0.55);
            snapAt = nowIso;
          }
        } catch {
          // Ignore canvas error
        }
      }

      const examQs = orderedQuestionsRef.current;
      const liveGraded = gradeAttempt(examQs, answersRef.current, cur.manualScores);

      const safeIdx = Math.min(currentIdxRef.current, Math.max(0, examQs.length - 1));
      const activeQ = examQs[safeIdx];
      const next: ExamAttempt = {
        ...cur,
        questionOrder: examQs.map((q) => q.id),
        answers: answersRef.current,
        flaggedQuestionIds: flaggedRef.current,
        currentQuestionNumber: safeIdx + 1,
        currentQuestionId: activeQ?.id,
        autoScore: liveGraded.autoScore,
        manualScore: liveGraded.manualScore,
        totalScore: liveGraded.totalScore,
        maxPossibleScore: liveGraded.maxPossibleScore,
        finalGradePercent: liveGraded.finalGradePercent,
        lastHeartbeatAt: nowIso,
        remainingSecondsEstimate: rem,
        ...(snapUrl ? { lastWebcamSnapshotDataUrl: snapUrl, lastWebcamSnapshotAt: snapAt } : {}),
        updatedAt: nowIso,
      };
      setLocalAttempt(next);
      onSaveAttempt(next).catch(() => {
        pendingFlushRef.current = true;
      });
    }, 20000);

    return () => clearInterval(hb);
  }, [phase, selectedExam, localAttempt?.id, localAttempt?.status, examQuestionsMap, onSaveAttempt]);

  // Sync active question number immediately when student switches questions
  useEffect(() => {
    if (phase !== 'active' || !selectedExam || !attemptRef.current) return;
    if (attemptRef.current.status === 'terkunci' || attemptRef.current.status === 'selesai') return;
    const activeQ = orderedQuestionsRef.current[currentIdx];
    const nextNum = currentIdx + 1;
    if (
      attemptRef.current.currentQuestionNumber === nextNum &&
      attemptRef.current.currentQuestionId === activeQ?.id
    ) {
      return;
    }
    const timer = setTimeout(() => {
      const cur = attemptRef.current;
      if (!cur || !navigator.onLine) return;
      const nowIso = new Date().toISOString();
      const updated: ExamAttempt = {
        ...cur,
        currentQuestionNumber: nextNum,
        currentQuestionId: activeQ?.id,
        lastHeartbeatAt: nowIso,
        updatedAt: nowIso,
      };
      setLocalAttempt(updated);
      onSaveAttempt(updated).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [currentIdx, phase, selectedExam, onSaveAttempt]);

  // Debounced Autosave on Answer/Flag Changes + Offline Backup + Live Score Sync
  useEffect(() => {
    if (phase !== 'active' || !selectedExam || !student || !attemptRef.current) return;

    saveExamOfflineDraft({
      examId: selectedExam.id,
      studentId: student.id,
      answers,
      flaggedQuestionIds: flaggedIds,
      updatedAt: new Date().toISOString(),
      pendingSync: !navigator.onLine,
    });

    if (!navigator.onLine) {
      pendingFlushRef.current = true;
      setSaveIndicator('offline');
      return;
    }

    setSaveIndicator('saving');
    const timer = setTimeout(() => {
      const cur = attemptRef.current;
      if (!cur) return;
      const examQs = orderedQuestionsRef.current;
      const liveGraded = gradeAttempt(examQs, answers, cur.manualScores);
      const safeIdx = Math.min(currentIdxRef.current, Math.max(0, examQs.length - 1));
      const activeQ = examQs[safeIdx];

      const updated: ExamAttempt = {
        ...cur,
        questionOrder: examQs.map((q) => q.id),
        answers,
        flaggedQuestionIds: flaggedIds,
        currentQuestionNumber: safeIdx + 1,
        currentQuestionId: activeQ?.id,
        autoScore: liveGraded.autoScore,
        manualScore: liveGraded.manualScore,
        totalScore: liveGraded.totalScore,
        maxPossibleScore: liveGraded.maxPossibleScore,
        finalGradePercent: liveGraded.finalGradePercent,
        lastHeartbeatAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setLocalAttempt(updated);
      onSaveAttempt(updated)
        .then(() => setSaveIndicator('saved'))
        .catch(() => {
          pendingFlushRef.current = true;
          setSaveIndicator('offline');
        });
    }, 1800);

    return () => clearTimeout(timer);
  }, [answers, flaggedIds, phase, selectedExam, student, examQuestionsMap, onSaveAttempt]);

  // ANTI-CHEAT EVENT LISTENERS (Tab switch, Focus loss, Fullscreen exit, Copy/Paste/Shortcuts, Resize, Dual-Tab)
  useEffect(() => {
    if (phase !== 'active' || !selectedExam || !student) return;

    // 1. BroadcastChannel multi-tab lock on the same browser
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(`alittihad_exam_tab_${selectedExam.id}_${student.id}`);
        bc.postMessage({ type: 'PING', sessionId: sessionIdRef.current });
        bc.onmessage = (ev) => {
          if (ev.data?.sessionId && ev.data.sessionId !== sessionIdRef.current) {
            recordViolation(
              'login_ganda',
              'Membuka Ujian di Tab Ganda',
              'Terdeteksi membuka halaman ujian di lebih dari satu tab browser.',
              'berat'
            );
          }
        };
      }
    } catch {
      // Ignore BroadcastChannel restriction
    }

    // 2. Page Visibility API
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        if (!awayStartRef.current) awayStartRef.current = Date.now();
        recordViolation(
          'pindah_tab',
          'Pindah Tab / Minimize Browser',
          'Siswa meninggalkan tab halaman ujian.',
          'berat'
        );
      } else {
        closeAwayWindow();
      }
    };

    // 3. Window Blur / Focus
    const onWindowBlur = () => {
      if (document.visibilityState === 'visible') {
        if (!awayStartRef.current) awayStartRef.current = Date.now();
        recordViolation(
          'kehilangan_fokus',
          'Jendela Kehilangan Fokus',
          'Siswa beralih ke jendela / aplikasi lain di luar browser ujian.',
          'berat'
        );
      }
    };
    const onWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        closeAwayWindow();
      }
    };

    // 4. Fullscreen Exit
    const onFullscreenChange = () => {
      const docAny = document as Document & { webkitFullscreenElement?: Element | null };
      const inFs = Boolean(document.fullscreenElement || docAny.webkitFullscreenElement);
      if (!inFs && selectedExam.requireFullscreen) {
        setNeedsFullscreenPrompt(true);
        recordViolation(
          'keluar_fullscreen',
          'Keluar Mode Layar Penuh (Fullscreen)',
          'Siswa menekan ESC atau keluar dari mode layar penuh saat ujian.',
          'sedang'
        );
      }
    };

    // 5. Block Copy / Cut / Paste / Right-Click / Select / Print
    const blockEvent = (e: Event, label: string) => {
      e.preventDefault();
      recordViolation(
        'salin_tempel_klik_kanan',
        label,
        `Mencoba melakukan aksi terlarang (${label}) saat ujian berlangsung.`,
        'sedang'
      );
    };
    const onCopy = (e: ClipboardEvent) => blockEvent(e, 'Salin Teks (Copy)');
    const onCut = (e: ClipboardEvent) => blockEvent(e, 'Potong Teks (Cut)');
    const onPaste = (e: ClipboardEvent) => blockEvent(e, 'Tempel Teks (Paste)');
    const onContext = (e: MouseEvent) => blockEvent(e, 'Klik Kanan');
    const onBeforePrint = (e: Event) => blockEvent(e, 'Mencetak Halaman (Print)');

    // 6. Block Forbidden Shortcuts (F12, Ctrl+Shift+I/J/C, PrintScreen, Ctrl+C/V/P/U)
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const isForbidden =
        e.key === 'F12' ||
        e.key === 'PrintScreen' ||
        (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(k)) ||
        (ctrl && ['c', 'v', 'x', 'p', 'u', 's'].includes(k));
      if (isForbidden) {
        e.preventDefault();
        recordViolation(
          'shortcut_terlarang',
          `Shortcut Terlarang (${e.key})`,
          `Menekan kombinasi tombol terlarang (${ctrl ? 'Ctrl+' : ''}${e.key}).`,
          'sedang'
        );
      }
    };

    // 7. Screen Resize / Split-screen detection
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const split = detectSplitScreen();
        if (split.isSplit) {
          recordViolation(
            'split_screen',
            'Split-Screen / Ukuran Layar Mencurigakan',
            `Ukuran jendela mengecil atau mode layar terbagi terdeteksi (${split.screenInfo}).`,
            'sedang'
          );
        }
      }, 300);
    };

    // 8. Refresh / Pagehide keepalive
    const onUnload = () => {
      const cur = attemptRef.current;
      if (!cur || cur.status === 'selesai') return;
      const nowIso = new Date().toISOString();
      const viol: ExamViolationLog = {
        id: `viol-${Date.now()}`,
        timestamp: nowIso,
        type: 'refresh_putus_koneksi',
        label: 'Refresh / Keluar Halaman Ujian',
        detail: 'Siswa memuat ulang atau menutup tab saat ujian berlangsung.',
        severity: 'sedang',
      };
      FirestoreService.saveExamAttemptKeepalive({
        ...cur,
        answers: answersRef.current,
        flaggedQuestionIds: flaggedRef.current,
        violationsCount: (cur.violationsCount || 0) + 1,
        violations: [...(cur.violations || []), viol],
        lastHeartbeatAt: nowIso,
        updatedAt: nowIso,
      });
    };

    document.addEventListener('visibilitychange', onVisChange);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onContext);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      if (bc) bc.close();
      if (resizeTimer) clearTimeout(resizeTimer);
      document.removeEventListener('visibilitychange', onVisChange);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onContext);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [phase, selectedExam, student, recordViolation, closeAwayWindow]);

  // Start or Resume Exam from Instructions screen
  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || !student) return;
    setTokenError('');

    if (selectedExam.requireToken) {
      if (tokenInput.trim().toUpperCase() !== selectedExam.token.trim().toUpperCase()) {
        setTokenError('Token ujian tidak sesuai. Periksa kembali token dari guru pengawas.');
        return;
      }
    }

    const attemptId = `exa-${selectedExam.id}__${student.id}`;
    const existing = attempts.find((a) => a.id === attemptId);
    const draft = loadExamOfflineDraft(selectedExam.id, student.id);

    if (existing?.status === 'selesai') {
      setLocalAttempt(existing);
      setPhase('finished');
      return;
    }

    if (
      !existing &&
      selectedExam.examCategory === 'remedial' &&
      !selectedExam.isFlexibleSchedule
    ) {
      const win = getExamScheduleWindowStatus(selectedExam);
      if (win.state === 'upcoming') {
        setTokenError(
          `Ujian remedial belum dimulai. Jadwal dibuka pada ${selectedExam.scheduledStart.replace('T', ' ')}.`
        );
        return;
      }
      if (win.state === 'ended') {
        setTokenError(
          `Batas jadwal pengerjaan telah berakhir pada ${selectedExam.scheduledEnd.replace('T', ' ')}.`
        );
        return;
      }
    }

    // Check dual-session login if another activeSessionId is already alive recently
    if (
      existing?.activeSessionId &&
      existing.activeSessionId !== sessionIdRef.current &&
      existing.lastHeartbeatAt &&
      Date.now() - Date.parse(existing.lastHeartbeatAt) < 15_000
    ) {
      setTokenError(
        'Akun Anda terdeteksi sedang mengerjakan ujian ini di perangkat/tab lain. Minta Guru Pengawas menekan "Reset Login" jika Anda pindah perangkat.'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const seedBase = `${selectedExam.id}_${student.id}`;
    const qOrder =
      existing?.questionOrder && existing.questionOrder.length > 0
        ? existing.questionOrder
        : selectedExam.shuffleQuestions
        ? seededShuffle(selectedExam.questionIds, seedBase)
        : [...selectedExam.questionIds];

    const optOrders: Record<string, number[]> = { ...(existing?.optionOrders || {}) };
    if (selectedExam.shuffleOptions) {
      qOrder.forEach((qid) => {
        if (!optOrders[qid]) {
          const q = examQuestionsMap.get(qid);
          if (q?.type === 'pg' && q.options && q.options.length > 0) {
            const indices = q.options.map((_, i) => i);
            optOrders[qid] = seededShuffle(indices, `${seedBase}_${qid}`);
          }
        }
      });
    }

    const mergedAnswers = {
      ...(existing?.answers || {}),
      ...(draft?.answers || {}),
    };
    const mergedFlags = Array.from(
      new Set([...(existing?.flaggedQuestionIds || []), ...(draft?.flaggedQuestionIds || [])])
    );

    const startActionLog: ExamActivityLog = {
      id: `log-${Date.now()}`,
      timestamp: nowIso,
      actor: 'siswa',
      action: existing?.startedAt ? 'Melanjutkan Ujian' : 'Memulai Ujian',
      detail: `Masuk dari ${deviceLabelRef.current}.`,
    };

    const nextAttempt: ExamAttempt = existing
      ? {
          ...existing,
          status: existing.status === 'terkunci' ? 'terkunci' : 'sedang_mengerjakan',
          activeSessionId: sessionIdRef.current,
          deviceLabel: deviceLabelRef.current,
          lastHeartbeatAt: nowIso,
          currentQuestionNumber: existing.currentQuestionNumber || 1,
          currentQuestionId: existing.currentQuestionId || qOrder[0],
          questionOrder: qOrder,
          optionOrders: optOrders,
          answers: mergedAnswers,
          flaggedQuestionIds: mergedFlags,
          activityLogs: [...(existing.activityLogs || []), startActionLog],
          updatedAt: nowIso,
        }
      : {
          id: attemptId,
          examId: selectedExam.id,
          studentId: student.id,
          studentNis: student.nis,
          studentName: student.name,
          classId: student.classId,
          status: 'sedang_mengerjakan',
          activeSessionId: sessionIdRef.current,
          deviceLabel: deviceLabelRef.current,
          startedAt: nowIso,
          lastHeartbeatAt: nowIso,
          extraTimeMinutes: 0,
          currentQuestionNumber: 1,
          currentQuestionId: qOrder[0],
          questionOrder: qOrder,
          optionOrders: optOrders,
          answers: mergedAnswers,
          flaggedQuestionIds: mergedFlags,
          manualScores: {},
          autoScore: 0,
          manualScore: 0,
          totalScore: 0,
          maxPossibleScore: 0,
          finalGradePercent: 0,
          violationsCount: 0,
          totalAwaySeconds: 0,
          suspicionScore: 0,
          violations: [],
          activityLogs: [startActionLog],
          updatedAt: nowIso,
        };

    setAnswers(mergedAnswers);
    setFlaggedIds(mergedFlags);
    setLocalAttempt(nextAttempt);
    setCurrentIdx(0);
    await onSaveAttempt(nextAttempt).catch(() => {});

    if (selectedExam.requireFullscreen) {
      enterFullscreen();
    }
    setPhase('active');
  };

  useEffect(() => {
    if (!onActivityChange) return;
    const prefix = isRemedialMode ? 'Ujian Remedial' : 'Ujian';
    if (phase === 'list') {
      onActivityChange(isRemedialMode ? 'Daftar Ujian Remedial' : 'Daftar Ujian Online');
      return;
    }
    if (phase === 'instructions' && selectedExam) {
      onActivityChange(`Persiapan ${prefix}: ${selectedExam.subject} — ${selectedExam.title}`);
      return;
    }
    if (phase === 'active' && selectedExam) {
      onActivityChange(
        `Mengerjakan ${prefix}: ${selectedExam.subject} — ${selectedExam.title} (Soal No. ${currentIdx + 1})`
      );
      return;
    }
    if (phase === 'finished' && selectedExam) {
      onActivityChange(`Hasil ${prefix}: ${selectedExam.subject} — ${selectedExam.title}`);
    }
  }, [phase, selectedExam, currentIdx, onActivityChange, isRemedialMode]);

  if (!student) {
    return (
      <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Akun Siswa Tidak Terhubung</h3>
        <p className="text-xs text-slate-500">
          Hubungi admin sekolah untuk menautkan akun Anda dengan data siswa aktif.
        </p>
      </div>
    );
  }

  const cardBg = isDark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const pageCls = isDark
    ? 'bg-slate-900 text-slate-100 p-4 sm:p-6 rounded-3xl border border-slate-800 space-y-5'
    : 'space-y-5';
  const promptSizeCls =
    fontScale === 'xlarge' ? 'text-lg sm:text-xl' : fontScale === 'large' ? 'text-base sm:text-lg' : 'text-sm sm:text-base';

  // PHASE 1: Exam Dashboard List
  if (phase === 'list') {
    return (
      <div className={pageCls}>
        <div
          className={`${
            isRemedialMode
              ? 'bg-gradient-to-r from-rose-900 via-slate-900 to-emerald-950'
              : 'bg-gradient-to-r from-emerald-800 via-emerald-900 to-teal-950'
          } text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
        >
          <div>
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
              {isRemedialMode ? 'Portal Ujian Remedial Siswa' : 'Portal Ujian Online Siswa'}
            </span>
            <h2 className="text-xl font-black mt-1.5">
              {isRemedialMode ? 'Daftar Ujian Remedial' : 'Daftar Ujian'} — {student.name} ({student.classId})
            </h2>
            <p className="text-xs text-emerald-100/80">
              {isRemedialMode
                ? 'Ujian remedial aktif yang dibuka oleh Admin sekolah. Jawaban tersimpan otomatis & aman.'
                : 'Pilih jadwal ujian aktif di bawah ini. Jawaban tersimpan otomatis & aman meski koneksi terputus sementara.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsDark((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold self-start sm:self-auto cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </div>

        {availableExams.length === 0 ? (
          <div className={`p-10 rounded-2xl border text-center space-y-2 ${cardBg}`}>
            <Clock className="w-10 h-10 text-slate-400 mx-auto" />
            <p className="text-sm font-bold">
              {isRemedialMode ? 'Belum Ada Jadwal Ujian Remedial Aktif' : 'Belum Ada Jadwal Ujian Tersedia'}
            </p>
            <p className="text-xs text-slate-400">
              {isRemedialMode
                ? `Saat admin mengaktifkan ujian remedial untuk kelas ${student.classId}, jadwal akan muncul otomatis di sini.`
                : `Saat guru mengaktifkan ujian untuk kelas ${student.classId}, jadwal akan muncul otomatis di sini.`}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {availableExams.map((ex) => {
              const att = attempts.find((a) => a.id === `exa-${ex.id}__${student.id}`);
              const status = att?.status;
              const schedWin =
                isRemedialMode && !ex.isFlexibleSchedule
                  ? getExamScheduleWindowStatus(ex)
                  : { isWithinWindow: true, state: 'flexible' as const };
              const canEnterNow =
                status === 'sedang_mengerjakan' ||
                status === 'terkunci' ||
                schedWin.isWithinWindow;

              return (
                <div
                  key={ex.id}
                  className={`p-5 rounded-2xl border shadow-xs flex flex-col justify-between gap-4 ${cardBg}`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-md bg-emerald-600/15 text-emerald-500 text-[11px] font-bold">
                        {ex.subject}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold uppercase ${
                          status === 'selesai'
                            ? 'bg-indigo-500/15 text-indigo-500'
                            : status === 'terkunci'
                            ? 'bg-rose-500/15 text-rose-500'
                            : status === 'sedang_mengerjakan'
                            ? 'bg-amber-500/15 text-amber-500'
                            : ex.status === 'aktif'
                            ? schedWin.state === 'upcoming'
                              ? 'bg-amber-500/15 text-amber-500'
                              : schedWin.state === 'ended'
                              ? 'bg-slate-500/15 text-slate-400'
                              : 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {status === 'selesai'
                          ? 'Sudah Selesai'
                          : status === 'terkunci'
                          ? 'Terkunci (Hubungi Guru)'
                          : status === 'sedang_mengerjakan'
                          ? 'Sedang Dikerjakan'
                          : ex.status === 'aktif'
                          ? schedWin.state === 'upcoming'
                            ? 'Belum Masuk Jadwal'
                            : schedWin.state === 'ended'
                            ? 'Jadwal Berakhir'
                            : 'Siap Dikerjakan'
                          : 'Ditutup'}
                      </span>
                    </div>

                    <h3 className="text-base font-extrabold">{ex.title}</h3>
                    <div className="text-xs text-slate-400 space-y-0.5">
                      <p>
                        Jumlah Soal: <strong>{ex.questionIds.length}</strong> · Durasi:{' '}
                        <strong>
                          {ex.isUntimedDuration
                            ? 'Bebas Waktu (Tanpa Timer)'
                            : `${ex.durationMinutes} Menit`}
                        </strong>
                      </p>
                      <p>
                        Jadwal:{' '}
                        {ex.isFlexibleSchedule ? (
                          <strong className="text-emerald-500">Bebas Kapan Saja</strong>
                        ) : (
                          <>
                            {ex.scheduledStart.replace('T', ' ')} s/d{' '}
                            {ex.scheduledEnd.replace('T', ' ')}
                          </>
                        )}
                      </p>
                      {status === 'selesai' && att && (
                        <p className="font-bold text-emerald-500 pt-1">
                          {canStudentSeeScore(ex)
                            ? `Skor Anda: ${att.finalGradePercent}`
                            : 'Skor disembunyikan oleh pengawas/admin'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-500/15">
                    {status === 'selesai' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          setLocalAttempt(att || null);
                          setPhase('finished');
                        }}
                        className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Lihat Ringkasan Ujian
                      </button>
                    ) : ex.status === 'selesai' ? (
                      <span className="text-xs font-bold text-slate-400">
                        Jadwal ujian telah ditutup oleh guru.
                      </span>
                    ) : !canEnterNow ? (
                      <span className="text-xs font-bold text-amber-500">
                        {schedWin.state === 'upcoming'
                          ? `Dibuka pada ${ex.scheduledStart.replace('T', ' ')}`
                          : `Batas waktu berakhir pada ${ex.scheduledEnd.replace('T', ' ')}`}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          setTokenInput('');
                          setTokenError('');
                          setPhase('instructions');
                        }}
                        className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
                      >
                        {status === 'sedang_mengerjakan' || status === 'terkunci'
                          ? 'Lanjutkan Ujian'
                          : 'Buka Instruksi & Mulai'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // PHASE 2: Instructions & Token Verification
  if (phase === 'instructions' && selectedExam) {
    return (
      <div className={`max-w-2xl mx-auto p-5 sm:p-7 rounded-3xl border shadow-xl space-y-5 ${cardBg}`}>
        <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
          <button
            type="button"
            onClick={() => setPhase('list')}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-emerald-500 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>
          <span className="px-2.5 py-0.5 rounded-md bg-emerald-600/15 text-emerald-500 text-xs font-bold">
            {selectedExam.subject}
          </span>
        </div>

        <div>
          <h2 className="text-xl font-black">{selectedExam.title}</h2>
          <p className="text-xs text-slate-400 mt-1">
            Peserta: <strong>{student.name}</strong> ({student.nis} · Kelas {student.classId})
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
          <div className="p-3 rounded-xl border border-slate-500/20">
            <span className="text-slate-400 block text-[10px] font-bold uppercase">Durasi</span>
            <p className="font-black text-base">
              {selectedExam.isUntimedDuration ? 'Bebas' : `${selectedExam.durationMinutes} mnt`}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-slate-500/20">
            <span className="text-slate-400 block text-[10px] font-bold uppercase">Jumlah Soal</span>
            <p className="font-black text-base">{selectedExam.questionIds.length} Butir</p>
          </div>
          <div className="p-3 rounded-xl border border-slate-500/20">
            <span className="text-slate-400 block text-[10px] font-bold uppercase">Batas Curang</span>
            <p className="font-black text-base text-rose-500">{selectedExam.maxViolations}x</p>
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 space-y-2 text-xs">
          <p className="font-extrabold text-amber-600 flex items-center gap-1.5 uppercase">
            <ShieldAlert className="w-4 h-4" />
            <span>Tata Tertib &amp; Sistem Pengawasan Anti-Curang</span>
          </p>
          <p className="whitespace-pre-line leading-relaxed opacity-90">
            {selectedExam.instructions ||
              'Kerjakan soal dengan jujur. Sistem mencatat perpindahan tab, keluar fullscreen, split-screen, dan klik kanan secara real-time.'}
          </p>
          <ul className="list-disc pl-5 space-y-1 opacity-90 pt-1">
            {selectedExam.requireFullscreen && (
              <li>Wajib menggunakan mode layar penuh (Fullscreen) selama ujian.</li>
            )}
            <li>
              Pelanggaran ke-{selectedExam.maxViolations} akan otomatis{' '}
              <strong>
                {selectedExam.violationAutoAction === 'lock'
                  ? 'MENGUNCI UJIAN (harus dibuka Guru Pengawas)'
                  : 'MENGUMPULKAN JAWABAN OTOMATIS'}
              </strong>
              .
            </li>
          </ul>
        </div>

        {selectedExam.enableWebcamSnapshot && (
          <div className="p-3.5 rounded-2xl border border-sky-500/30 bg-sky-500/10 text-xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-bold flex items-center gap-1.5 text-sky-500">
                <Camera className="w-4 h-4" />
                <span>Verifikasi Kamera Opsional Aktif</span>
              </p>
              <p className="text-[11px] opacity-80">
                {webcamStatus === 'ready'
                  ? 'Kamera siap untuk snapshot berkala.'
                  : webcamStatus === 'denied'
                  ? 'Kamera tidak tersedia/ditolak; Anda tetap dapat melanjutkan dengan pengawasan guru.'
                  : 'Aktifkan kamera jika diminta oleh guru pengawas.'}
              </p>
            </div>
            {webcamStatus !== 'ready' && (
              <button
                type="button"
                onClick={requestOptionalWebcam}
                className="px-3 py-1.5 rounded-xl bg-sky-600 text-white font-bold cursor-pointer"
              >
                Aktifkan Kamera
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleStartExam} className="space-y-3">
          {selectedExam.requireToken ? (
            <div>
              <label className="block text-xs font-bold mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-500" />
                <span>Masukkan Token Ujian dari Guru *</span>
              </label>
              <input
                type="text"
                required
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="Contoh: MTK89A"
                className={`w-full px-4 py-2.5 border rounded-xl font-mono text-sm font-black tracking-widest uppercase ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 text-xs font-bold">
              Akses token telah dibuka oleh Guru / Super Admin. Anda dapat langsung memulai ujian.
            </div>
          )}

          {tokenError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs font-bold">
              {tokenError}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-black shadow-lg cursor-pointer"
          >
            Mulai Ujian Sekarang
          </button>
        </form>
      </div>
    );
  }

  // PHASE 4: Finished / Results Page
  if (phase === 'finished' && selectedExam && localAttempt) {
    const hasEssay = orderedExamQuestions.some((q) => q.type === 'esai');
    const graded = gradeAttempt(
      orderedExamQuestions,
      localAttempt.answers,
      localAttempt.manualScores
    );

    return (
      <div className={`max-w-xl mx-auto p-6 sm:p-8 rounded-3xl border shadow-xl text-center space-y-5 ${cardBg}`}>
        <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <div>
          <span className="px-3 py-1 rounded-md bg-emerald-600/15 text-emerald-500 text-[11px] font-extrabold uppercase">
            Ujian Selesai &amp; Tersimpan
          </span>
          <h2 className="text-xl font-black mt-2">{selectedExam.title}</h2>
          <p className="text-xs text-slate-400 mt-1">
            Terima kasih, <strong>{student.name}</strong> ({student.nis}). Jawaban Anda telah berhasil dikumpulkan.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl border border-slate-500/20">
            <span className="text-slate-400 block">Soal Terjawab</span>
            <p className="text-lg font-black">
              {Object.values(localAttempt.answers).filter((v) => v?.trim()).length} /{' '}
              {orderedExamQuestions.length}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl border border-slate-500/20">
            <span className="text-slate-400 block">Catatan Pelanggaran</span>
            <p
              className={`text-lg font-black ${
                localAttempt.violationsCount > 0 ? 'text-rose-500' : 'text-emerald-500'
              }`}
            >
              {localAttempt.violationsCount}x ({localAttempt.totalAwaySeconds} dtk)
            </p>
          </div>
        </div>

        {canStudentSeeScore(selectedExam) ? (
          <div className="p-4 rounded-2xl bg-emerald-600/15 border border-emerald-500/30 space-y-1">
            <span className="text-[11px] font-bold uppercase text-emerald-500">
              Nilai Sementara / Akhir
            </span>
            <p className="text-3xl font-black text-emerald-500 tabular-nums">{graded.finalGradePercent}</p>
            <p className="text-xs opacity-80">
              Skor: {graded.totalScore} / {graded.maxPossibleScore}
              {hasEssay ? ' · (Soal Esai menunggu koreksi manual guru)' : ''}
            </p>
            {isRemedialMode && typeof selectedExam.remedialPassingGrade === 'number' && (
              <p className="text-xs font-bold pt-1">
                Batas Lulus Remedial ({selectedExam.remedialPassingGrade}):{' '}
                <span
                  className={
                    graded.finalGradePercent >= selectedExam.remedialPassingGrade
                      ? 'text-emerald-500'
                      : 'text-rose-500'
                  }
                >
                  {graded.finalGradePercent >= selectedExam.remedialPassingGrade
                    ? 'LULUS REMEDIAL'
                    : 'BELUM MEMENUHI KKM'}
                </span>
              </p>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl border border-slate-500/20 text-xs text-slate-400">
            Nilai belum diizinkan tampil oleh Super Admin pada pengaturan mapel ujian ini.
          </div>
        )}

        <button
          type="button"
          onClick={() => setPhase('list')}
          className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
        >
          Kembali ke Daftar Ujian
        </button>
      </div>
    );
  }

  // PHASE 3: Active Exam Runner
  const currentQ = orderedExamQuestions[currentIdx] || null;
  const answeredCount = orderedExamQuestions.filter((q) => Boolean((answers[q.id] || '').trim())).length;
  const flaggedCount = flaggedIds.length;
  const showTeacherWarning =
    Boolean(localAttempt?.teacherWarningMessage) &&
    localAttempt?.teacherWarningSentAt !== localAttempt?.teacherWarningDismissedAt;

  // Locked screen (if teacher locked or max violations reached)
  if (localAttempt?.status === 'terkunci') {
    return (
      <div className={`max-w-lg mx-auto p-6 sm:p-8 rounded-3xl border-2 border-rose-500 shadow-2xl text-center space-y-4 ${cardBg}`}>
        <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-500 flex items-center justify-center mx-auto">
          <Lock className="w-9 h-9" />
        </div>
        <h2 className="text-xl font-black text-rose-500">Ujian Anda Terkunci</h2>
        <p className="text-xs leading-relaxed">
          {localAttempt.lockedReason ||
            'Akses ujian dikunci oleh sistem anti-curang atau Guru Pengawas.'}
        </p>
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-bold">
          Harap melapor ke Guru Pengawas agar membuka kunci ujian Anda. Halaman ini akan otomatis terbuka kembali segera setelah guru menekan &ldquo;Buka Kunci&rdquo;.
        </div>
      </div>
    );
  }

  return (
    <div className={`select-none ${pageCls}`}>
      {/* Hidden small webcam preview if enabled */}
      {selectedExam?.enableWebcamSnapshot && (
        <video ref={videoRef} autoPlay muted playsInline className="hidden" />
      )}

      {/* Violation Graded Fullscreen Modal */}
      {violationOverlay && (
        <div className="fixed inset-0 z-[70] bg-rose-950/95 text-white flex items-center justify-center p-5">
          <div className="max-w-md w-full bg-slate-900 border-2 border-rose-400 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <ShieldAlert className="w-14 h-14 text-rose-400 mx-auto" />
            <span className="px-3 py-1 rounded-full bg-rose-600 text-[11px] font-extrabold uppercase">
              Pelanggaran {violationOverlay.count} / {violationOverlay.max}
            </span>
            <h3 className="text-xl font-black text-rose-300">{violationOverlay.title}</h3>
            <p className="text-xs text-slate-200 leading-relaxed">{violationOverlay.detail}</p>
            <button
              type="button"
              onClick={() => {
                setViolationOverlay(null);
                if (selectedExam?.requireFullscreen) enterFullscreen();
              }}
              className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
            >
              Saya Mengerti &amp; Kembali ke Ujian
            </button>
          </div>
        </div>
      )}

      {/* Teacher Live Warning Banner */}
      {showTeacherWarning && localAttempt && (
        <div className="p-4 rounded-2xl bg-amber-400 text-slate-950 border-2 border-amber-600 shadow-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <div className="text-xs">
              <p className="font-extrabold uppercase tracking-wider">Pesan dari Guru Pengawas</p>
              <p className="font-bold text-sm">{localAttempt.teacherWarningMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const updated: ExamAttempt = {
                ...localAttempt,
                teacherWarningDismissedAt: localAttempt.teacherWarningSentAt,
                updatedAt: new Date().toISOString(),
              };
              setLocalAttempt(updated);
              onSaveAttempt(updated).catch(() => {});
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      )}

      {/* Fullscreen Re-entry Bar */}
      {needsFullscreenPrompt && selectedExam?.requireFullscreen && (
        <div className="p-3 rounded-2xl bg-rose-600 text-white text-xs font-bold flex items-center justify-between gap-2">
          <span>Mode Fullscreen wajib diaktifkan selama mengerjakan ujian.</span>
          <button
            type="button"
            onClick={enterFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-rose-700 font-extrabold cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Masuk Fullscreen</span>
          </button>
        </div>
      )}

      {/* Sticky Top Exam Header */}
      <div className={`sticky top-2 z-30 p-3.5 sm:p-4 rounded-2xl border shadow-md flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-black truncate">{selectedExam?.title}</p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span>
              Terjawab: <strong className="text-emerald-500">{answeredCount}</strong>/
              {orderedExamQuestions.length}
            </span>
            <span className="inline-flex items-center gap-1">
              {isOnline ? (
                <Wifi className="w-3 h-3 text-emerald-500" />
              ) : (
                <WifiOff className="w-3 h-3 text-rose-500" />
              )}
              {saveIndicator === 'offline'
                ? 'Offline (Tersimpan Lokal)'
                : saveIndicator === 'saving'
                ? 'Menyimpan...'
                : 'Tersimpan Otomatis'}
            </span>
            {localAttempt && localAttempt.violationsCount > 0 && (
              <span className="text-rose-500 font-bold">
                Pelanggaran: {localAttempt.violationsCount}/{selectedExam?.maxViolations}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Font Accessibility + Theme */}
          <button
            type="button"
            onClick={() =>
              setFontScale((f) => (f === 'normal' ? 'large' : f === 'large' ? 'xlarge' : 'normal'))
            }
            className="px-2.5 py-1.5 rounded-xl border border-slate-500/30 text-xs font-extrabold cursor-pointer"
            title="Ubah Ukuran Huruf Soal"
          >
            {fontScale === 'normal' ? 'A' : fontScale === 'large' ? 'A+' : 'A++'}
          </button>
          <button
            type="button"
            onClick={() => setIsDark((v) => !v)}
            className="p-2 rounded-xl border border-slate-500/30 cursor-pointer"
            title="Mode Terang / Gelap"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Countdown Timer or Untimed Pill */}
          <div
            className={`px-3.5 py-1.5 rounded-xl font-mono text-sm font-black flex items-center gap-1.5 ${
              selectedExam?.isUntimedDuration
                ? 'bg-emerald-900 text-emerald-200'
                : remainingSeconds <= 300
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-slate-900 text-amber-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>
              {selectedExam?.isUntimedDuration
                ? 'Bebas Waktu'
                : formatCountdown(remainingSeconds)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="lg:hidden inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold cursor-pointer"
          >
            <LayoutGrid className="w-4 h-4" />
            <span>No. Soal</span>
          </button>
        </div>
      </div>

      {/* Main Responsive Split: Question Card + Navigation Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 space-y-4">
          {currentQ ? (
            <div className={`p-5 sm:p-6 rounded-2xl border shadow-xs space-y-4 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-500/20 pb-3">
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-emerald-700 text-white text-xs font-black">
                    Soal No. {currentIdx + 1}
                  </span>
                  <span className="text-[11px] font-bold uppercase text-slate-400">
                    {currentQ.type === 'pg'
                      ? 'Pilihan Ganda'
                      : currentQ.type === 'benar_salah'
                      ? 'Benar / Salah'
                      : currentQ.type === 'isian'
                      ? 'Isian Singkat'
                      : 'Esai / Uraian'}{' '}
                    · {currentQ.points} poin
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setFlaggedIds((prev) =>
                      prev.includes(currentQ.id)
                        ? prev.filter((id) => id !== currentQ.id)
                        : [...prev, currentQ.id]
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    flaggedIds.includes(currentQ.id)
                      ? 'bg-amber-400 border-amber-500 text-slate-950'
                      : 'border-slate-500/30 text-slate-400 hover:border-amber-400'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{flaggedIds.includes(currentQ.id) ? 'Ditandai Ragu' : 'Ragu-ragu'}</span>
                </button>
              </div>

              <p className={`font-semibold whitespace-pre-line leading-relaxed ${promptSizeCls}`}>
                {currentQ.prompt}
              </p>

              {currentQ.formulaNote && (
                <div
                  className={`p-3 rounded-xl border font-mono text-sm ${
                    isDark
                      ? 'bg-slate-900 border-slate-700 text-amber-300'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  {currentQ.formulaNote}
                </div>
              )}

              {currentQ.imageUrl && (
                <img
                  src={currentQ.imageUrl}
                  alt="Gambar Soal"
                  className="max-h-72 rounded-xl border border-slate-300 object-contain bg-white mx-auto"
                />
              )}

              {/* Answer Input per Type */}
              {currentQ.type === 'pg' && currentQ.options && (
                <div className="space-y-2.5 pt-2">
                  {getEffectiveOptionOrder(currentQ).map((origIdx, displayIdx) => {
                    const optText = currentQ.options?.[origIdx];
                    if (optText === undefined) return null;
                    const originalLetter = OPTION_LETTERS[origIdx];
                    const displayLetter = OPTION_LETTERS[displayIdx];
                    const isSelected = (answers[currentQ.id] || '').toUpperCase() === originalLetter;

                    return (
                      <button
                        key={originalLetter}
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({ ...prev, [currentQ.id]: originalLetter }))
                        }
                        className={`w-full text-left p-3.5 rounded-2xl border-2 flex items-start gap-3 transition cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600/15 border-emerald-600 font-bold'
                            : isDark
                            ? 'bg-slate-900/70 border-slate-700 hover:border-emerald-500/60'
                            : 'bg-slate-50 border-slate-200 hover:border-emerald-500'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-black text-xs shrink-0 ${
                            isSelected
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-500/20'
                          }`}
                        >
                          {displayLetter}
                        </span>
                        <span className={promptSizeCls}>{optText}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQ.type === 'benar_salah' && (
                <div className="grid grid-cols-2 gap-3 pt-2">
                  {['Benar', 'Salah'].map((choice) => {
                    const isSelected = answers[currentQ.id] === choice;
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: choice }))}
                        className={`py-4 rounded-2xl border-2 font-extrabold text-sm cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-500/30 hover:border-emerald-500'
                        }`}
                      >
                        {choice}
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQ.type === 'isian' && (
                <div className="pt-2">
                  <label className="block text-xs font-bold mb-1.5 text-slate-400">
                    Ketik Jawaban Singkat Anda:
                  </label>
                  <input
                    type="text"
                    value={answers[currentQ.id] || ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                    }
                    placeholder="Tulis jawaban singkat..."
                    className={`w-full px-4 py-3 border-2 rounded-2xl text-sm font-semibold ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              )}

              {currentQ.type === 'esai' && (
                <div className="pt-2">
                  <label className="block text-xs font-bold mb-1.5 text-slate-400">
                    Tulis Jawaban Uraian Lengkap Anda:
                  </label>
                  <textarea
                    rows={5}
                    value={answers[currentQ.id] || ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                    }
                    placeholder="Ketik jawaban esai Anda di sini..."
                    className={`w-full px-4 py-3 border-2 rounded-2xl text-sm leading-relaxed ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              )}

              {/* Prev / Next Navigation Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-500/20">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-500/30 text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                {currentIdx < orderedExamQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIdx((i) => Math.min(orderedExamQuestions.length - 1, i + 1))
                    }
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsConfirmSubmitOpen(true)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Selesai &amp; Kumpulkan</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={`p-8 rounded-2xl border text-center text-xs ${cardBg}`}>
              Tidak ada butir soal pada ujian ini.
            </div>
          )}
        </div>

        {/* Desktop Question Number Navigation */}
        <div className="hidden lg:block lg:col-span-4 space-y-4">
          <div className={`p-4 rounded-2xl border shadow-xs space-y-4 sticky top-24 ${cardBg}`}>
            <h4 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-emerald-500" />
              <span>Navigasi Nomor Soal</span>
            </h4>

            <div className="grid grid-cols-5 gap-2 tabular-nums">
              {orderedExamQuestions.map((q, idx) => {
                const isAnswered = Boolean((answers[q.id] || '').trim());
                const isFlagged = flaggedIds.includes(q.id);
                const isCurrent = idx === currentIdx;

                let btnCls = isDark
                  ? 'bg-slate-900 border-slate-700 text-slate-300'
                  : 'bg-slate-100 border-slate-200 text-slate-700';
                if (isFlagged) {
                  btnCls = 'bg-amber-400 border-amber-500 text-slate-950 font-black';
                } else if (isAnswered) {
                  btnCls = 'bg-emerald-600 border-emerald-700 text-white font-bold';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-xl border text-xs font-mono transition cursor-pointer ${btnCls} ${
                      isCurrent ? 'ring-2 ring-offset-2 ring-sky-500' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 text-[11px] pt-2 border-t border-slate-500/20">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Terjawab
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Ragu-ragu
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-300 inline-block" /> Belum
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsConfirmSubmitOpen(true)}
              className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Kumpulkan Ujian ({answeredCount}/{orderedExamQuestions.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Number Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 lg:hidden">
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold">Pilih Nomor Soal</h4>
              <button type="button" onClick={() => setIsDrawerOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {orderedExamQuestions.map((q, idx) => {
                const isAnswered = Boolean((answers[q.id] || '').trim());
                const isFlagged = flaggedIds.includes(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setIsDrawerOpen(false);
                    }}
                    className={`h-10 rounded-xl border text-xs font-bold cursor-pointer ${
                      isFlagged
                        ? 'bg-amber-400 border-amber-500 text-slate-950'
                        : isAnswered
                        ? 'bg-emerald-600 border-emerald-700 text-white'
                        : 'border-slate-500/30'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                setIsConfirmSubmitOpen(true);
              }}
              className="w-full py-3 rounded-xl bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
            >
              Selesai &amp; Kumpulkan Ujian
            </button>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {isConfirmSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center gap-2 text-emerald-500 font-extrabold text-base">
              <ShieldCheck className="w-5 h-5" />
              <span>Konfirmasi Pengumpulan Ujian</span>
            </div>
            <div className="text-xs space-y-1.5 leading-relaxed">
              <p>
                Soal Terjawab: <strong>{answeredCount}</strong> dari{' '}
                <strong>{orderedExamQuestions.length}</strong> butir.
              </p>
              {orderedExamQuestions.length - answeredCount > 0 && (
                <p className="text-rose-500 font-bold">
                  Masih ada {orderedExamQuestions.length - answeredCount} soal yang belum dijawab!
                </p>
              )}
              {flaggedCount > 0 && (
                <p className="text-amber-500 font-bold">
                  Masih ada {flaggedCount} soal bertanda ragu-ragu.
                </p>
              )}
              <p className="opacity-80">
                Setelah dikumpulkan, jawaban tidak dapat diubah lagi. Lanjutkan?
              </p>
            </div>
            <div className="flex justify-end gap-2 text-xs pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmSubmitOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-400/30 font-bold cursor-pointer"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleFinalSubmit('student')}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {isSubmitting ? 'Mengumpulkan...' : 'Ya, Kumpulkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
