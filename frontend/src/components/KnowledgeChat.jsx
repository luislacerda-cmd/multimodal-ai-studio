// Assistente da base de conhecimento (RAG): pergunta -> busca semântica no SQLite -> LLM local.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import AudioControls from './AudioControls.jsx';

const SUGGESTIONS = [
  'Qual o desconto para escolas públicas?',
  'Quanto tempo dura o teste gratuito?',
  'Como escrever um bom texto alternativo para imagens?',
  'As imagens enviadas ficam salvas em algum servidor?',
  'Qual a diferença entre a voz rápida e a voz expressiva?',
];

export default function KnowledgeChat() {
  const [docs, setDocs] = useState([]);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const endRef = useRef(null);

  const loadDocs = () => api.documents().then(setDocs).catch(() => {});
  useEffect(() => { loadDocs(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading]);

  async function send(q = question) {
    const text = q.trim();
    if (!text || loading) return;
    setQuestion('');
    setMessages((m) => [...m, { role: 'user', text }]);
    setLoading(true);
    try {
      const res = await api.ask(text);
      setMessages((m) => [...m, { role: 'assistant', text: res.answer, ...res }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', text: `Erro: ${e.message}`, error: true }]);
    } finally {
      setLoading(false);
    }
  }

  async function reindex() {
    setReindexing(true);
    try {
      await api.reindex();
      await loadDocs();
    } finally {
      setReindexing(false);
    }
  }

  return (
    <div className="knowledge">
      <aside className="card docs">
        <h2>Documentos indexados</h2>
        <ul>
          {docs.map((d) => (
            <li key={d.source}>
              <strong>{d.title}</strong>
              <small>{d.source} · {d.chunks} trechos</small>
            </li>
          ))}
          {!docs.length && <li><small>Nenhum documento indexado.</small></li>}
        </ul>
        <button onClick={reindex} disabled={reindexing}>
          {reindexing ? 'Reindexando…' : 'Reindexar base'}
        </button>
        <p className="hint">
          Os documentos ficam em <code>knowledge/</code>. Embeddings: multilingual MiniLM · Banco: SQLite · LLM: Qwen2.5.
        </p>
      </aside>

      <section className="card chat">
        <h2>Pergunte à base de conhecimento</h2>
        <div className="messages" aria-live="polite">
          {!messages.length && (
            <div className="suggestions">
              <p>Experimente perguntar:</p>
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
              ))}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}${m.error ? ' err' : ''}`}>
              <p>{m.text}</p>
              {m.role === 'assistant' && !m.error && (
                <>
                  {m.sources?.length > 0 && (
                    <details>
                      <summary>
                        {m.sources.length} fonte(s) · modo {m.mode} · busca {m.timings.retrievalMs} ms
                        {m.timings.generationMs > 0 && ` · geração ${(m.timings.generationMs / 1000).toFixed(1)} s`}
                      </summary>
                      <ol>
                        {m.sources.map((s) => (
                          <li key={s.id}>
                            <strong>{s.title} › {s.heading}</strong> <small>(relevância {s.score})</small>
                            <p>{s.content}</p>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <AudioControls text={m.text} lang="pt" compact />
                </>
              )}
            </div>
          ))}
          {loading && <div className="msg assistant typing">Buscando na base e gerando resposta…</div>}
          <div ref={endRef} />
        </div>
        <form className="ask" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Digite sua pergunta…"
            aria-label="Pergunta"
          />
          <button className="primary" disabled={loading || !question.trim()}>Perguntar</button>
        </form>
      </section>
    </div>
  );
}
