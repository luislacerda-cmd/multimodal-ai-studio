// RAG (Retrieval-Augmented Generation) sobre a base de conhecimento própria.
//
// 1. Ingestão: lê os arquivos .md de /knowledge, divide em trechos (chunks) por seção,
//    gera embeddings com um modelo multilíngue e grava tudo num banco SQLite.
//    Só reprocessa arquivos que mudaram (hash SHA-256) -> inicialização rápida.
// 2. Recuperação: gera o embedding da pergunta e busca os trechos mais similares
//    (similaridade de cosseno) + um pequeno bônus por palavras-chave (busca híbrida).
// 3. Geração: envia os trechos recuperados como contexto para um LLM pequeno (Qwen2.5)
//    com instrução de responder SOMENTE com base nesse contexto, citando as fontes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { getPipeline, createQueue } from './models.js';

const llmQueue = createQueue();
let db;
let index = []; // [{ id, source, title, heading, content, vector: Float32Array }]

// ---------- Banco de dados ----------
function openDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      source TEXT PRIMARY KEY,
      title  TEXT NOT NULL,
      hash   TEXT NOT NULL,
      indexed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chunks (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      source   TEXT NOT NULL REFERENCES documents(source) ON DELETE CASCADE,
      title    TEXT NOT NULL,
      heading  TEXT NOT NULL,
      content  TEXT NOT NULL,
      embedding BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source);
  `);
  return db;
}

// ---------- Modelos ----------
export const loadEmbedder = () => getPipeline('feature-extraction', config.models.embeddings, { dtype: 'q8' });
export const loadLlm = () => getPipeline('text-generation', config.models.llm, { dtype: config.models.llmDtype });

async function embed(texts) {
  const extractor = await loadEmbedder();
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  return output.tolist().map((v) => Float32Array.from(v));
}

// ---------- Chunking ----------
function chunkMarkdown(markdown, maxChars) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const title = (lines.find((l) => l.startsWith('# ')) || '# Documento').slice(2).trim();
  const sections = [];
  let heading = title;
  let buffer = [];
  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text) sections.push({ heading, text });
    buffer = [];
  };
  for (const line of lines) {
    if (/^#{1,3}\s/.test(line)) {
      flush();
      heading = line.replace(/^#+\s*/, '').trim();
    } else {
      buffer.push(line);
    }
  }
  flush();

  // Seções grandes são quebradas por parágrafos, com sobreposição de 1 parágrafo
  const chunks = [];
  for (const { heading: h, text } of sections) {
    const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let current = [];
    for (const p of paragraphs) {
      if (current.length && [...current, p].join('\n\n').length > maxChars) {
        chunks.push({ heading: h, content: current.join('\n\n') });
        current = [current[current.length - 1]];
      }
      current.push(p);
    }
    if (current.length) chunks.push({ heading: h, content: current.join('\n\n') });
  }
  return { title, chunks };
}

// ---------- Ingestão ----------
export async function buildIndex({ force = false } = {}) {
  openDb();
  const files = fs.existsSync(config.knowledgeDir)
    ? fs.readdirSync(config.knowledgeDir).filter((f) => /\.(md|txt)$/i.test(f))
    : [];
  const getDoc = db.prepare('SELECT hash FROM documents WHERE source = ?');
  const delChunks = db.prepare('DELETE FROM chunks WHERE source = ?');
  const upsertDoc = db.prepare(
    'INSERT INTO documents (source, title, hash, indexed_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(source) DO UPDATE SET title = excluded.title, hash = excluded.hash, indexed_at = excluded.indexed_at'
  );
  const insChunk = db.prepare(
    'INSERT INTO chunks (source, title, heading, content, embedding) VALUES (?, ?, ?, ?, ?)'
  );

  let updated = 0;
  for (const file of files) {
    const raw = fs.readFileSync(path.join(config.knowledgeDir, file), 'utf8');
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    const existing = getDoc.get(file);
    if (!force && existing && existing.hash === hash) continue;

    const { title, chunks } = chunkMarkdown(raw, config.rag.chunkSize);
    // O texto embutido inclui título e seção: melhora a recuperação de trechos curtos
    const vectors = await embed(chunks.map((c) => `${title} — ${c.heading}\n${c.content}`));
    db.exec('BEGIN');
    try {
      delChunks.run(file);
      upsertDoc.run(file, title, hash, new Date().toISOString());
      chunks.forEach((c, i) => {
        insChunk.run(file, title, c.heading, c.content, Buffer.from(vectors[i].buffer));
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    updated++;
    console.log(`[rag] indexado ${file}: ${chunks.length} trechos`);
  }

  // Remove do banco documentos que não existem mais na pasta
  for (const { source } of db.prepare('SELECT source FROM documents').all()) {
    if (!files.includes(source)) {
      delChunks.run(source);
      db.prepare('DELETE FROM documents WHERE source = ?').run(source);
    }
  }

  loadIndexFromDb();
  console.log(`[rag] índice pronto: ${index.length} trechos (${updated} arquivo(s) atualizado(s))`);
  return { documents: files.length, chunks: index.length, updated };
}

function loadIndexFromDb() {
  index = db.prepare('SELECT id, source, title, heading, content, embedding FROM chunks').all().map((r) => {
    const bytes = r.embedding;
    const vector = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    return { id: r.id, source: r.source, title: r.title, heading: r.heading, content: r.content, vector };
  });
}

export function listDocuments() {
  openDb();
  return db
    .prepare(
      'SELECT d.source, d.title, d.indexed_at AS indexedAt, COUNT(c.id) AS chunks ' +
        'FROM documents d LEFT JOIN chunks c ON c.source = d.source GROUP BY d.source ORDER BY d.title'
    )
    .all();
}

// ---------- Recuperação ----------
const STOPWORDS = new Set(
  'a o e de da do das dos em no na nos nas um uma para por com que qual quais como é são ser ao aos se sobre the of and to in is'.split(
    ' '
  )
);
const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const tokens = (s) => normalize(s).match(/[a-z0-9]{3,}/g)?.filter((t) => !STOPWORDS.has(t)) || [];

export async function search(query, topK = config.rag.topK) {
  if (!index.length) await buildIndex();
  const [q] = await embed([query]);
  const qTokens = new Set(tokens(query));

  const scored = index.map((c) => {
    let dot = 0;
    for (let i = 0; i < q.length; i++) dot += q[i] * c.vector[i];
    // Bônus lexical: fração dos termos da pergunta presentes no trecho (busca híbrida)
    const text = normalize(`${c.heading} ${c.content}`);
    let hits = 0;
    for (const t of qTokens) if (text.includes(t)) hits++;
    const lexical = qTokens.size ? hits / qTokens.size : 0;
    return { ...c, semantic: dot, score: 0.8 * dot + 0.2 * lexical };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .filter((c) => c.score >= config.rag.minScore)
    .map(({ vector, ...rest }) => ({
      ...rest,
      score: Number(rest.score.toFixed(3)),
      semantic: Number(rest.semantic.toFixed(3)),
    }));
}

// ---------- Geração ----------
const SYSTEM_PROMPT =
  'Você é o assistente da plataforma educacional EduVerso. Responda sempre em português do Brasil, ' +
  'de forma clara e objetiva, usando apenas as informações dos trechos fornecidos.';

// Modelos pequenos seguem melhor as regras quando elas aparecem junto da pergunta.
const buildUserPrompt = (context, question) =>
  `Trechos da base de conhecimento:\n${context}\n\n` +
  `Pergunta: ${question}\n\n` +
  'Regras:\n' +
  '- Responda em até 4 frases usando somente os trechos acima.\n' +
  '- Repita valores, preços e prazos exatamente como estão escritos nos trechos; não faça contas.\n' +
  '- Se os trechos não tiverem nada sobre a pergunta, responda: "Não encontrei essa informação na base de conhecimento."\n\n' +
  'Resposta:';

export async function ask(question) {
  const t0 = Date.now();
  const sources = await search(question);
  const retrievalMs = Date.now() - t0;

  if (!sources.length) {
    return {
      answer: 'Não encontrei essa informação na base de conhecimento.',
      sources: [],
      mode: 'sem-contexto',
      timings: { retrievalMs, generationMs: 0 },
    };
  }

  if (!config.rag.useLlm) {
    return {
      answer: sources[0].content,
      sources,
      mode: 'extrativo',
      timings: { retrievalMs, generationMs: 0 },
    };
  }

  const context = sources.map((s, i) => `[${i + 1}] (${s.title} › ${s.heading})\n${s.content}`).join('\n\n');
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(context, question) },
  ];

  const t1 = Date.now();
  const generator = await loadLlm();
  const output = await llmQueue(() =>
    generator(messages, { max_new_tokens: config.rag.maxNewTokens, do_sample: false, repetition_penalty: 1.1 })
  );
  const answer = output[0].generated_text.at(-1).content.trim();
  return {
    answer,
    sources,
    mode: 'rag',
    model: config.models.llm,
    timings: { retrievalMs, generationMs: Date.now() - t1 },
  };
}
