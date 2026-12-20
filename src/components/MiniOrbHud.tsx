import React from 'react';
import { Maximize2, Mic, MicOff, ScanEye, VolumeX } from 'lucide-react';
import type { BrainEngineState } from '../types';

interface MiniOrbHudProps {
  engineState: BrainEngineState;
  personalityLabel: string;
  currentQuote: string;
  micListening: boolean;
  isSpeaking: boolean;
  inputLevel: number;
  outputLevel: number;
  f8Flashing: boolean;
  onAnalyzeNow: () => void;
  onToggleMic: () => void;
  onShutUp: () => void;
  onExpand: () => void;
}

export const MiniOrbHud: React.FC<MiniOrbHudProps> = ({
  engineState,
  personalityLabel,
  currentQuote,
  micListening,
  isSpeaking,
  inputLevel,
  outputLevel,
  f8Flashing,
  onAnalyzeNow,
  onToggleMic,
  onShutUp,
  onExpand,
}) => {
  const isSleeping = engineState === 'sleeping';
  const energy = Math.max(inputLevel, outputLevel);
  const scale = f8Flashing ? 1.14 : 1 + energy * 0.16;

  return (
    <div className="orb-shell">
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontFamily: 'var(--font-mono)',
          fontSize: 10,
          color: '#baa99b',
          letterSpacing: '0.08em',
        }}
      >
        <span>{personalityLabel.toUpperCase()}</span>
        <span style={{ color: isSleeping ? '#7c6d62' : '#22c55e' }}>
          {isSleeping ? '● OFF' : isSpeaking ? '● FALANDO' : micListening ? '● OUVINDO' : '● LIVE'}
        </span>
      </div>

      <div className="orb-core-wrap">
        <div className="orb-ring" />
        <div className="orb-ring inner" />
        <div
          className={`orb-sphere ${isSleeping ? 'sleeping' : ''}`}
          style={{ transform: `scale(${scale.toFixed(3)})` }}
          onClick={onExpand}
          title="Clique para abrir o painel completo"
        >
          {f8Flashing ? 'F8!' : 'CRAUDE'}
        </div>
      </div>

      <div className="orb-caption" title={currentQuote}>
        {currentQuote}
      </div>

      <div className="orb-controls">
        <button type="button" className="orb-btn f8" onClick={onAnalyzeNow} title="Analisa Agora (F8)">
          <ScanEye size={13} />
          <span>F8</span>
        </button>

        <button
          type="button"
          className={`orb-btn ${micListening ? 'active' : ''}`}
          onClick={onToggleMic}
          title="Microfone"
        >
          {micListening ? <Mic size={13} /> : <MicOff size={13} />}
        </button>

        <button type="button" className="orb-btn" onClick={onShutUp} title="Cala a Boca">
          <VolumeX size={13} />
        </button>

        <button type="button" className="orb-btn" onClick={onExpand} title="Expandir painel CRAUDE">
          <Maximize2 size={13} />
        </button>
      </div>
    </div>
  );
};
