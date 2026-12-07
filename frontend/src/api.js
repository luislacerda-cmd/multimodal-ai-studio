// Cliente HTTP do frontend. Todas as chamadas passam pelo backend Node.js (/api),
// que por sua vez fala com o serviço Python/Flask quando necessário.
async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Erro ${res.status} em ${path}`);
  }
  return res;
}

const json = (path, body) =>
  request(path, body ? { method: 'POST', body: JSON.stringify(body) } : {}).then((r) => r.json());

export const api = {
  health: () => json('/health'),
  languages: () => json('/languages'),
  translate: (text, source, target) => json('/translate', { text, source, target }),
  documents: () => json('/rag/documents'),
  reindex: () => json('/rag/reindex', {}),
  ask: (question) => json('/rag/ask', { question }),

  async tts(text, lang, engine, voice) {
    const res = await request('/tts', { method: 'POST', body: JSON.stringify({ text, lang, engine, voice }) });
    const blob = await res.blob();
    return {
      url: URL.createObjectURL(blob),
      engine: res.headers.get('x-audio-engine'),
      model: res.headers.get('x-audio-model'),
      ms: Number(res.headers.get('x-generation-ms') || 0),
      cache: res.headers.get('x-cache'),
    };
  },
};
