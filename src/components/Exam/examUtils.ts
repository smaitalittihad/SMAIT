import * as XLSX from 'xlsx';
import {
  ExamAttempt,
  ExamAttemptStatus,
  ExamConfig,
  ExamDifficulty,
  ExamQuestion,
  ExamQuestionType,
  ExamViolationLog,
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
  const totalSeconds = (exam.durationMinutes + (attempt?.extraTimeMinutes || 0)) * 60;
  if (!attempt?.startedAt) return totalSeconds;
  const startedMs = Date.parse(attempt.startedAt);
  if (Number.isNaN(startedMs)) return totalSeconds;
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return Math.max(0, totalSeconds - elapsedSeconds);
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
