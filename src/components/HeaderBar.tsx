import React from 'react';
import { CircleDot, Power, Shield, ShieldCheck } from 'lucide-react';
import type { BrainEngineState, PersonalityId, PersonalityProfile } from '../types';

interface HeaderBarProps {
  engineState: BrainEngineState;
  activeModelLabel: string;
  personalities: PersonalityProfile[];
  activePersonality: PersonalityId;
  safeMode: boolean;
  micListening: boolean;
  wsConnected: boolean;
  onSelectPersonality: (id: PersonalityId) => void;
  onToggleSafeMode: () => void;
  onTogglePower: () => void;
  onEnterOrbMode: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  engineState,
  activeModelLabel,
  personalities,
  activePersonality,
  safeMode,
  micListening,
  wsConnected,
  onSelectPersonality,
  onToggleSafeMode,
  onTogglePower,
  onEnterOrbMode,
}) => {
  const isOn = engineState === 'gemini_live' || engineState === 'ollama_local';
  const isLive = engineState === 'gemini_live';
  const isLocal = engineState === 'ollama_local';

  let statusText = 'dormindo';
  if (!wsConnected) {
    statusText = 'conectando servidor...';
  } else if (engineState === 'connecting') {
    statusText = 'conectando IA...';
  } else if (isLive) {
    statusText = micListening ? 'ao vivo • ouvindo' : 'ao vivo';
  } else if (isLocal) {
    statusText = micListening ? 'RTX 5050 • ouvindo' : 'RTX 5050 local';
  }

  return (
    <header className="header-bar">
      <div className="brand-group">
        <span className={`brand-dot ${isLive ? 'live' : ''}`} />
        <div className="brand-title">
          <span>CRAUDE</span>
        </div>
        <span
          className="model-chip"
          style={{
            borderColor: 'rgba(242, 107, 58, 0.45)',
            color: '#f5efe9',
            background: 'rgba(242, 107, 58, 0.12)',
            fontWeight: 600,
          }}
          title="Assinatura oficial do criador"
        >
          by Mendes
        </span>
        <span className="model-chip" title="Motor de IA ativo">
          {activeModelLabel}
        </span>
      </div>

      <div className="personality-bar" role="group" aria-label="Personalidade">
        <span className="personality-label">PERSONALIDADE</span>
        {personalities.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`persona-pill ${activePersonality === p.id ? 'active' : ''}`}
            onClick={() => onSelectPersonality(p.id)}
            title={p.tagline}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="header-right">
        <div className={`status-badge ${isLive ? 'live' : isLocal ? 'local' : ''}`}>
          <span className="dot" />
          <span>{statusText}</span>
        </div>

        <button
          type="button"
          className={`hdr-btn ${safeMode ? 'safe-on' : ''}`}
          onClick={onToggleSafeMode}
          title="Alternar Modo Seguro (remove palavrões e suaviza zoeira)"
        >
          {safeMode ? <ShieldCheck size={14} /> : <Shield size={14} />}
          <span>Modo seguro {safeMode ? 'LIGADO' : 'DESLIGADO'}</span>
        </button>

        <button
          type="button"
          className="hdr-btn"
          onClick={onEnterOrbMode}
          title="Alternar para Mini Orbe flutuante (Alt+J)"
        >
          <CircleDot size={14} />
          <span>Mini Orbe</span>
        </button>

        <button
          type="button"
          className={`power-btn ${isOn ? 'is-on' : ''}`}
          onClick={onTogglePower}
        >
          <Power size={14} />
          <span>{isOn ? 'Desligar' : 'Ligar'}</span>
        </button>
      </div>
    </header>
  );
};
