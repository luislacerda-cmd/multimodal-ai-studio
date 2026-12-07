// Serviço de tradução com o modelo público NLLB-200 (Meta), versão ONNX quantizada (Xenova).
import { config } from './config.js';
import { getPipeline, createQueue, LruCache } from './models.js';

// Códigos curtos usados pela interface -> códigos FLORES-200 usados pelo NLLB
export const LANGUAGES = {
  pt: { code: 'por_Latn', name: 'Português' },
  en: { code: 'eng_Latn', name: 'Inglês' },
  es: { code: 'spa_Latn', name: 'Espanhol' },
  fr: { code: 'fra_Latn', name: 'Francês' },
  de: { code: 'deu_Latn', name: 'Alemão' },
  it: { code: 'ita_Latn', name: 'Italiano' },
};

const queue = createQueue();
const cache = new LruCache(300);

export function loadTranslator() {
  return getPipeline('translation', config.models.translation, { dtype: config.models.translationDtype });
}

// Divide textos longos em frases: o NLLB funciona melhor (e mais rápido) com entradas curtas.
function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function translate(text, source, target) {
  const src = LANGUAGES[source];
  const tgt = LANGUAGES[target];
  if (!src || !tgt) throw Object.assign(new Error('Idioma não suportado'), { status: 400 });
  if (source === target) return { translation: text, cached: false, ms: 0 };

  const key = `${source}>${target}:${text}`;
  const hit = cache.get(key);
  if (hit) return { translation: hit, cached: true, ms: 0 };

  const t0 = Date.now();
  const translator = await loadTranslator();
  const sentences = splitSentences(text);
  const out = await queue(async () => {
    const parts = [];
    for (const s of sentences) {
      const [res] = await translator(s, { src_lang: src.code, tgt_lang: tgt.code, max_length: 400 });
      parts.push(res.translation_text);
    }
    return parts.join(' ');
  });
  cache.set(key, out);
  return { translation: out, cached: false, ms: Date.now() - t0 };
}
