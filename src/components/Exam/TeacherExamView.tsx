import React, { useEffect, useMemo, useState } from 'react';
import {
  ExamAttempt,
  ExamAutoAction,
  ExamConfig,
  ExamQuestion,
  ExamStatus,
  ExamSubject,
  LetterheadConfig,
  Student,
  StudentAccountRecord,
  User,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import { generateExamToken } from './examUtils';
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
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';

interface TeacherExamViewProps {
  initialSection?: 'ujian' | 'ujian_soal' | 'ujian_pantau';
  currentUser: User;
  users: User[];
  examSubjects: ExamSubject[];
  studentAccounts: Record<string, StudentAccountRecord>;
  questions: ExamQuestion[];
  exams: ExamConfig[];
  attempts: ExamAttempt[];
  students: Student[];
  availableClasses: string[];
  letterhead?: LetterheadConfig;
  onSaveExamSubject: (subject: ExamSubject) => Promise<void>;
  onDeleteExamSubject: (subjectId: string) => Promise<void>;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[]) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onSaveExam: (exam: ExamConfig) => Promise<void>;
  onDeleteExam: (examId: string) => Promise<void>;
  onSaveAttempt: (attempt: ExamAttempt) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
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
  examSubjects,
  studentAccounts,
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
}: TeacherExamViewProps) {
  const isSuperAdmin = currentUser.role === 'super_admin';

  const sectionToTab = (sec: 'ujian' | 'ujian_soal' | 'ujian_pantau'): 'ujian' | 'bank' | 'monitoring' =>
    sec === 'ujian_soal' ? 'bank' : sec === 'ujian_pantau' ? 'monitoring' : 'ujian';

  const [activeTab, setActiveTab] = useState<'ujian' | 'bank' | 'monitoring' | 'nilai'>(() =>
    sectionToTab(initialSection)
  );
  useEffect(() => {
    setActiveTab(sectionToTab(initialSection));
  }, [initialSection]);

  const [selectedMonitorExamId, setSelectedMonitorExamId] = useState<string>(
    () => exams[0]?.id || ''
  );
  const [isDark, setIsDark] = useState<boolean>(false);
  const [copiedTokenId, setCopiedTokenId] = useState<string>('');

  const assignedSubjects = useMemo(
    () =>
      isSuperAdmin
        ? examSubjects
        : examSubjects.filter((s) => s.teacherUserIds.includes(currentUser.id)),
    [examSubjects, isSuperAdmin, currentUser.id]
  );

  // Exam create/edit modal state
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(assignedSubjects[0]?.name || 'Matematika Wajib');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(
    '1. Berdoalah sebelum mengerjakan soal.\n2. Dilarang berpindah tab, membuka aplikasi lain, atau menyalin soal.\n3. Pastikan koneksi internet stabil hingga tombol Selesai diklik.'
  );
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
  const [showResultToStudent, setShowResultToStudent] = useState(true);
  const [examStatus, setExamStatus] = useState<ExamStatus>('aktif');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [pickerSubjectFilter, setPickerSubjectFilter] = useState('all');
  const [isSavingExam, setIsSavingExam] = useState(false);

  const openCreateExamModal = () => {
    const firstSub = assignedSubjects[0] || examSubjects[0];
    const defaultSubName = firstSub?.name || 'Matematika Wajib';
    const matchingQs = questions.filter((q) => q.subject === defaultSubName);

    setEditingExamId(null);
    setTitle('');
    setSubject(defaultSubName);
    setDescription('');
    setInstructions(
      '1. Berdoalah sebelum mengerjakan soal.\n2. Dilarang berpindah tab, split-screen, atau keluar dari mode layar penuh.\n3. Setiap pelanggaran tercatat real-time di dashboard guru pengawas.'
    );
    setTargetClassIds(
      firstSub && firstSub.classIds.length > 0
        ? [...firstSub.classIds]
        : currentUser.role === 'walas' && currentUser.assignedClassId
        ? [currentUser.assignedClassId]
        : []
    );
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
    setShowResultToStudent(true);
    setExamStatus('aktif');
    setPickerSubjectFilter(matchingQs.length > 0 ? defaultSubName : 'all');
    setSelectedQuestionIds(
      (matchingQs.length > 0 ? matchingQs : questions).slice(0, 10).map((q) => q.id)
    );
    setIsExamModalOpen(true);
  };

  const openEditExamModal = (ex: ExamConfig) => {
    setEditingExamId(ex.id);
    setTitle(ex.title);
    setSubject(ex.subject);
    setDescription(ex.description || '');
    setInstructions(ex.instructions || '');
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
    setSelectedQuestionIds([...(ex.questionIds || [])]);
    setIsExamModalOpen(true);
  };

  const handleSaveExamForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subject.trim()) return;
    setIsSavingExam(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingExamId ? exams.find((x) => x.id === editingExamId) : undefined;
      const newId =
        editingExamId ||
        sanitizeDocId(`ex-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, 'exm');

      const payload: ExamConfig = {
        id: newId,
        title: title.trim(),
        subject: subject.trim(),
        description: description.trim() || undefined,
        instructions: instructions.trim() || undefined,
        targetClassIds,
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
    if (pickerSubjectFilter === 'all') return questions;
    return questions.filter((q) => q.subject === pickerSubjectFilter);
  }, [questions, pickerSubjectFilter]);

  const pickerSubjects = useMemo(
    () => Array.from(new Set(questions.map((q) => q.subject).filter(Boolean))).sort(),
    [questions]
  );

  const selectedPointsTotal = useMemo(() => {
    const idSet = new Set(selectedQuestionIds);
    return questions.filter((q) => idSet.has(q.id)).reduce((acc, q) => acc + (q.points || 0), 0);
  }, [questions, selectedQuestionIds]);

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
            <span className="px-2.5 py-0.5 rounded-md bg-amber-400 text-emerald-950 text-[11px] font-extrabold uppercase">
              Ujian Online &amp; Pengawasan Live
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-white/10 text-emerald-200 text-[11px] font-bold">
              Anti-Curang Real-Time
            </span>
          </div>
          <h2 className="text-xl font-black mt-1.5">
            Pusat Manajemen Ujian, Bank Soal &amp; Monitoring Guru
          </h2>
          <p className="text-xs text-emerald-200/80 mt-0.5">
            Kelola soal PG/BS/Isian/Esai, atur token &amp; aturan kecurangan, pantau progres siswa tiap 5 detik, dan nilai otomatis/manual.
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
          <button
            type="button"
            onClick={openCreateExamModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-extrabold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Ujian Baru</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          {
            id: 'ujian',
            label: `Kelola Ujian (${exams.length})`,
            icon: <ClipboardList className="w-4 h-4" />,
          },
          {
            id: 'bank',
            label: `Guru, Mapel & Bank Soal (${questions.length})`,
            icon: <BookOpen className="w-4 h-4" />,
          },
          {
            id: 'monitoring',
            label: 'Pemantauan & Skor Live',
            icon: <Activity className="w-4 h-4" />,
          },
          {
            id: 'nilai',
            label: 'Nilai & Analisis Soal',
            icon: <BarChart3 className="w-4 h-4" />,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              activeTab === tab.id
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

      {/* Tab Content */}
      {activeTab === 'bank' && (
        <div className="space-y-4">
          <SubjectManagerTab
            examSubjects={examSubjects}
            questions={questions}
            users={users}
            availableClasses={availableClasses}
            currentUser={currentUser}
            isDark={isDark}
            onSaveSubject={onSaveExamSubject}
            onDeleteSubject={onDeleteExamSubject}
          />
          <QuestionBankTab
            questions={questions}
            examSubjects={examSubjects}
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

      {(activeTab === 'monitoring' || activeTab === 'nilai') && (
        <ExamMonitorTab
          exams={exams}
          selectedExamId={selectedMonitorExamId || exams[0]?.id || ''}
          onSelectExamId={setSelectedMonitorExamId}
          questions={questions}
          attempts={attempts}
          students={students}
          examSubjects={examSubjects}
          studentAccounts={studentAccounts}
          letterhead={letterhead}
          currentUserName={currentUser.name}
          isDark={isDark}
          initialSubTab={activeTab === 'nilai' ? 'nilai' : 'monitoring'}
          onSaveAttempt={onSaveAttempt}
          onDeleteAttempt={onDeleteAttempt}
        />
      )}

      {activeTab === 'ujian' && (
        <>
          {exams.length === 0 ? (
            <div className={`p-10 rounded-2xl border text-center space-y-3 ${cardBg}`}>
              <CalendarClock className="w-10 h-10 text-emerald-600 mx-auto" />
              <h3 className="text-base font-extrabold">Belum Ada Ujian Online</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Tambahkan butir soal di Bank Soal lalu klik &ldquo;Buat Ujian Baru&rdquo; untuk mengatur jadwal, kelas target, token ujian, dan batas pelanggaran anti-curang.
              </p>
              <button
                type="button"
                onClick={openCreateExamModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Ujian Pertama</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {exams.map((ex) => {
                const exAttempts = attempts.filter((a) => a.examId === ex.id);
                const liveCount = exAttempts.filter(
                  (a) => a.status === 'sedang_mengerjakan' || a.status === 'online'
                ).length;
                const lockedCount = exAttempts.filter((a) => a.status === 'terkunci').length;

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
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="p-2 rounded-xl border border-slate-500/20">
                          <span className="text-slate-400 block">Kelas Target</span>
                          <span className="font-bold">
                            {ex.targetClassIds.length > 0
                              ? ex.targetClassIds.join(', ')
                              : 'Semua Kelas'}
                          </span>
                        </div>
                        <div className="p-2 rounded-xl border border-slate-500/20 flex items-center justify-between">
                          <div>
                            <span className="text-slate-400 block">Token Ujian</span>
                            <span className="font-mono font-black text-emerald-500">
                              {ex.requireToken ? ex.token : 'Tanpa Token'}
                            </span>
                          </div>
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

      {/* Modal Buat / Edit Ujian */}
      {isExamModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-500/20 pb-3">
              <h3 className="text-base font-extrabold">
                {editingExamId ? 'Edit Konfigurasi Ujian' : 'Buat Ujian Online Baru'}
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
                        if (!editingExamId && matched) {
                          setTargetClassIds([...(matched.classIds || [])]);
                          setPickerSubjectFilter(nextSub);
                        }
                      }}
                      className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                    >
                      {!assignedSubjects.some((s) => s.name === subject) && (
                        <option value={subject}>{subject}</option>
                      )}
                      {assignedSubjects.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Matematika Wajib"
                      className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                    />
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

              {/* Target Classes */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-bold">
                    Kelas Peserta Ujian (kosongkan = Semua Kelas)
                  </label>
                  {targetClassIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTargetClassIds([])}
                      className="text-emerald-500 font-bold hover:underline cursor-pointer"
                    >
                      Pilih Semua Kelas
                    </button>
                  )}
                </div>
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
                  disabled={isSavingExam}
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
