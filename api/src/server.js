// Backend Node.js do Multimodal AI Studio.
// Papel: ponto único de entrada (API gateway) para o frontend React.
//   /api/translate  -> tradução local com NLLB-200 (Transformers.js)
//   /api/rag/*      -> base de conhecimento (SQLite + embeddings + LLM)
//   /api/tts        -> repassa ao serviço Python/Flask (Bark / MMS-TTS) e devolve o áudio
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { modelStatus } from './models.js';
import { translate, LANGUAGES, loadTranslator } from './translate.js';
import { buildIndex, listDocuments, search, ask, loadLlm } from './rag.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Log simples com tempo de resposta de cada requisição
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - t0} ms)`));
  next();
});

const requireText = (value, field = 'text') => {
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`Campo "${field}" é obrigatório`), { status: 400 });
  }
  if (value.length > config.maxTextLength) {
    throw Object.assign(new Error(`Texto muito longo (máx. ${config.maxTextLength} caracteres)`), { status: 413 });
  }
  return value.trim();
};

// ---------- Saúde / status ----------
app.get('/api/health', async (_req, res) => {
  let tts = { ok: false };
  try {
    const r = await fetch(`${config.ttsUrl}/health`, { signal: AbortSignal.timeout(3000) });
    tts = { ok: r.ok, ...(await r.json()) };
  } catch (e) {
    tts = { ok: false, error: 'serviço de áudio indisponível' };
  }
  res.json({
    ok: true,
    service: 'api-node',
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    models: modelStatus(),
    tts,
  });
});

app.get('/api/languages', (_req, res) => {
  res.json(Object.entries(LANGUAGES).map(([id, l]) => ({ id, name: l.name })));
});

// ---------- Tradução ----------
app.post('/api/translate', async (req, res) => {
  const text = requireText(req.body?.text);
  const { source = 'en', target = 'pt' } = req.body;
  res.json(await translate(text, source, target));
});

// ---------- Base de conhecimento (RAG) ----------
app.get('/api/rag/documents', (_req, res) => res.json(listDocuments()));

app.post('/api/rag/reindex', async (_req, res) => res.json(await buildIndex({ force: true })));

app.post('/api/rag/search', async (req, res) => {
  const query = requireText(req.body?.query, 'query');
  res.json({ results: await search(query, Number(req.body.topK) || undefined) });
});

app.post('/api/rag/ask', async (req, res) => {
  const question = requireText(req.body?.question, 'question');
  res.json(await ask(question));
});

// ---------- Síntese de áudio (proxy para o Flask) ----------
app.get('/api/tts/voices', async (_req, res) => {
  const r = await fetch(`${config.ttsUrl}/voices`);
  res.status(r.status).json(await r.json());
});

app.post('/api/tts', async (req, res) => {
  const text = requireText(req.body?.text);
  const { lang = 'pt', engine = 'mms', voice } = req.body;
  let r;
  try {
    r = await fetch(`${config.ttsUrl}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, engine, voice }),
      signal: AbortSignal.timeout(15 * 60 * 1000), // Bark em CPU pode demorar
    });
  } catch (e) {
    throw Object.assign(new Error('Serviço de áudio (Flask) indisponível'), { status: 502 });
  }
  if (!r.ok) {
    const err = await r.json().catch(() => ({ error: r.statusText }));
    return res.status(r.status).json(err);
  }
  for (const h of ['content-type', 'x-audio-engine', 'x-audio-model', 'x-generation-ms', 'x-cache']) {
    const v = r.headers.get(h);
    if (v) res.setHeader(h, v);
  }
  res.setHeader('Access-Control-Expose-Headers', 'x-audio-engine, x-audio-model, x-generation-ms, x-cache');
  res.send(Buffer.from(await r.arrayBuffer()));
});

// ---------- Tratamento de erros ----------
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Erro interno' });
});

app.listen(config.port, async () => {
  console.log(`API Node.js ouvindo em http://localhost:${config.port}`);
  try {
    await buildIndex();
  } catch (e) {
    console.error('[rag] falha ao indexar base de conhecimento:', e.message);
  }
  if (config.warmup) {
    // Pré-aquecimento em segundo plano: baixa/carrega os modelos antes do primeiro uso
    loadTranslator().catch(() => {});
    if (config.rag.useLlm) loadLlm().catch(() => {});
  }
});
