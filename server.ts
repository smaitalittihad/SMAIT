import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const isRetryable = status === 429 || (typeof status === 'number' && status >= 500);
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const QUESTION_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            description: 'Salah satu dari: pg, benar_salah, isian, esai',
          },
          prompt: {
            type: Type.STRING,
            description: 'Teks pertanyaan utama tanpa nomor urut di depan',
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Daftar opsi jawaban bersih tanpa huruf A./B./C./D./E. untuk soal pg; kosongkan jika bukan pg',
          },
          correctAnswer: {
            type: Type.STRING,
            description: 'Kunci jawaban: huruf A-E untuk pg, Benar/Salah untuk benar_salah, kata kunci singkat untuk isian, atau kosong untuk esai',
          },
          topic: {
            type: Type.STRING,
            description: 'Topik atau materi soal jika dapat diidentifikasi',
          },
          formulaNote: {
            type: Type.STRING,
            description: 'Rumus matematika/fisika/kimia jika ada pada soal',
          },
          difficulty: {
            type: Type.STRING,
            description: 'Salah satu dari: mudah, sedang, sulit',
          },
          points: {
            type: Type.NUMBER,
            description: 'Bobot poin soal (default 10 untuk PG/BS/Isian, 20 untuk Esai)',
          },
          explanation: {
            type: Type.STRING,
            description: 'Pembahasan atau rubrik penilaian singkat jika ada',
          },
        },
        required: ['type', 'prompt'],
      },
    },
  },
  required: ['questions'],
};

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '4mb' }));

  app.post('/api/exam/analyze-questions', async (req, res) => {
    try {
      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
      const rawSubject = req.body?.subject ?? req.body?.defaultSubject;
      const defaultSubject = typeof rawSubject === 'string' ? rawSubject.trim() : '';

      if (!rawText) {
        res.status(400).json({ error: 'Teks kumpulan soal tidak boleh kosong.' });
        return;
      }
      if (rawText.length > 120_000) {
        res.status(400).json({ error: 'Teks terlalu panjang (maksimal 120.000 karakter per analisis).' });
        return;
      }

      const ai = getAiClient();
      const systemInstruction = `Anda adalah asisten ahli penyusunan dan parsing soal ujian sekolah SMA di Indonesia.
Tugas Anda: ekstrak dan strukturkan SEMUA butir soal dari teks mentah yang ditempel guru ke format JSON terstruktur.
Aturan klasifikasi tipe:
- "pg": jika memiliki pilihan jawaban A/B/C/D/E (atau pilihan ganda). Bersihkan awalan seperti "A.", "b)", "C -" dari tiap elemen array options. correctAnswer harus berupa satu huruf kapital ("A", "B", "C", "D", atau "E"). Jika tanda * atau [benar] atau bagian Kunci menyebutkan jawaban, ekstrak huruf kuncinya.
- "benar_salah": jika soal berjenis Benar/Salah atau B/S. Set options: ["Benar", "Salah"] dan correctAnswer: "Benar" atau "Salah".
- "isian": jika pertanyaan meminta jawaban singkat / isian / titik-titik tanpa opsi A-E dan ada jawaban singkat. Jika ada beberapa variasi kunci, pisahkan dengan "|".
- "esai": jika soal uraian/penjelasan terbuka tanpa opsi pilihan ganda.
Pertahankan rumus, simbol matematika, teks bahasa Arab/Indonesia/Inggris apa adanya dengan rapi. Jangan menghapus soal apa pun.`;

      const userPrompt = `Mata pelajaran target: ${defaultSubject || 'Umum'}

Analisis kumpulan soal mentah berikut menjadi daftar soal terstruktur:
---
${rawText}
---`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: QUESTION_ANALYSIS_SCHEMA,
          },
        })
      );

      const textOut = response.text || '{}';
      const parsed = JSON.parse(textOut) as { questions?: unknown[] };
      const list = Array.isArray(parsed.questions) ? parsed.questions : [];

      res.json({ questions: list });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal menganalisis soal dengan AI.';
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : message.includes('GEMINI_API_KEY')
          ? 500
          : 502;
      console.error('[/api/exam/analyze-questions] Error:', message);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SMA IT AL ITTIHAD Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
