import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Gamepad2,
  Globe,
  Mic,
  MicOff,
  RefreshCw,
  ScanEye,
  Send,
  VolumeX,
} from 'lucide-react';

interface CenterStageProps {
  personalityLabel: string;
  currentQuote: string;
  lastUserSaid: string;
  isSpeaking: boolean;
  micListening: boolean;
  visionActive: boolean;
  visionPaused: boolean;
  gameMode: boolean;
  speakAlone: boolean;
  googleSearchEnabled: boolean;
  inputLevel: number;
  outputLevel: number;
  lastMotionScore: number;
  onShutUp: () => void;
  onTogglePauseVision: () => void;
  onToggleMic: () => void;
  onReconnectBrain: () => void;
  onAnalyzeNow: () => void;
  onToggleGameMode: () => void;
  onToggleSpeakAlone: () => void;
  onToggleLiveVision: () => void;
  onSendPrompt: (text: string, attachScreen?: boolean) => void;
}

const QUICK_PROMPTS = [
  { label: 'O que tá na tela?', prompt: 'O que você está vendo na minha tela agora? Resuma direto.', attachScreen: true },
  { label: 'Me ajuda aqui', prompt: 'Me ajuda com o que está aberto na minha tela agora.', attachScreen: true },
  { label: 'Melhor jogada', prompt: 'Olhando a tela agora, qual é a melhor jogada ou decisão?', attachScreen: true },
  { label: 'Pesquisa isso', prompt: 'Pesquisa no Google sobre o que está em foco na minha tela e me dá um resumo rápido.', attachScreen: true },
  { label: 'Resume tudo', prompt: 'Faz um resumo bem curto do que estamos fazendo até agora.', attachScreen: false },
  { label: 'Manda uma piada', prompt: 'Manda uma piada curta e inteligente pra descontrair.', attachScreen: false },
];

export const CenterStage: React.FC<CenterStageProps> = ({
  personalityLabel,
  currentQuote,
  lastUserSaid,
  isSpeaking,
  micListening,
  visionActive,
  visionPaused,
  gameMode,
  speakAlone,
  googleSearchEnabled,
  inputLevel,
  outputLevel,
  lastMotionScore,
  onShutUp,
  onTogglePauseVision,
  onToggleMic,
  onReconnectBrain,
  onAnalyzeNow,
  onToggleGameMode,
  onToggleSpeakAlone,
  onToggleLiveVision,
  onSendPrompt,
}) => {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendPrompt(clean, visionActive && !visionPaused);
    setDraft('');
  };

  const barMultipliers = [0.55, 0.95, 0.72, 1.0, 0.64];

  return (
    <div className="col-center">
      {/* Editorial Serif Active Quote Card */}
      <section className="quote-card">
        <div className="quote-header">
          <div className="quote-speaker">
            <span>{personalityLabel}</span>
            {isSpeaking && (
              <span className="wave-bars" aria-label="Falando">
                {barMultipliers.map((m, idx) => (
                  <span
                    key={idx}
                    style={{
                      height: `${Math.max(4, Math.min(16, Math.round(4 + outputLevel * 14 * m)))}px`,
                    }}
                  />
                ))}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {googleSearchEnabled && (
              <span className="model-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Globe size={11} color="#22c55e" />
                Google ligado
              </span>
            )}
            {gameMode && (
              <span
                className="model-chip"
                style={{ borderColor: '#f59e0b', color: '#fde68a', background: 'rgba(245,158,11,0.12)' }}
              >
                MODO JOGO
              </span>
            )}
          </div>
        </div>

        <div className="quote-body">“{currentQuote}”</div>

        <div className="you-said-bar">
          <span className="you-said-label">VOCÊ DISSE</span>
          <span className="you-said-text" title={lastUserSaid || 'aguardando fala ou comando'}>
            {lastUserSaid || 'aguardando sua voz ou comando...'}
          </span>
          <div className="vu-track" title="Nível do microfone">
            <div className="vu-fill" style={{ width: `${Math.round(inputLevel * 100)}%` }} />
          </div>
        </div>
      </section>

      {/* Main Live Controls Panel */}
      <section className="panel controls-panel">
        <div className="action-row-4">
          <button type="button" className="ctrl-btn danger" onClick={onShutUp} title="Interromper fala agora">
            <VolumeX size={14} />
            <span>CALA A BOCA</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn ${visionPaused ? 'paused' : ''}`}
            onClick={onTogglePauseVision}
            disabled={!visionActive}
            title="Pausar ou retomar envio de frames da tela"
          >
            {visionPaused ? <Eye size={14} /> : <EyeOff size={14} />}
            <span>{visionPaused ? 'RETOMAR VISÃO' : 'PAUSAR VISÃO'}</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn ${micListening ? 'listening' : ''}`}
            onClick={onToggleMic}
            title="Ligar ou silenciar o microfone ao vivo"
          >
            {micListening ? <Mic size={14} /> : <MicOff size={14} />}
            <span>{micListening ? '• ELE TE OUVE' : 'MIC DESLIGADO'}</span>
          </button>

          <button type="button" className="ctrl-btn" onClick={onReconnectBrain} title="Reconectar cérebro ao vivo">
            <RefreshCw size={14} />
            <span>RELIGAR CÉREBRO</span>
          </button>
        </div>

        <div className="hero-row-2">
          <button type="button" className="f8-hero-btn" onClick={onAnalyzeNow}>
            <ScanEye size={18} />
            <span>ANALISA AGORA</span>
            <span className="keycap">F8</span>
          </button>

          <button
            type="button"
            className={`gamemode-btn ${gameMode ? 'active' : ''}`}
            onClick={onToggleGameMode}
          >
            <Gamepad2 size={18} />
            <span>MODO JOGO</span>
          </button>
        </div>

        <div className="toggles-row-2">
          <button
            type="button"
            className={`mode-toggle-card ${speakAlone ? 'active' : ''}`}
            onClick={onToggleSpeakAlone}
          >
            <div>
              <div className="mode-toggle-title">FALA SOZINHO</div>
              <div className="mode-toggle-sub">
                {speakAlone
                  ? `Observando tela (${Math.round(lastMotionScore * 100)}% delta)`
                  : 'Comenta jogadas sozinho (xadrez, poker, jogos)'}
              </div>
            </div>
            <span className="switch-pill" />
          </button>

          <button
            type="button"
            className={`mode-toggle-card ${visionActive && !visionPaused ? 'active' : ''}`}
            onClick={onToggleLiveVision}
          >
            <div>
              <div className="mode-toggle-title">VISÃO AO VIVO</div>
              <div className="mode-toggle-sub">
                {visionActive ? (visionPaused ? 'Tela conectada (pausada)' : 'Transmitindo tela em tempo real') : 'Clique para compartilhar tela'}
              </div>
            </div>
            <span className="switch-pill" />
          </button>
        </div>

        <div className="quick-chips">
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="quick-chip"
              onClick={() => onSendPrompt(chip.prompt, chip.attachScreen)}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <form className="prompt-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="prompt-input"
            placeholder="Escreve algo pra ele... (Enter manda)"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="send-btn">
            <Send size={14} />
            <span>Enviar</span>
          </button>
        </form>
      </section>
    </div>
  );
};
