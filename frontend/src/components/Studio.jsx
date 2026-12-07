// Estúdio multimodal: imagem -> legenda (navegador) -> tradução (Node.js) -> áudio (Flask).
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useCaptioner } from '../useCaptioner.js';
import AudioControls from './AudioControls.jsx';

const FALLBACK_LANGS = [
  { id: 'pt', name: 'Português' },
  { id: 'en', name: 'Inglês' },
  { id: 'es', name: 'Espanhol' },
  { id: 'fr', name: 'Francês' },
  { id: 'de', name: 'Alemão' },
  { id: 'it', name: 'Italiano' },
];
const MAX_IMAGE_MB = 10;

export default function Studio() {
  const { caption, progress } = useCaptioner();
  const [languages, setLanguages] = useState(FALLBACK_LANGS);
  const [image, setImage] = useState(null); // { file, url }
  const [device, setDevice] = useState('wasm');
  const [webgpu, setWebgpu] = useState(false);
  const [autoTranslate, setAutoTranslate] = useState(true);

  const [captionText, setCaptionText] = useState('');
  const [captionInfo, setCaptionInfo] = useState(null);
  const [captioning, setCaptioning] = useState(false);

  const [target, setTarget] = useState('pt');
  const [translated, setTranslated] = useState('');
  const [translateInfo, setTranslateInfo] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    api.languages().then(setLanguages).catch(() => {});
    if ('gpu' in navigator) navigator.gpu.requestAdapter().then((a) => setWebgpu(!!a)).catch(() => {});
  }, []);

  async function handleFile(file) {
    setError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Envie um arquivo de imagem (JPG, PNG ou WEBP).');
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) return setError(`Imagem maior que ${MAX_IMAGE_MB} MB.`);
    if (image?.url) URL.revokeObjectURL(image.url);
    setImage({ file, url: URL.createObjectURL(file) });
    setCaptionText('');
    setTranslated('');
    setCaptionInfo(null);
    setTranslateInfo(null);
    await runCaption(file);
  }

  async function runCaption(file = image?.file) {
    if (!file) return;
    setCaptioning(true);
    setError('');
    try {
      const result = await caption(file, device);
      setCaptionText(result.caption);
      setCaptionInfo(result);
      if (autoTranslate) await runTranslate(result.caption);
    } catch (e) {
      setError(`Falha ao gerar legenda: ${e.message}`);
    } finally {
      setCaptioning(false);
    }
  }

  async function runTranslate(text = captionText) {
    if (!text.trim()) return;
    setTranslating(true);
    setError('');
    try {
      const result = await api.translate(text, 'en', target);
      setTranslated(result.translation);
      setTranslateInfo(result);
    } catch (e) {
      setError(`Falha na tradução: ${e.message}`);
    } finally {
      setTranslating(false);
    }
  }

  const downloading = Object.entries(progress);

  return (
    <div className="studio">
      {error && <p className="error banner" role="alert">{error}</p>}

      {/* ---------- Etapa 1: imagem e legenda ---------- */}
      <section className="card">
        <h2><span className="step">1</span> Imagem e legenda</h2>
        <label
          className={`dropzone${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); }}
        >
          <input type="file" accept="image/*" onChange={(e) => handleFile(e.target.files[0])} />
          {image ? (
            <img src={image.url} alt={captionText || 'Imagem enviada'} />
          ) : (
            <span>Arraste uma imagem aqui ou <u>clique para escolher</u></span>
          )}
        </label>

        <div className="row options">
          <label>
            Processamento no navegador:{' '}
            <select value={device} onChange={(e) => setDevice(e.target.value)}>
              <option value="wasm">CPU (WebAssembly, q8)</option>
              <option value="webgpu" disabled={!webgpu}>GPU (WebGPU){!webgpu && ' — indisponível'}</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={autoTranslate} onChange={(e) => setAutoTranslate(e.target.checked)} />{' '}
            Traduzir automaticamente
          </label>
        </div>

        {downloading.length > 0 && (
          <div className="progress" aria-live="polite">
            <p>Baixando modelo de legendas (apenas na primeira vez)…</p>
            {downloading.map(([file, pct]) => (
              <div key={file} className="bar">
                <span>{file}</span>
                <progress max="100" value={pct} />
              </div>
            ))}
          </div>
        )}

        <label className="field">
          Legenda gerada (inglês) — pode ser editada
          <textarea
            rows={2}
            value={captionText}
            onChange={(e) => setCaptionText(e.target.value)}
            placeholder={captioning ? 'Gerando legenda…' : 'A legenda aparecerá aqui'}
          />
        </label>
        <div className="row">
          <button onClick={() => runCaption()} disabled={!image || captioning}>
            {captioning ? 'Gerando…' : 'Gerar legenda novamente'}
          </button>
          {captionInfo && (
            <span className="meta">
              {captionInfo.model} · {captionInfo.device} · inferência {(captionInfo.inferenceMs / 1000).toFixed(1)} s
              {captionInfo.loadMs > 1000 && ` · carregamento ${(captionInfo.loadMs / 1000).toFixed(1)} s`}
            </span>
          )}
        </div>
      </section>

      {/* ---------- Etapa 2: tradução ---------- */}
      <section className="card">
        <h2><span className="step">2</span> Tradução</h2>
        <div className="row">
          <label>
            Traduzir de inglês para:{' '}
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {languages.filter((l) => l.id !== 'en').map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </label>
          <button className="primary" onClick={() => runTranslate()} disabled={!captionText.trim() || translating}>
            {translating ? 'Traduzindo…' : 'Traduzir'}
          </button>
        </div>
        <label className="field">
          Texto traduzido — pode ser editado antes de gerar o áudio
          <textarea
            rows={3}
            value={translated}
            onChange={(e) => setTranslated(e.target.value)}
            placeholder={translating ? 'Traduzindo… (na primeira vez o modelo é carregado)' : 'A tradução aparecerá aqui'}
          />
        </label>
        {translateInfo && (
          <span className="meta">
            NLLB-200 (Node.js) · {translateInfo.cached ? 'do cache' : `${(translateInfo.ms / 1000).toFixed(1)} s`}
          </span>
        )}
      </section>

      {/* ---------- Etapa 3: áudio ---------- */}
      <section className="card">
        <h2><span className="step">3</span> Síntese de fala</h2>
        <p className="hint">
          Narra o texto traduzido ({languages.find((l) => l.id === target)?.name}). Serviço Python/Flask.
        </p>
        <AudioControls text={translated} lang={target} />
      </section>
    </div>
  );
}
