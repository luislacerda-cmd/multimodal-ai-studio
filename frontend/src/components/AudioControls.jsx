// Controles de síntese de fala reutilizados no Estúdio e no chat da base de conhecimento.
import { useId, useState } from 'react';
import { api } from '../api.js';

const MMS_LANGS = ['pt', 'en', 'es', 'fr', 'de'];

export default function AudioControls({ text, lang, compact = false }) {
  const radioName = useId();
  const [engine, setEngine] = useState('mms');
  const [state, setState] = useState({ loading: false });
  const [audio, setAudio] = useState(null);
  const mmsAvailable = MMS_LANGS.includes(lang);
  const effectiveEngine = !mmsAvailable ? 'bark' : engine;

  async function generate() {
    setState({ loading: true, startedAt: Date.now() });
    try {
      const result = await api.tts(text, lang, effectiveEngine);
      if (audio?.url) URL.revokeObjectURL(audio.url);
      setAudio(result);
      setState({ loading: false });
    } catch (e) {
      setState({ loading: false, error: e.message });
    }
  }

  return (
    <div className={compact ? 'audio compact' : 'audio'}>
      <div className="row">
        {!compact && (
          <fieldset className="engine">
            <legend>Motor de voz</legend>
            <label>
              <input
                type="radio"
                name={radioName}
                checked={effectiveEngine === 'mms'}
                disabled={!mmsAvailable}
                onChange={() => setEngine('mms')}
              />
              Rápido · MMS-TTS <small>(segundos)</small>
            </label>
            <label>
              <input
                type="radio"
                name={radioName}
                checked={effectiveEngine === 'bark'}
                onChange={() => setEngine('bark')}
              />
              Expressivo · Bark <small>(minutos em CPU)</small>
            </label>
          </fieldset>
        )}
        <button className="primary" onClick={generate} disabled={!text?.trim() || state.loading}>
          {state.loading ? 'Gerando áudio…' : compact ? '🔊 Ouvir resposta' : '🔊 Gerar áudio'}
        </button>
      </div>

      {state.loading && effectiveEngine === 'bark' && (
        <p className="hint">O Bark está gerando a voz na CPU. Isso pode levar alguns minutos…</p>
      )}
      {state.error && <p className="error" role="alert">{state.error}</p>}

      {audio && (
        <div className="player">
          <audio controls autoPlay src={audio.url} aria-label="Áudio gerado" />
          <div className="meta">
            <span>{audio.model || audio.engine}</span>
            <span>{audio.cache === 'HIT' ? 'do cache' : `${(audio.ms / 1000).toFixed(1)} s`}</span>
            <a href={audio.url} download="audio.wav">Baixar WAV</a>
          </div>
        </div>
      )}
    </div>
  );
}
