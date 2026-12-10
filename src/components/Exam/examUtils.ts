import * as XLSX from 'xlsx';
import {
  ExamAttempt,
  ExamAttemptStatus,
  ExamCategory,
  ExamConfig,
  ExamDifficulty,
  ExamQuestion,
  ExamQuestionType,
  ExamSubject,
  ExamViolationLog,
  SchoolClass,
} from '../../types';
import { sanitizeDocId } from '../../services/crypto';

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let seed = hashSeed(seedStr) || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function computeSuspicionScore(
  violations: ExamViolationLog[],
  totalAwaySeconds: number
): number {
  let raw = 0;
  for (const v of violations) {
    if (v.severity === 'berat') raw += 25;
    else if (v.severity === 'sedang') raw += 15;
    else raw += 8;
  }
  if (totalAwaySeconds > 0) {
    raw += Math.min(35, Math.round(totalAwaySeconds / 3));
  }
  return Math.max(0, Math.min(100, raw));
}

export function getSuspicionLevel(score: number): {
  label: string;
  tone: 'green' | 'amber' | 'red';
} {
  if (score >= 55) return { label: 'Tinggi / Mencurigakan', tone: 'red' };
  if (score >= 25) return { label: 'Waspada', tone: 'amber' };
  return { label: 'Aman', tone: 'green' };
}

export interface GradeComputation {
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxPossibleScore: number;
  finalGradePercent: number;
  correctCount: number;
  gradableAutoCount: number;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

export function isQuestionAnswerCorrect(question: ExamQuestion, rawAnswer: string | undefined): boolean | null {
  const ans = (rawAnswer || '').trim();
  if (!ans) return false;
  const key = (question.correctAnswer || '').trim();

  if (question.type === 'pg') {
    if (!key) return null;
    const upperAns = ans.toUpperCase();
    const upperKey = key.toUpperCase();
    if (upperAns === upperKey) return true;
    const opts = question.options || [];
    const keyIdx = OPTION_LETTERS.indexOf(upperKey);
    if (keyIdx >= 0 && opts[keyIdx]) {
      return opts[keyIdx].trim().toLowerCase() === ans.toLowerCase();
    }
    const ansIdx = opts.findIndex((o) => o.trim().toLowerCase() === ans.toLowerCase());
    if (ansIdx >= 0 && OPTION_LETTERS[ansIdx] === upperKey) return true;
    return false;
  }

  if (question.type === 'benar_salah') {
    if (!key) return null;
    const norm = (v: string) => {
      const low = v.trim().toLowerCase();
      if (low === 'b' || low === 'benar' || low === 'true') return 'benar';
      if (low === 's' || low === 'salah' || low === 'false') return 'salah';
      return low;
    };
    return norm(ans) === norm(key);
  }

  if (question.type === 'isian') {
    if (!key) return null;
    const normAns = ans.toLowerCase().replace(/\s+/g, ' ');
    const accepted = key
      .split('|')
      .map((s) => s.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean);
    return accepted.includes(normAns);
  }

  return null; // Essay requires manual grading
}

export function gradeAttempt(
  examQuestions: ExamQuestion[],
  answers: Record<string, string> = {},
  manualScores: Record<string, number> = {}
): GradeComputation {
  let autoScore = 0;
  let manualScore = 0;
  let maxPossibleScore = 0;
  let correctCount = 0;
  let gradableAutoCount = 0;

  for (const q of examQuestions) {
    const pts = Math.max(0, Number(q.points) || 0);
    maxPossibleScore += pts;

    if (q.type === 'esai') {
      const given = manualScores[q.id];
      if (typeof given === 'number' && !Number.isNaN(given)) {
        manualScore += Math.max(0, Math.min(pts, given));
      }
    } else {
      gradableAutoCount += 1;
      const isCorrect = isQuestionAnswerCorrect(q, answers[q.id]);
      if (isCorrect === true) {
        autoScore += pts;
        correctCount += 1;
      }
    }
  }

  const totalScore = Math.round((autoScore + manualScore) * 100) / 100;
  const finalGradePercent =
    maxPossibleScore > 0 ? Math.round((totalScore / maxPossibleScore) * 1000) / 10 : 0;

  return {
    autoScore,
    manualScore,
    totalScore,
    maxPossibleScore,
    finalGradePercent,
    correctCount,
    gradableAutoCount,
  };
}

export function resolveEffectiveAttemptStatus(
  attempt: ExamAttempt | undefined,
  nowMs: number = Date.now(),
  staleThresholdMs: number = 18_000
): ExamAttemptStatus {
  if (!attempt) return 'belum_login';
  if (attempt.status === 'selesai') return 'selesai';
  if (attempt.status === 'terkunci') return 'terkunci';
  if (attempt.status === 'belum_login') return 'belum_login';

  const lastSeen = attempt.lastHeartbeatAt || attempt.updatedAt;
  if (lastSeen) {
    const parsed = Date.parse(lastSeen);
    if (!Number.isNaN(parsed) && nowMs - parsed > staleThresholdMs) {
      return 'offline';
    }
  }
  return attempt.status;
}

export function computeRemainingSeconds(
  exam: ExamConfig,
  attempt: ExamAttempt | undefined,
  nowMs: number = Date.now()
): number {
  if (exam.isUntimedDuration) return Number.MAX_SAFE_INTEGER;
  const totalSeconds = (exam.durationMinutes + (attempt?.extraTimeMinutes || 0)) * 60;
  if (!attempt?.startedAt) return totalSeconds;
  const startedMs = Date.parse(attempt.startedAt);
  if (Number.isNaN(startedMs)) return totalSeconds;
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return Math.max(0, totalSeconds - elapsedSeconds);
}

export function getExamScheduleWindowStatus(
  exam: ExamConfig,
  nowMs: number = Date.now()
): {
  isWithinWindow: boolean;
  state: 'flexible' | 'upcoming' | 'open' | 'ended';
} {
  if (exam.isFlexibleSchedule) {
    return { isWithinWindow: true, state: 'flexible' };
  }
  const startMs = exam.scheduledStart ? Date.parse(exam.scheduledStart) : Number.NaN;
  const endMs = exam.scheduledEnd ? Date.parse(exam.scheduledEnd) : Number.NaN;
  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return { isWithinWindow: false, state: 'upcoming' };
  }
  if (!Number.isNaN(endMs) && nowMs > endMs) {
    return { isWithinWindow: false, state: 'ended' };
  }
  return { isWithinWindow: true, state: 'open' };
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function generateExamToken(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

// Offline draft backup in localStorage
export interface ExamOfflineDraft {
  examId: string;
  studentId: string;
  answers: Record<string, string>;
  flaggedQuestionIds: string[];
  updatedAt: string;
  pendingSync: boolean;
}

function draftKey(examId: string, studentId: string): string {
  return `alittihad_exam_draft_${examId}_${studentId}`;
}

export function loadExamOfflineDraft(
  examId: string,
  studentId: string
): ExamOfflineDraft | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(draftKey(examId, studentId));
    if (!raw) return null;
    return JSON.parse(raw) as ExamOfflineDraft;
  } catch {
    return null;
  }
}

export function saveExamOfflineDraft(draft: ExamOfflineDraft): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(draftKey(draft.examId, draft.studentId), JSON.stringify(draft));
  } catch {
    // Ignore quota error
  }
}

export function clearExamOfflineDraft(examId: string, studentId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(draftKey(examId, studentId));
  } catch {
    // Ignore
  }
}

// Compress uploaded question image on canvas so DataURL stays compact for Firestore
export function compressQuestionImageFile(file: File, maxWidth = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// Pure ZIP reader to extract text paragraphs from Microsoft Word (.docx) files
async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  throw new Error('Browser tidak mendukung DecompressionStream untuk membaca .docx langsung.');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export async function extractTextFromDocxBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break; // Local file header signature

    const flags = view.getUint16(offset + 6, true);
    const compression = view.getUint16(offset + 8, true);
    let compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameBytes = bytes.slice(offset + 30, offset + 30 + nameLen);
    const fileName = new TextDecoder().decode(nameBytes);
    const dataStart = offset + 30 + nameLen + extraLen;

    // If bit 3 (data descriptor) is set, locate next local header or central directory
    if ((flags & 0x08) !== 0 && compSize === 0) {
      let scan = dataStart;
      while (scan + 4 <= bytes.length) {
        const s = view.getUint32(scan, true);
        if (s === 0x08074b50) {
          compSize = view.getUint32(scan + 8, true);
          break;
        }
        if (s === 0x04034b50 || s === 0x02014b50) {
          compSize = scan - dataStart;
          break;
        }
        scan++;
      }
    }

    const fileData = bytes.slice(dataStart, dataStart + compSize);
    if (fileName === 'word/document.xml') {
      const xmlBytes = compression === 8 ? await inflateRawBytes(fileData) : fileData;
      const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
      // Split paragraphs by <w:p ...>
      const paragraphs = xmlText.split(/<\/w:p>/i);
      const lines: string[] = [];
      for (const p of paragraphs) {
        const matches = Array.from(p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gi));
        const line = matches.map((m) => decodeXmlEntities(m[1])).join('').trim();
        if (line) lines.push(line);
      }
      return lines.join('\n');
    }

    offset = dataStart + compSize;
    if ((flags & 0x08) !== 0 && offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x08074b50) {
      offset += 16;
    }
  }

  throw new Error('File .docx tidak valid atau tidak berisi word/document.xml.');
}

// Parse structured Word/Text question blocks:
// Supports:
// 1. Apa hasil 2 + 2?
// A. 3
// B. 4
// C. 5
// D. 6
// Kunci: B
// Bobot: 10
export function parseQuestionsFromStructuredText(
  rawText: string,
  defaultSubject: string,
  createdBy: string
): ExamQuestion[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: string[][] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (/^\d+[\.)]\s+/.test(line)) {
      if (current.length > 0) blocks.push(current);
      current = [line.replace(/^\d+[\.)]\s+/, '').trim()];
    } else {
      if (current.length === 0) current = [line];
      else current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current);

  const nowIso = new Date().toISOString();
  const parsed: ExamQuestion[] = [];

  blocks.forEach((blk, idx) => {
    const options: string[] = [];
    const promptLines: string[] = [];
    let correctAnswer = '';
    let explicitType: ExamQuestionType | null = null;
    let points = 10;
    let topic = '';
    let formulaNote = '';
    let difficulty: ExamDifficulty = 'sedang';

    for (const line of blk) {
      const optMatch = line.match(/^([A-Ea-e])[\.)]\s+(.+)$/);
      const keyMatch = line.match(/^(?:kunci|jawaban|answer)\s*[:=-]\s*(.+)$/i);
      const typeMatch = line.match(/^(?:tipe|jenis|type)\s*[:=-]\s*(.+)$/i);
      const ptsMatch = line.match(/^(?:bobot|poin|skor|points)\s*[:=-]\s*(\d+)/i);
      const topicMatch = line.match(/^(?:topik|materi|kd)\s*[:=-]\s*(.+)$/i);
      const formulaMatch = line.match(/^(?:rumus|formula)\s*[:=-]\s*(.+)$/i);
      const diffMatch = line.match(/^(?:tingkat|level|kesulitan)\s*[:=-]\s*(mudah|sedang|sulit)/i);

      if (optMatch) {
        options.push(optMatch[2].trim());
      } else if (keyMatch) {
        correctAnswer = keyMatch[1].trim();
      } else if (typeMatch) {
        const rawT = typeMatch[1].trim().toLowerCase();
        if (rawT.includes('pg') || rawT.includes('pilihan')) explicitType = 'pg';
        else if (rawT.includes('benar') || rawT.includes('salah')) explicitType = 'benar_salah';
        else if (rawT.includes('isian') || rawT.includes('singkat')) explicitType = 'isian';
        else if (rawT.includes('esai') || rawT.includes('uraian')) explicitType = 'esai';
      } else if (ptsMatch) {
        points = Math.max(1, Number(ptsMatch[1]) || 10);
      } else if (topicMatch) {
        topic = topicMatch[1].trim();
      } else if (formulaMatch) {
        formulaNote = formulaMatch[1].trim();
      } else if (diffMatch) {
        difficulty = diffMatch[1].toLowerCase() as ExamDifficulty;
      } else {
        promptLines.push(line);
      }
    }

    const prompt = promptLines.join('\n').trim();
    if (!prompt) return;

    let type: ExamQuestionType = explicitType || 'pg';
    if (!explicitType) {
      if (options.length >= 2) {
        type = 'pg';
      } else if (/^(benar|salah)$/i.test(correctAnswer)) {
        type = 'benar_salah';
      } else if (correctAnswer) {
        type = 'isian';
      } else {
        type = 'esai';
      }
    }

    if (type === 'pg' && options.length === 0) {
      options.push('Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D');
    }
    if (type === 'pg' && correctAnswer) {
      correctAnswer = correctAnswer.charAt(0).toUpperCase();
    }
    if (type === 'benar_salah') {
      correctAnswer = /^s/i.test(correctAnswer) ? 'Salah' : 'Benar';
    }

    parsed.push({
      id: sanitizeDocId(`q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`, 'exq'),
      subject: defaultSubject || 'Umum',
      topic: topic || undefined,
      difficulty,
      type,
      prompt,
      formulaNote: formulaNote || undefined,
      options: type === 'pg' ? options : type === 'benar_salah' ? ['Benar', 'Salah'] : undefined,
      correctAnswer: type === 'esai' ? undefined : correctAnswer || undefined,
      points,
      createdBy,
      createdAt: nowIso,
    });
  });

  return parsed;
}

export function parseQuestionsFromExcelBuffer(
  buffer: ArrayBuffer,
  defaultSubject: string,
  createdBy: string
): ExamQuestion[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  if (!firstSheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
  const nowIso = new Date().toISOString();
  const list: ExamQuestion[] = [];

  rows.forEach((row, idx) => {
    const getCol = (keys: string[]) => {
      for (const k of Object.keys(row)) {
        const low = k.trim().toLowerCase();
        if (keys.some((target) => low === target || low.includes(target))) {
          return String(row[k] ?? '').trim();
        }
      }
      return '';
    };

    const prompt = getCol(['pertanyaan', 'soal', 'prompt']);
    if (!prompt) return;

    const rawType = getCol(['tipe', 'jenis', 'type']).toLowerCase();
    let type: ExamQuestionType = 'pg';
    if (rawType.includes('benar') || rawType.includes('salah')) type = 'benar_salah';
    else if (rawType.includes('isian') || rawType.includes('singkat')) type = 'isian';
    else if (rawType.includes('esai') || rawType.includes('uraian')) type = 'esai';

    const optA = getCol(['opsi a', 'pilihan a', 'a']);
    const optB = getCol(['opsi b', 'pilihan b', 'b']);
    const optC = getCol(['opsi c', 'pilihan c', 'c']);
    const optD = getCol(['opsi d', 'pilihan d', 'd']);
    const optE = getCol(['opsi e', 'pilihan e', 'e']);
    const opts = [optA, optB, optC, optD, optE].filter(Boolean);

    const subject = getCol(['mapel', 'mata pelajaran', 'subject']) || defaultSubject || 'Umum';
    const topic = getCol(['topik', 'materi', 'kd']) || undefined;
    const formulaNote = getCol(['rumus', 'formula']) || undefined;
    const imageUrl = getCol(['gambar', 'image', 'url gambar']) || undefined;
    const rawKey = getCol(['kunci', 'jawaban', 'answer']);
    const points = Math.max(1, Number(getCol(['bobot', 'poin', 'skor'])) || 10);
    const rawDiff = getCol(['kesulitan', 'level', 'difficulty']).toLowerCase();
    const difficulty: ExamDifficulty =
      rawDiff === 'mudah' || rawDiff === 'sulit' ? rawDiff : 'sedang';

    list.push({
      id: sanitizeDocId(`q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`, 'exq'),
      subject,
      topic,
      difficulty,
      type,
      prompt,
      formulaNote,
      imageUrl,
      options:
        type === 'pg'
          ? opts.length >= 2
            ? opts
            : [optA || 'Pilihan A', optB || 'Pilihan B', optC || 'Pilihan C', optD || 'Pilihan D']
          : type === 'benar_salah'
          ? ['Benar', 'Salah']
          : undefined,
      correctAnswer:
        type === 'pg'
          ? rawKey.charAt(0).toUpperCase() || 'A'
          : type === 'benar_salah'
          ? /^s/i.test(rawKey)
            ? 'Salah'
            : 'Benar'
          : type === 'isian'
          ? rawKey
          : undefined,
      points,
      createdBy,
      createdAt: nowIso,
    });
  });

  return list;
}

function normalizeQuestionType(raw: unknown, options: string[], correctAnswer: string): ExamQuestionType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'pg' || s.includes('pilihan') || s.includes('multiple') || s === 'mc') return 'pg';
  if (s === 'benar_salah' || s === 'bs' || (s.includes('benar') && s.includes('salah')) || s.includes('true')) {
    return 'benar_salah';
  }
  if (s === 'isian' || s.includes('isian') || s.includes('singkat') || s.includes('short')) return 'isian';
  if (s === 'esai' || s.includes('esai') || s.includes('essay') || s.includes('uraian')) return 'esai';

  if (options.length >= 2) return 'pg';
  if (/^(benar|salah|true|false|b|s)$/i.test(correctAnswer.trim())) return 'benar_salah';
  if (correctAnswer.trim().length > 0) return 'isian';
  return 'esai';
}

function extractOptionText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw).trim();
  }
  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const candidate =
      rec.text ??
      rec.teks ??
      rec.isi ??
      rec.content ??
      rec.value ??
      rec.jawaban ??
      rec.option ??
      rec.opsi ??
      rec.name ??
      rec.title ??
      rec.label;
    if (candidate !== undefined && candidate !== null) {
      return String(candidate).trim();
    }
  }
  return '';
}

function isOptionMarkedCorrect(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  return (
    rec.isCorrect === true ||
    rec.correct === true ||
    rec.benar === true ||
    rec.is_correct === true ||
    rec.isAnswer === true ||
    rec.is_answer === true
  );
}

function extractOptionsFromRaw(
  rawOpts: unknown,
  obj?: Record<string, unknown>
): { options: string[]; inferredCorrectFromObj?: string } {
  if (Array.isArray(rawOpts)) {
    const options: string[] = [];
    let inferredCorrectFromObj: string | undefined;
    rawOpts.slice(0, 5).forEach((item, idx) => {
      const txt = extractOptionText(item);
      if (!txt) return;
      const optIdx = options.length;
      options.push(txt);
      if (!inferredCorrectFromObj && isOptionMarkedCorrect(item) && OPTION_LETTERS[optIdx]) {
        inferredCorrectFromObj = OPTION_LETTERS[optIdx];
      }
      void idx;
    });
    return { options, inferredCorrectFromObj };
  }

  if (rawOpts && typeof rawOpts === 'object') {
    const rec = rawOpts as Record<string, unknown>;
    const ordered: string[] = [];
    for (const letter of ['A', 'B', 'C', 'D', 'E']) {
      const lower = letter.toLowerCase();
      const val =
        rec[letter] ??
        rec[lower] ??
        rec[`opsi${letter}`] ??
        rec[`opsi_${letter}`] ??
        rec[`opsi_${lower}`] ??
        rec[`pilihan${letter}`] ??
        rec[`pilihan_${letter}`] ??
        rec[`pilihan_${lower}`];
      const txt = extractOptionText(val);
      if (txt) ordered.push(txt);
    }
    if (ordered.length > 0) return { options: ordered.slice(0, 5) };

    const fallbackVals = Object.values(rec)
      .map(extractOptionText)
      .filter(Boolean)
      .slice(0, 5);
    return { options: fallbackVals };
  }

  if (obj) {
    const keys = [
      ['opsiA', 'opsi_A', 'opsi_a', 'pilihanA', 'pilihan_A', 'pilihan_a', 'optionA', 'option_A', 'option_a', 'optA', 'opt_a', 'jawabanA', 'jawaban_a', 'A', 'a'],
      ['opsiB', 'opsi_B', 'opsi_b', 'pilihanB', 'pilihan_B', 'pilihan_b', 'optionB', 'option_B', 'option_b', 'optB', 'opt_b', 'jawabanB', 'jawaban_b', 'B', 'b'],
      ['opsiC', 'opsi_C', 'opsi_c', 'pilihanC', 'pilihan_C', 'pilihan_c', 'optionC', 'option_C', 'option_c', 'optC', 'opt_c', 'jawabanC', 'jawaban_c', 'C', 'c'],
      ['opsiD', 'opsi_D', 'opsi_d', 'pilihanD', 'pilihan_D', 'pilihan_d', 'optionD', 'option_D', 'option_d', 'optD', 'opt_d', 'jawabanD', 'jawaban_d', 'D', 'd'],
      ['opsiE', 'opsi_E', 'opsi_e', 'pilihanE', 'pilihan_E', 'pilihan_e', 'optionE', 'option_E', 'option_e', 'optE', 'opt_e', 'jawabanE', 'jawaban_e', 'E', 'e'],
    ];
    const found: string[] = [];
    for (const group of keys) {
      for (const k of group) {
        const txt = extractOptionText(obj[k]);
        if (txt) {
          found.push(txt);
          break;
        }
      }
    }
    return { options: found };
  }
  return { options: [] };
}

function normalizeCorrectAnswer(
  type: ExamQuestionType,
  rawKey: unknown,
  options: string[]
): string | undefined {
  if (typeof rawKey === 'boolean') {
    if (type === 'benar_salah') return rawKey ? 'Benar' : 'Salah';
  }
  const key = String(rawKey ?? '').trim();
  if (type === 'esai') return undefined;
  if (type === 'benar_salah') {
    if (!key) return 'Benar';
    return /^(s|salah|false|0|f)$/i.test(key) ? 'Salah' : 'Benar';
  }
  if (type === 'isian') return key || undefined;

  // PG: accept A-E letter, 0-4 index (or '5' when 5 options), or matching option text
  if (!key) return 'A';
  const letterMatch = key.match(/^([A-Ea-e])(?:[\.):\-\s].*)?$/);
  if (letterMatch) return letterMatch[1].toUpperCase();
  if (/^[0-4]$/.test(key)) return OPTION_LETTERS[Number(key)] || 'A';
  if (key === '5' && options.length >= 5) return 'E';

  const stripOptPrefix = (s: string) => s.replace(/^[A-Ea-e][.)]\s*/, '').trim().toLowerCase();
  const normKey = stripOptPrefix(key);
  const byTextIdx = options.findIndex(
    (o) => o.toLowerCase() === key.toLowerCase() || stripOptPrefix(o) === normKey
  );
  if (byTextIdx >= 0 && OPTION_LETTERS[byTextIdx]) return OPTION_LETTERS[byTextIdx];
  return key.charAt(0).toUpperCase() || 'A';
}

function extractPromptText(obj: Record<string, unknown>): string {
  const candidates = [
    obj.prompt,
    obj.pertanyaan,
    obj.soal,
    obj.question,
    obj.text,
    obj.tanya,
    obj.isi_soal,
    obj.isiSoal,
    obj.teks_soal,
    obj.teksSoal,
    obj.narasi,
    obj.butir,
    obj.kalimat,
    obj.question_text,
    obj.questionText,
    obj.body,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
    if (c && typeof c === 'object' && !Array.isArray(c)) {
      const nested = (c as Record<string, unknown>).text ?? (c as Record<string, unknown>).teks ?? (c as Record<string, unknown>).prompt;
      if (typeof nested === 'string' && nested.trim()) return nested.trim();
    }
  }
  return '';
}

export function normalizeRawQuestionList(
  rawItems: unknown[],
  defaultSubject: string,
  createdBy: string
): ExamQuestion[] {
  const nowIso = new Date().toISOString();
  const parsed: ExamQuestion[] = [];

  rawItems.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const prompt = extractPromptText(obj);
    if (!prompt) return;

    const rawOpts =
      obj.options ??
      obj.pilihan ??
      obj.opsi ??
      obj.choices ??
      obj.pilihan_jawaban ??
      obj.pilihanJawaban ??
      obj.opsi_jawaban ??
      obj.opsiJawaban ??
      obj.alternatif;
    const { options: extractedOpts, inferredCorrectFromObj } = extractOptionsFromRaw(rawOpts, obj);
    const rawKeyVal =
      obj.correctAnswer ??
      obj.correct_answer ??
      obj.kunci ??
      obj.kunciJawaban ??
      obj.kunci_jawaban ??
      obj.kunci_pg ??
      obj.jawaban ??
      obj.jawabanBenar ??
      obj.jawaban_benar ??
      obj.answer ??
      obj.answerKey ??
      obj.answer_key ??
      obj.correct ??
      obj.correctOption ??
      obj.correct_option ??
      obj.opsi_benar ??
      obj.key ??
      inferredCorrectFromObj ??
      '';
    const rawKeyStr = String(rawKeyVal ?? '').trim();
    const type = normalizeQuestionType(
      obj.type ?? obj.tipe ?? obj.jenis ?? obj.kategori ?? obj.questionType ?? obj.question_type ?? obj.bentuk,
      extractedOpts,
      rawKeyStr
    );

    const finalOptions =
      type === 'pg'
        ? extractedOpts.length >= 2
          ? extractedOpts
          : ['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D']
        : type === 'benar_salah'
        ? ['Benar', 'Salah']
        : undefined;

    const correctAnswer = normalizeCorrectAnswer(type, rawKeyVal, finalOptions || []);
    const rawDiff = String(obj.difficulty ?? obj.kesulitan ?? obj.level ?? obj.tingkat ?? 'sedang')
      .trim()
      .toLowerCase();
    const difficulty: ExamDifficulty =
      rawDiff === 'mudah' || rawDiff === 'sulit' ? rawDiff : 'sedang';
    const points = Math.max(
      1,
      Number(obj.points ?? obj.bobot ?? obj.poin ?? obj.skor ?? obj.score ?? obj.nilai ?? obj.weight ?? 10) || 10
    );

    parsed.push({
      id: sanitizeDocId(`q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`, 'exq'),
      subject: defaultSubject,
      topic:
        String(obj.topic ?? obj.topik ?? obj.materi ?? obj.kd ?? obj.bab ?? '').trim() || undefined,
      difficulty,
      type,
      prompt,
      formulaNote:
        String(obj.formulaNote ?? obj.formula_note ?? obj.rumus ?? obj.formula ?? '').trim() ||
        undefined,
      imageUrl:
        String(obj.imageUrl ?? obj.image_url ?? obj.gambar ?? obj.image ?? obj.img ?? '').trim() ||
        undefined,
      options: finalOptions,
      correctAnswer,
      points,
      explanation:
        String(
          obj.explanation ?? obj.pembahasan ?? obj.rubrik ?? obj.penjelasan ?? obj.pedoman ?? ''
        ).trim() || undefined,
      createdBy,
      createdAt: nowIso,
    });
  });

  return parsed;
}

function cleanAndParseJsonText(rawText: string): unknown {
  let cleaned = rawText.replace(/^\uFEFF/, '').replace(/\u200B/g, '').trim();
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    // Retry after stripping trailing commas before ] or }
    const noTrailingCommas = cleaned.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(noTrailingCommas);
    } catch {
      // Try extracting the outermost JSON array or object if surrounded by text
      const firstBracket = cleaned.indexOf('[');
      const lastBracket = cleaned.lastIndexOf(']');
      if (firstBracket !== -1 && lastBracket > firstBracket) {
        try {
          return JSON.parse(
            cleaned.slice(firstBracket, lastBracket + 1).replace(/,\s*([}\]])/g, '$1')
          );
        } catch {
          // continue
        }
      }
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        return JSON.parse(
          cleaned.slice(firstBrace, lastBrace + 1).replace(/,\s*([}\]])/g, '$1')
        );
      }
      throw new Error('Format JSON tidak valid. Pastikan tanda kutip, kurung, dan koma sudah benar.');
    }
  }
}

function extractQuestionItemsFromDecodedJson(decoded: unknown, depth = 0): unknown[] {
  if (depth > 4 || decoded === null || decoded === undefined) return [];
  if (Array.isArray(decoded)) return decoded;
  if (typeof decoded !== 'object') return [];

  const rec = decoded as Record<string, unknown>;
  const wrapperKeys = [
    'questions',
    'soal',
    'items',
    'data',
    'bank_soal',
    'bankSoal',
    'daftar_soal',
    'daftarSoal',
    'butir_soal',
    'butirSoal',
    'soal_ujian',
    'soalUjian',
    'soal_remedial',
    'soalRemedial',
    'list',
    'rows',
    'records',
    'quiz',
    'results',
    'payload',
    'content',
    'exam',
  ];

  for (const key of wrapperKeys) {
    const val = rec[key];
    if (Array.isArray(val) && val.length > 0) return val;
    if (val && typeof val === 'object') {
      const nested = extractQuestionItemsFromDecodedJson(val, depth + 1);
      if (nested.length > 0) return nested;
    }
  }

  // Single question object
  if (extractPromptText(rec)) {
    return [rec];
  }

  // Numbered / keyed dictionary of questions e.g. { "1": { ... }, "2": { ... } }
  const objValues = Object.values(rec).filter(
    (v) => v && typeof v === 'object' && !Array.isArray(v) && extractPromptText(v as Record<string, unknown>) !== ''
  );
  if (objValues.length > 0) {
    return objValues;
  }

  return [];
}

export function parseQuestionsFromJson(
  rawJson: string,
  defaultSubject: string,
  createdBy: string
): ExamQuestion[] {
  const trimmed = rawJson.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new Error('Konten JSON masih kosong.');
  }
  const decoded = cleanAndParseJsonText(trimmed);
  const items = extractQuestionItemsFromDecodedJson(decoded);
  if (items.length === 0) {
    throw new Error(
      'Tidak ada butir soal terdeteksi di JSON. Gunakan array soal [...] atau objek dengan properti "questions" / "soal" dan field "prompt" / "pertanyaan".'
    );
  }
  const parsed = normalizeRawQuestionList(items, defaultSubject, createdBy);
  if (parsed.length === 0) {
    throw new Error(
      'Data JSON terbaca, namun belum ada butir soal yang memiliki teks pertanyaan ("prompt" / "pertanyaan" / "soal").'
    );
  }
  return parsed;
}

export interface HorizontalQuestionCell {
  questionId: string;
  questionNumber: number;
  answer: string;
  isCorrect: boolean | null;
}

export interface HorizontalExamMatrixRow {
  studentId: string;
  studentName: string;
  studentNis: string;
  classId: string;
  hasWorked: boolean;
  attempt?: ExamAttempt;
  effectiveStatus: ExamAttemptStatus;
  correctCount: number | null;
  wrongCount: number | null;
  wrongQuestionNumbers: number[];
  answeredCount: number;
  totalScore: number | null;
  maxPossibleScore: number;
  finalGradePercent: number | null;
  cells: HorizontalQuestionCell[];
}

export function computeHorizontalExamMatrix(
  examQuestions: ExamQuestion[],
  attempts: ExamAttempt[],
  students: { id: string; nis: string; name: string; classId: string }[],
  nowMs: number = Date.now()
): HorizontalExamMatrixRow[] {
  const attMap = new Map(attempts.map((a) => [a.studentId, a]));

  return students.map((stu) => {
    const attempt = attMap.get(stu.id);
    const effectiveStatus = resolveEffectiveAttemptStatus(attempt, nowMs);
    const rawAnswers = attempt?.answers || {};
    const hasAnyAnswer = Object.values(rawAnswers).some((v) => String(v || '').trim().length > 0);
    const hasWorked = Boolean(
      attempt &&
        (attempt.startedAt ||
          attempt.submittedAt ||
          attempt.status === 'sedang_mengerjakan' ||
          attempt.status === 'selesai' ||
          attempt.status === 'terkunci' ||
          hasAnyAnswer)
    );

    if (!hasWorked || !attempt) {
      return {
        studentId: stu.id,
        studentName: stu.name,
        studentNis: stu.nis,
        classId: stu.classId,
        hasWorked: false,
        attempt,
        effectiveStatus,
        correctCount: null,
        wrongCount: null,
        wrongQuestionNumbers: [],
        answeredCount: 0,
        totalScore: null,
        maxPossibleScore: examQuestions.reduce((acc, q) => acc + (Number(q.points) || 0), 0),
        finalGradePercent: null,
        cells: examQuestions.map((q, idx) => ({
          questionId: q.id,
          questionNumber: idx + 1,
          answer: '',
          isCorrect: null,
        })),
      };
    }

    const graded = gradeAttempt(examQuestions, rawAnswers, attempt.manualScores || {});
    let correctCount = 0;
    let answeredCount = 0;
    const wrongQuestionNumbers: number[] = [];

    const cells: HorizontalQuestionCell[] = examQuestions.map((q, idx) => {
      const qNum = idx + 1;
      const ans = String(rawAnswers[q.id] ?? '').trim();
      if (ans) answeredCount += 1;

      let cellCorrect: boolean | null = null;
      if (q.type === 'esai') {
        const manualVal = attempt.manualScores?.[q.id];
        if (typeof manualVal === 'number' && !Number.isNaN(manualVal)) {
          const pts = Math.max(1, Number(q.points) || 10);
          cellCorrect = manualVal >= pts * 0.5;
        } else {
          cellCorrect = null;
        }
      } else {
        cellCorrect = isQuestionAnswerCorrect(q, ans);
      }

      if (cellCorrect === true) correctCount += 1;
      else if (cellCorrect === false) wrongQuestionNumbers.push(qNum);

      return {
        questionId: q.id,
        questionNumber: qNum,
        answer: ans,
        isCorrect: cellCorrect,
      };
    });

    return {
      studentId: stu.id,
      studentName: stu.name,
      studentNis: stu.nis,
      classId: stu.classId,
      hasWorked: true,
      attempt,
      effectiveStatus,
      correctCount,
      wrongCount: wrongQuestionNumbers.length,
      wrongQuestionNumbers,
      answeredCount,
      totalScore: graded.totalScore,
      maxPossibleScore: graded.maxPossibleScore,
      finalGradePercent: graded.finalGradePercent,
      cells,
    };
  });
}

export function extractExamGradeLevel(
  classId: string,
  schoolClasses: SchoolClass[] = []
): string {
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
  return clean.split(/[\s_-]+/)[0] || 'LAINNYA';
}

export function getAvailableGradeLevels(
  availableClasses: string[],
  schoolClasses: SchoolClass[] = []
): string[] {
  const order = ['X', 'XI', 'XII'];
  const set = new Set<string>(['X', 'XI', 'XII']);
  availableClasses.forEach((cls) => {
    const lvl = extractExamGradeLevel(cls, schoolClasses);
    if (lvl) set.add(lvl);
  });
  schoolClasses.forEach((sc) => {
    if (sc.level?.trim()) set.add(sc.level.trim().toUpperCase());
  });
  return Array.from(set).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
}

export function resolveSubjectEffectiveClassIds(
  subject: ExamSubject | undefined,
  availableClasses: string[],
  schoolClasses: SchoolClass[] = []
): string[] {
  if (!subject) return [];
  const scope = subject.targetScope;
  if (scope === 'semua') return [];

  const gradeLevels = (subject.gradeLevels || []).map((g) => g.trim().toUpperCase()).filter(Boolean);
  const explicitClasses = (subject.classIds || []).filter(Boolean);

  if (scope === 'angkatan' || (!scope && gradeLevels.length > 0)) {
    if (gradeLevels.length === 0) return [];
    const glSet = new Set(gradeLevels);
    const matchedByLevel = availableClasses.filter((cls) =>
      glSet.has(extractExamGradeLevel(cls, schoolClasses))
    );
    return Array.from(new Set([...matchedByLevel, ...explicitClasses]));
  }

  return explicitClasses;
}

export function doesClassMatchExamSubject(
  classId: string,
  subject: ExamSubject | undefined,
  schoolClasses: SchoolClass[] = []
): boolean {
  if (!subject) return true;
  if (subject.targetScope === 'semua') return true;
  const gradeLevels = (subject.gradeLevels || []).map((g) => g.trim().toUpperCase()).filter(Boolean);
  const explicitClasses = (subject.classIds || []).filter(Boolean);

  if (subject.targetScope === 'angkatan' || (!subject.targetScope && gradeLevels.length > 0)) {
    if (gradeLevels.length === 0 && explicitClasses.length === 0) return true;
    const stuLevel = extractExamGradeLevel(classId, schoolClasses);
    return gradeLevels.includes(stuLevel) || explicitClasses.includes(classId);
  }

  if (explicitClasses.length === 0) return true;
  return explicitClasses.includes(classId);
}

export function doesClassMatchExam(
  classId: string,
  exam: ExamConfig,
  subject: ExamSubject | undefined,
  schoolClasses: SchoolClass[] = []
): boolean {
  if (subject && !doesClassMatchExamSubject(classId, subject, schoolClasses)) {
    return false;
  }
  const exLevels = (exam.targetGradeLevels || []).map((g) => g.trim().toUpperCase()).filter(Boolean);
  const exClasses = (exam.targetClassIds || []).filter(Boolean);
  if (exLevels.length > 0) {
    const stuLevel = extractExamGradeLevel(classId, schoolClasses);
    if (exLevels.includes(stuLevel)) return true;
    if (exClasses.length > 0) return exClasses.includes(classId);
    return false;
  }
  if (exClasses.length > 0) {
    return exClasses.includes(classId);
  }
  return true;
}

export function formatSubjectTargetSummary(
  subject: ExamSubject,
  availableClasses: string[],
  schoolClasses: SchoolClass[] = []
): string {
  const scope = subject.targetScope;
  const gradeLevels = (subject.gradeLevels || []).filter(Boolean);
  const classIds = (subject.classIds || []).filter(Boolean);

  if (scope === 'semua' || (!scope && gradeLevels.length === 0 && classIds.length === 0)) {
    return 'Semua Angkatan & Kelas';
  }
  if (scope === 'angkatan' || (!scope && gradeLevels.length > 0)) {
    const effective = resolveSubjectEffectiveClassIds(subject, availableClasses, schoolClasses);
    return `Angkatan ${gradeLevels.join(', ')}${effective.length > 0 ? ` (${effective.length} kelas)` : ''}`;
  }
  return `Kelas: ${classIds.join(', ')}`;
}

export function getQuestionCategory(q: Pick<ExamQuestion, 'questionCategory'>): ExamCategory {
  return q.questionCategory === 'remedial' ? 'remedial' : 'reguler';
}

export function getExamCategory(ex: Pick<ExamConfig, 'examCategory'>): ExamCategory {
  return ex.examCategory === 'remedial' ? 'remedial' : 'reguler';
}

export function resolveExamEffectiveClassIds(
  exam: Pick<ExamConfig, 'targetClassIds' | 'targetGradeLevels'>,
  subjectObj: ExamSubject | undefined,
  availableClasses: string[],
  schoolClasses: SchoolClass[] = []
): string[] {
  const exLevels = (exam.targetGradeLevels || []).map((g) => g.trim().toUpperCase()).filter(Boolean);
  const exClasses = (exam.targetClassIds || []).filter(Boolean);
  if (exLevels.length > 0 || exClasses.length > 0) {
    const byLevel =
      exLevels.length > 0
        ? availableClasses.filter((cls) => exLevels.includes(extractExamGradeLevel(cls, schoolClasses)))
        : [];
    return Array.from(new Set([...byLevel, ...exClasses]));
  }
  if (subjectObj) {
    return resolveSubjectEffectiveClassIds(subjectObj, availableClasses, schoolClasses);
  }
  return [];
}

export function doesQuestionMatchExamTarget(
  question: ExamQuestion,
  exam: Pick<ExamConfig, 'subject' | 'examCategory' | 'targetClassIds' | 'targetGradeLevels'>,
  subjectObj: ExamSubject | undefined,
  availableClasses: string[],
  schoolClasses: SchoolClass[] = []
): boolean {
  if (getQuestionCategory(question) !== getExamCategory(exam)) {
    return false;
  }
  const qSub = (question.subject || '').trim().toLowerCase();
  const exSub = (exam.subject || '').trim().toLowerCase();
  if (!qSub || qSub !== exSub) {
    return false;
  }
  const qClasses = (question.targetClassIds || []).filter(Boolean);
  if (qClasses.length === 0) {
    return true;
  }
  const exEffectiveClasses = resolveExamEffectiveClassIds(
    exam,
    subjectObj,
    availableClasses,
    schoolClasses
  );
  if (exEffectiveClasses.length === 0) {
    if (subjectObj) {
      return qClasses.some((cls) => doesClassMatchExamSubject(cls, subjectObj, schoolClasses));
    }
    return true;
  }
  const exSet = new Set(exEffectiveClasses);
  return qClasses.some((cls) => exSet.has(cls));
}



