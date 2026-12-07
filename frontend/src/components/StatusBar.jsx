// Barra de status: mostra a saúde dos serviços e o estado dos modelos (atualiza a cada 10 s).
import { useEffect, useState } from 'react';
import { api } from '../api.js';

const short = (m) => m.split('/').pop();

export default function StatusBar() {
  const [health, setHealth] = useState(null);
  const [apiDown, setApiDown] = useState(false);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      api.health()
        .then((h) => { if (alive) { setHealth(h); setApiDown(false); } })
        .catch(() => alive && setApiDown(true));
    tick();
    const id = setInterval(tick, 10000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const ttsModels = Object.entries(health?.tts?.models || {});

  return (
    <footer className="status">
      <span className={`dot ${apiDown ? 'off' : health ? 'on' : ''}`} />
      Node.js {apiDown ? 'offline' : health ? `online · ${health.memoryMb} MB` : '…'}
      <span className={`dot ${health?.tts?.ok ? 'on' : 'off'}`} />
      Flask {health?.tts?.ok ? `online · ${health.tts.device}` : 'offline'}
      <span className="models">
        {health?.models?.map((m) => (
          <span key={m.model} className={`badge ${m.state === 'pronto' ? 'ok' : m.state === 'erro' ? 'bad' : ''}`}>
            {short(m.model)}: {m.state}
          </span>
        ))}
        {ttsModels.map(([name, s]) => (
          <span key={name} className={`badge ${s.state === 'pronto' ? 'ok' : ''}`}>
            {short(name)}: {s.state}
          </span>
        ))}
      </span>
    </footer>
  );
}
