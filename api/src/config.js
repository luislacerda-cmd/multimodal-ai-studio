// Configuração central do backend. Tudo pode ser sobrescrito por variáveis de ambiente
// (ver .env.example na raiz do projeto).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bool = (v, def) => (v === undefined ? def : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  port: Number(process.env.PORT || 3001),
  ttsUrl: process.env.TTS_URL || 'http://localhost:5000',

  // Pasta onde os modelos ONNX baixados do Hugging Face ficam em cache (reaproveitados entre execuções)
  modelCacheDir: process.env.HF_CACHE_DIR || path.join(root, '.models'),

  // Base de conhecimento (arquivos .md) e banco SQLite com os chunks + embeddings
  knowledgeDir: process.env.KNOWLEDGE_DIR || path.resolve(root, '..', 'knowledge'),
  dbPath: process.env.DB_PATH || path.join(root, 'data', 'knowledge.db'),

  models: {
    translation: process.env.TRANSLATION_MODEL || 'Xenova/nllb-200-distilled-600M',
    translationDtype: process.env.TRANSLATION_DTYPE || 'q8',
    embeddings: process.env.EMBEDDING_MODEL || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    llm: process.env.LLM_MODEL || 'onnx-community/Qwen2.5-1.5B-Instruct',
    llmDtype: process.env.LLM_DTYPE || 'q4',
  },

  rag: {
    useLlm: bool(process.env.RAG_USE_LLM, true), // false = só recuperação (resposta extrativa)
    topK: Number(process.env.RAG_TOP_K || 4),
    minScore: Number(process.env.RAG_MIN_SCORE || 0.3),
    maxNewTokens: Number(process.env.RAG_MAX_NEW_TOKENS || 256),
    chunkSize: Number(process.env.RAG_CHUNK_SIZE || 700),
  },

  // Pré-carrega os modelos na inicialização (primeira requisição fica rápida)
  warmup: bool(process.env.WARMUP, true),
  maxTextLength: Number(process.env.MAX_TEXT_LENGTH || 2000),
};
