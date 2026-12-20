import React from 'react';
import { Eye, EyeOff, Monitor } from 'lucide-react';

interface VisionPanelProps {
  previewDataUrl: string | null;
  visionActive: boolean;
  visionPaused: boolean;
  visionFps: number;
  frameCount: number;
  uptimeSec: number;
  speechCount: number;
  activeWindowTitle: string;
  sourceLabel: string;
  f8Flashing: boolean;
  onStartMainScreen: () => void;
  onPickSource: () => void;
  onStopScreen: () => void;
}

function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const VisionPanel: React.FC<VisionPanelProps> = ({
  previewDataUrl,
  visionActive,
  visionPaused,
  visionFps,
  frameCount,
  uptimeSec,
  speechCount,
  activeWindowTitle,
  sourceLabel,
  f8Flashing,
  onStartMainScreen,
  onPickSource,
  onStopScreen,
}) => {
  return (
    <section className="panel">
      <div className="panel-header">
        <div className="panel-title">
          {visionActive && !visionPaused ? <Eye size={13} color="#f26b3a" /> : <EyeOff size={13} />}
          <span>O QUE ELE ESTÁ VENDO</span>
        </div>
        <div className="btn-row">
          {window.jarvisCloudDesktop && (
            <button
              type="button"
              className="small-btn"
              onClick={onPickSource}
              style={{ padding: '4px 8px', fontSize: 11 }}
              title="Escolher monitor ou janela específica"
            >
              <Monitor size={12} />
              <span>Janela</span>
            </button>
          )}
          {visionActive && (
            <button
              type="button"
              className="small-btn"
              onClick={onStopScreen}
              style={{ padding: '4px 8px', fontSize: 11 }}
            >
              Parar
            </button>
          )}
        </div>
      </div>

      <div className={`vision-preview-box ${f8Flashing ? 'f8-flash' : ''}`}>
        {previewDataUrl ? (
          <>
            <img src={previewDataUrl} alt="Visão ao vivo da tela" className="vision-video" />
            <div className="vision-pill-overlay">
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: visionPaused ? '#f59e0b' : '#22c55e',
                }}
              />
              <span>{visionPaused ? 'VISÃO PAUSADA' : `AO VIVO • ${visionFps} FPS`}</span>
            </div>
          </>
        ) : (
          <div className="vision-placeholder">
            <Monitor size={24} color="#7c6d62" />
            <span>Visão pronta (captura direta sem travar)</span>
            <button type="button" className="small-btn primary" onClick={onStartMainScreen}>
              Ativar Visão da Tela
            </button>
          </div>
        )}
      </div>

      <div className="vision-stats">
        <div className="stat-cell">
          <span>FRAMES</span>
          <strong>{frameCount}</strong>
        </div>
        <div className="stat-cell">
          <span>UPTIME</span>
          <strong>{formatDuration(uptimeSec)}</strong>
        </div>
        <div className="stat-cell">
          <span>FALAS</span>
          <strong>{speechCount}</strong>
        </div>
      </div>

      <div className="active-window-bar" title={activeWindowTitle || sourceLabel || 'Nenhuma janela focada'}>
        Janela: {activeWindowTitle || sourceLabel || 'aguardando captura...'}
      </div>
    </section>
  );
};
