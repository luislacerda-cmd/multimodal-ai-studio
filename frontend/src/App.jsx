import { useState } from 'react';
import Studio from './components/Studio.jsx';
import KnowledgeChat from './components/KnowledgeChat.jsx';
import StatusBar from './components/StatusBar.jsx';

const TABS = [
  { id: 'studio', label: 'Estúdio multimodal' },
  { id: 'knowledge', label: 'Base de conhecimento' },
];

export default function App() {
  const [tab, setTab] = useState('studio');

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Multimodal AI Studio</h1>
          <p className="subtitle">
            Imagem → legenda → tradução → áudio, com modelos públicos rodando localmente
          </p>
        </div>
        <nav className="tabs" role="tablist" aria-label="Seções">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'tab active' : 'tab'}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {/* Os dois painéis ficam montados para preservar o estado ao trocar de aba */}
        <div hidden={tab !== 'studio'}>
          <Studio />
        </div>
        <div hidden={tab !== 'knowledge'}>
          <KnowledgeChat />
        </div>
      </main>

      <StatusBar />
    </div>
  );
}
