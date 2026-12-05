import React, { useMemo, useState } from 'react';
import { ExamDifficulty, ExamQuestion, ExamQuestionType, ExamSubject } from '../../types';
import { sanitizeDocId } from '../../services/crypto';
import { ExportService } from '../../services/exportService';
import {
  compressQuestionImageFile,
  extractTextFromDocxBuffer,
  parseQuestionsFromExcelBuffer,
  parseQuestionsFromStructuredText,
} from './examUtils';
import {
  AlertTriangle,
  BookOpen,
  Plus,
  Search,
  Upload,
  Download,
  Edit3,
  Trash2,
  X,
  Image as ImageIcon,
  FileSpreadsheet,
  FileText,
  CheckSquare,
  Sparkles,
} from 'lucide-react';

interface QuestionBankTabProps {
  questions: ExamQuestion[];
  examSubjects?: ExamSubject[];
  isSuperAdmin?: boolean;
  currentUserId?: string;
  currentUserName: string;
  isDark: boolean;
  onSaveQuestion: (q: ExamQuestion) => Promise<void>;
  onBatchSaveQuestions: (qs: ExamQuestion[]) => Promise<void>;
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

export function QuestionBankTab({
  questions,
  examSubjects = [],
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
  const [filterType, setFilterType] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const assignedSubjectNames = useMemo(() => {
    if (isSuperAdmin) {
      return Array.from(
        new Set([
          ...examSubjects.map((s) => s.name),
          ...questions.map((q) => q.subject),
        ])
      )
        .filter(Boolean)
        .sort();
    }
    return examSubjects
      .filter((s) => s.teacherUserIds.includes(currentUserId))
      .map((s) => s.name)
      .filter(Boolean)
      .sort();
  }, [examSubjects, questions, isSuperAdmin, currentUserId]);

  const canManageQuestions = isSuperAdmin || assignedSubjectNames.length > 0;
  const defaultSubject = assignedSubjectNames[0] || 'Matematika Wajib';

  // Add / Edit modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState(defaultSubject);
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

  // Import modal (Excel + Word .docx / Paste)
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'excel' | 'word'>('excel');
  const [importSubject, setImportSubject] = useState(defaultSubject);
  const [wordText, setWordText] = useState('');
  const [importPreview, setImportPreview] = useState<ExamQuestion[]>([]);
  const [importStatus, setImportStatus] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const visibleQuestions = useMemo(() => {
    if (isSuperAdmin) return questions;
    const allowedSet = new Set(assignedSubjectNames);
    return questions.filter((q) => allowedSet.has(q.subject));
  }, [questions, isSuperAdmin, assignedSubjectNames]);

  const subjects = useMemo(() => {
    if (isSuperAdmin) {
      return Array.from(
        new Set([...examSubjects.map((s) => s.name), ...questions.map((q) => q.subject)])
      )
        .filter(Boolean)
        .sort();
    }
    return assignedSubjectNames;
  }, [isSuperAdmin, examSubjects, questions, assignedSubjectNames]);

  const filteredQuestions = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    return visibleQuestions.filter((q) => {
      if (filterSubject !== 'all' && q.subject !== filterSubject) return false;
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
  }, [visibleQuestions, searchTerm, filterSubject, filterType]);

  const openCreateModal = () => {
    setEditingId(null);
    setSubject(
      filterSubject !== 'all' && (isSuperAdmin || assignedSubjectNames.includes(filterSubject))
        ? filterSubject
        : defaultSubject
    );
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
    if (!prompt.trim() || !subject.trim()) return;
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingId ? questions.find((q) => q.id === editingId) : undefined;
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
        subject: subject.trim(),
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
      setIsFormOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus('');
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseQuestionsFromExcelBuffer(buf, importSubject, currentUserName);
      setImportPreview(parsed);
      setImportStatus(
        parsed.length > 0
          ? `Berhasil membaca ${parsed.length} soal dari Excel. Klik Simpan ke Bank Soal.`
          : 'Tidak ada baris soal yang valid ditemukan di file Excel.'
      );
    } catch {
      setImportStatus('Gagal membaca file Excel. Pastikan menggunakan template yang sesuai.');
    }
  };

  const handleWordFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus('');
    try {
      const lower = file.name.toLowerCase();
      let extracted = '';
      if (lower.endsWith('.docx')) {
        const buf = await file.arrayBuffer();
        extracted = await extractTextFromDocxBuffer(buf);
      } else {
        extracted = await file.text();
      }
      setWordText(extracted);
      const parsed = parseQuestionsFromStructuredText(extracted, importSubject, currentUserName);
      setImportPreview(parsed);
      setImportStatus(
        parsed.length > 0
          ? `Berhasil mengekstrak ${parsed.length} soal dari dokumen Word/teks.`
          : 'Format soal tidak terdeteksi. Gunakan penomoran 1., opsi A. B. C. D., dan Kunci: A.'
      );
    } catch (err) {
      setImportStatus(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file .docx. Anda juga dapat copy-paste langsung isi soal dari Microsoft Word ke kotak teks di bawah.'
      );
    }
  };

  const handleParseWordText = () => {
    const parsed = parseQuestionsFromStructuredText(wordText, importSubject, currentUserName);
    setImportPreview(parsed);
    setImportStatus(
      parsed.length > 0
        ? `Terdeteksi ${parsed.length} butir soal siap diimpor.`
        : 'Belum ada butir soal terdeteksi. Awali setiap soal dengan nomor (contoh: 1. Pertanyaan...).'
    );
  };

  const handleCommitImport = async () => {
    if (importPreview.length === 0) return;
    setIsImporting(true);
    try {
      await onBatchSaveQuestions(importPreview);
      setImportPreview([]);
      setWordText('');
      setIsImportOpen(false);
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
            disabled={!canManageQuestions}
            onClick={() => {
              setImportSubject(
                filterSubject !== 'all' &&
                  (isSuperAdmin || assignedSubjectNames.includes(filterSubject))
                  ? filterSubject
                  : defaultSubject
              );
              setImportPreview([]);
              setImportStatus('');
              setIsImportOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold disabled:opacity-40 cursor-pointer ${
              isDark
                ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/50'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Excel / Word</span>
          </button>
          <button
            type="button"
            disabled={!canManageQuestions}
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Soal Baru</span>
          </button>
        </div>
      </div>

      {!canManageQuestions && (
        <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-500 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Anda belum memiliki mata pelajaran yang ditugaskan oleh Super Admin, sehingga tombol tambah &amp; import soal dinonaktifkan sementara.
          </span>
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
                        <span className="px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-600 border border-emerald-500/30">
                          {q.subject}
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

      {/* Modal Tambah / Edit Soal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border shadow-2xl p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-200/20 pb-3">
              <h3 className="text-base font-extrabold">
                {editingId ? 'Edit Butir Soal' : 'Tambah Soal Baru ke Bank Soal'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">Mata Pelajaran *</label>
                  {subjects.length > 0 && (!isSuperAdmin || subjects.includes(subject)) ? (
                    <select
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                    >
                      {subjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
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
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import Excel / Word */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border shadow-2xl p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-slate-200/20 pb-3">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                <span>Import Soal Massal (Excel / Word)</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportMode('excel');
                  setImportPreview([]);
                  setImportStatus('');
                }}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border cursor-pointer ${
                  importMode === 'excel'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'border-slate-300/40 opacity-75'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Import dari Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMode('word');
                  setImportPreview([]);
                  setImportStatus('');
                }}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border cursor-pointer ${
                  importMode === 'word'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'border-slate-300/40 opacity-75'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Import Word (.docx) / Teks</span>
              </button>
            </div>

            <div className="text-xs space-y-3">
              <div>
                <label className="block font-bold mb-1">Mata Pelajaran Default Import</label>
                {subjects.length > 0 && (!isSuperAdmin || subjects.includes(importSubject)) ? (
                  <select
                    value={importSubject}
                    onChange={(e) => setImportSubject(e.target.value)}
                    className={`w-full px-3 py-2 border rounded-xl font-semibold ${inputCls}`}
                  >
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={importSubject}
                    onChange={(e) => setImportSubject(e.target.value)}
                    className={`w-full px-3 py-2 border rounded-xl ${inputCls}`}
                  />
                )}
              </div>

              {importMode === 'excel' ? (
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
                      className="block w-full text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 p-4 rounded-xl border border-dashed border-emerald-500/40">
                  <div>
                    <label className="block font-semibold mb-1.5">
                      Pilih file Microsoft Word (.docx / .txt):
                    </label>
                    <input
                      type="file"
                      accept=".docx,.txt"
                      onChange={handleWordFileChange}
                      className="block w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      Atau tempel (Paste) teks soal langsung dari Word:
                    </label>
                    <textarea
                      rows={6}
                      value={wordText}
                      onChange={(e) => setWordText(e.target.value)}
                      placeholder={`1. Berapa hasil dari 5² - 9?\nA. 14\nB. 16\nC. 18\nD. 20\nKunci: B\nBobot: 10`}
                      className={`w-full px-3 py-2 border rounded-xl font-mono text-[11px] ${inputCls}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleParseWordText}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>Proses Teks Soal</span>
                  </button>
                </div>
              )}

              {importStatus && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 font-bold">
                  {importStatus}
                </div>
              )}

              {importPreview.length > 0 && (
                <div className="max-h-48 overflow-y-auto border border-slate-300/30 rounded-xl divide-y divide-slate-300/20">
                  {importPreview.map((q, idx) => (
                    <div key={q.id} className="p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span>
                          #{idx + 1} · {TYPE_LABELS[q.type]} ({q.subject})
                        </span>
                        <span className="text-emerald-500">
                          Kunci: {q.correctAnswer || 'Manual Esai'} · {q.points} poin
                        </span>
                      </div>
                      <p className="text-xs line-clamp-2">{q.prompt}</p>
                    </div>
                  ))}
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
                  disabled={importPreview.length === 0 || isImporting}
                  onClick={handleCommitImport}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold cursor-pointer"
                >
                  {isImporting
                    ? 'Mengimpor...'
                    : `Simpan ${importPreview.length} Soal ke Bank`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
