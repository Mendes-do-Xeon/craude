import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  ChatBubble,
  GeminiLiveModelId,
  MemoryItem,
  OllamaStatus,
  PublicCloudConfig,
} from '../types';

export type RightTabId = 'chat' | 'audio' | 'habilidades' | 'memoria' | 'apis' | 'ajustes';

interface RightTabsProps {
  messages: ChatBubble[];
  config: PublicCloudConfig;
  memories: MemoryItem[];
  ollama: OllamaStatus;
  inputDevices: MediaDeviceInfo[];
  outputDevices: MediaDeviceInfo[];
  selectedMicId: string;
  selectedOutputId: string;
  volumePercent: number;
  inputLevel: number;
  onSelectMicDevice: (id: string) => void;
  onSelectOutputDevice: (id: string) => void;
  onRefreshAudioDevices: () => void;
  onVolumeChange: (percent: number) => void;
  onTestSpeaker: () => void;
  onTestNeuralVoice: () => void;
  onUpdateConfig: (patch: Record<string, unknown>) => Promise<void>;
  onProbeOllama: () => Promise<void>;
  onAddMemory: (text: string, tag: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onClearDiary: () => void;
}

const GEMINI_VOICES = ['Fola', 'Puck', 'Fenrir', 'Charon', 'Kore', 'Aoede', 'Zephyr', 'Orus'];
const EDGE_VOICES = [
  { id: 'pt-BR-AntonioNeural', label: 'Antônio (PT-BR Masculina Neural)' },
  { id: 'pt-BR-ThalitaMultilingualNeural', label: 'Thalita (PT-BR Multilíngue Neural)' },
  { id: 'pt-BR-FranciscaNeural', label: 'Francisca (PT-BR Feminina Neural)' },
];

export const RightTabs: React.FC<RightTabsProps> = ({
  messages,
  config,
  memories,
  ollama,
  inputDevices,
  outputDevices,
  selectedMicId,
  selectedOutputId,
  volumePercent,
  inputLevel,
  onSelectMicDevice,
  onSelectOutputDevice,
  onRefreshAudioDevices,
  onVolumeChange,
  onTestSpeaker,
  onTestNeuralVoice,
  onUpdateConfig,
  onProbeOllama,
  onAddMemory,
  onDeleteMemory,
  onClearDiary,
}) => {
  const [tab, setTab] = useState<RightTabId>('chat');
  const [newKey, setNewKey] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [newMemText, setNewMemText] = useState('');
  const [newMemTag, setNewMemTag] = useState('geral');
  const [f8Draft, setF8Draft] = useState(config.f8Prompt);
  const [ollamaUrlDraft, setOllamaUrlDraft] = useState(config.ollamaUrl);
  const [ollamaTextDraft, setOllamaTextDraft] = useState(config.ollamaTextModel);
  const [ollamaVisionDraft, setOllamaVisionDraft] = useState(config.ollamaVisionModel);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setF8Draft(config.f8Prompt);
    setOllamaUrlDraft(config.ollamaUrl);
    setOllamaTextDraft(config.ollamaTextModel);
    setOllamaVisionDraft(config.ollamaVisionModel);
  }, [config.f8Prompt, config.ollamaUrl, config.ollamaTextModel, config.ollamaVisionModel]);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, tab]);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(''), 2600);
  };

  const handleSaveApiKey = async () => {
    if (!newKey.trim()) return;
    await onUpdateConfig({ geminiApiKey: newKey.trim() });
    setNewKey('');
    flashSaved('Chave Gemini salva!');
  };

  const handleAddMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemText.trim()) return;
    await onAddMemory(newMemText.trim(), newMemTag);
    setNewMemText('');
  };

  return (
    <section className="panel" style={{ height: '100%' }}>
      <div className="tabs-header" role="tablist">
        {(
          [
            ['chat', 'Chat'],
            ['audio', 'Áudio'],
            ['habilidades', 'Habilidades'],
            ['memoria', 'Memória'],
            ['apis', 'APIs'],
            ['ajustes', 'Ajustes'],
          ] as Array<[RightTabId, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="tab-body">
        {/* TAB 1: CHAT */}
        {tab === 'chat' && (
          <div className="chat-feed">
            {messages.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', color: '#7c6d62', fontSize: 12 }}>
                Fale no microfone, aperte <strong>F8</strong> ou digite no campo abaixo para conversar.
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`chat-bubble ${m.role}`}>
                  <div>{m.text}</div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>
        )}

        {/* TAB 2: ÁUDIO (150% Boost + Mic/Speaker Selectors) */}
        {tab === 'audio' && (
          <>
            <div className="field-card">
              <div className="field-label">
                <span>Microfone de Entrada</span>
                <button type="button" className="icon-btn" onClick={onRefreshAudioDevices} title="Atualizar lista">
                  <RefreshCw size={12} />
                </button>
              </div>
              <select
                className="field-select"
                value={selectedMicId}
                onChange={(e) => onSelectMicDevice(e.target.value)}
              >
                <option value="">Padrão do Windows</option>
                {inputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Microfone (${d.deviceId.slice(0, 8)})`}
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, color: '#7c6d62' }}>Sinal ao vivo</span>
                <div className="vu-track" style={{ flex: 1 }}>
                  <div className="vu-fill" style={{ width: `${Math.round(inputLevel * 100)}%` }} />
                </div>
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Saída de Áudio (Fone / Caixa)</span>
              </div>
              <select
                className="field-select"
                value={selectedOutputId}
                onChange={(e) => onSelectOutputDevice(e.target.value)}
              >
                <option value="">Padrão do Windows</option>
                {outputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Saída (${d.deviceId.slice(0, 8)})`}
                  </option>
                ))}
              </select>

              <div className="field-label" style={{ marginTop: 6 }}>
                <span>Volume / Ganho (até 150%)</span>
                <strong style={{ color: '#f26b3a' }}>{volumePercent}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                step={5}
                value={volumePercent}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="range-slider"
              />

              <div className="btn-row">
                <button type="button" className="small-btn" onClick={onTestSpeaker}>
                  <Volume2 size={13} />
                  <span>Testar Som</span>
                </button>
                <button type="button" className="small-btn primary" onClick={onTestNeuralVoice}>
                  <span>Testar Voz PT-BR</span>
                </button>
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Voz Gemini Live</span>
              </div>
              <select
                className="field-select"
                value={config.geminiVoiceName}
                onChange={(e) => void onUpdateConfig({ geminiVoiceName: e.target.value })}
              >
                {GEMINI_VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v} {v === 'Fola' ? '(padrão gemini-live-1)' : ''}
                  </option>
                ))}
              </select>

              <div className="field-label" style={{ marginTop: 4 }}>
                <span>Voz Fallback Local (Edge-TTS Neural)</span>
              </div>
              <select
                className="field-select"
                value={config.edgeTtsVoice}
                onChange={(e) => void onUpdateConfig({ edgeTtsVoice: e.target.value })}
              >
                {EDGE_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {/* TAB 3: HABILIDADES */}
        {tab === 'habilidades' && (
          <>
            <div className="field-card">
              <div className="field-label">
                <span>Busca no Google ao Vivo</span>
                <input
                  type="checkbox"
                  checked={config.googleSearchEnabled}
                  onChange={(e) => void onUpdateConfig({ googleSearchEnabled: e.target.checked })}
                />
              </div>
              <div style={{ fontSize: 12, color: '#a8998d' }}>
                Permite ao Gemini Live pesquisar fatos, preços, patches de jogos e placas na hora.
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>FPS da Visão ao Vivo</span>
                <strong>{config.visionFps} FPS</strong>
              </div>
              <select
                className="field-select"
                value={String(config.visionFps)}
                onChange={(e) => void onUpdateConfig({ visionFps: Number(e.target.value) })}
              >
                <option value="0.5">0.5 FPS (econômico — 1 frame a cada 2s)</option>
                <option value="1">1 FPS (padrão ideal para Gemini Live)</option>
                <option value="2">2 FPS (rápido para jogos de ação)</option>
              </select>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Intervalo do FALA SOZINHO</span>
                <strong>{config.speakAloneCooldownSec}s</strong>
              </div>
              <input
                type="range"
                min={6}
                max={45}
                step={1}
                value={config.speakAloneCooldownSec}
                onChange={(e) => void onUpdateConfig({ speakAloneCooldownSec: Number(e.target.value) })}
                className="range-slider"
              />
              <div style={{ fontSize: 11, color: '#7c6d62' }}>
                Comandos de voz aceitos: <em>"fala sozinho"</em>, <em>"para de falar sozinho"</em>, <em>"ativa modo jogo"</em>.
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Prompt padrão do ANALISA AGORA (F8)</span>
              </div>
              <textarea
                className="field-textarea"
                value={f8Draft}
                onChange={(e) => setF8Draft(e.target.value)}
              />
              <button
                type="button"
                className="small-btn primary"
                onClick={async () => {
                  await onUpdateConfig({ f8Prompt: f8Draft.trim() });
                  flashSaved('Prompt do F8 atualizado!');
                }}
              >
                Salvar Prompt F8
              </button>
            </div>
          </>
        )}

        {/* TAB 4: MEMÓRIA */}
        {tab === 'memoria' && (
          <>
            <form className="field-card" onSubmit={handleAddMemorySubmit}>
              <div className="field-label">
                <span>Adicionar Memória Permanente</span>
              </div>
              <input
                type="text"
                className="field-input"
                placeholder="Ex.: Meu elo no xadrez é 1200, jogo Roblox Studio..."
                value={newMemText}
                onChange={(e) => setNewMemText(e.target.value)}
              />
              <div className="btn-row">
                <select
                  className="field-select"
                  style={{ width: 120 }}
                  value={newMemTag}
                  onChange={(e) => setNewMemTag(e.target.value)}
                >
                  <option value="geral">geral</option>
                  <option value="jogo">jogo</option>
                  <option value="perfil">perfil</option>
                  <option value="projeto">projeto</option>
                </select>
                <button type="submit" className="small-btn primary">
                  <Plus size={13} />
                  <span>Guardar</span>
                </button>
              </div>
            </form>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {memories.map((item) => (
                <div key={item.id} className="memory-item">
                  <div>
                    <span className="memory-tag">{item.tag}</span>
                    <div style={{ color: '#e7dcd2', lineHeight: 1.4 }}>{item.text}</div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void onDeleteMemory(item.id)}
                    title="Remover memória"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* TAB 5: APIs (Gemini Live + RTX 5050 Ollama Fallback) */}
        {tab === 'apis' && (
          <>
            <div className="field-card">
              <div className="field-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <KeyRound size={12} color="#f26b3a" />
                  Google Gemini API Key
                </span>
                <span style={{ color: config.hasGeminiApiKey ? '#22c55e' : '#f59e0b' }}>
                  {config.hasGeminiApiKey ? config.geminiApiKeyMask : 'NÃO CONFIGURADA'}
                </span>
              </div>
              <input
                type="password"
                className="field-input"
                placeholder="Cole sua GEMINI_API_KEY (AIza...)"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
              />
              <div className="btn-row">
                <button type="button" className="small-btn primary" onClick={handleSaveApiKey}>
                  <Check size={13} />
                  <span>Salvar Chave</span>
                </button>
                {config.hasGeminiApiKey && (
                  <button
                    type="button"
                    className="small-btn"
                    onClick={() => void onUpdateConfig({ geminiApiKey: '' })}
                  >
                    Remover
                  </button>
                )}
              </div>

              <div className="field-label" style={{ marginTop: 6 }}>
                <span>Modelo Gemini Live (v1beta)</span>
              </div>
              <select
                className="field-select"
                value={config.geminiLiveModel}
                onChange={(e) =>
                  void onUpdateConfig({ geminiLiveModel: e.target.value as GeminiLiveModelId })
                }
              >
                <option value="gemini-live-1">gemini-live-1 (Paid tier — padrão + fallback automático)</option>
                <option value="gemini-4-live">gemini-4-live (Free tier — sem custo)</option>
              </select>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Cpu size={12} color="#f59e0b" />
                  Fallback Local RTX 5050 (Ollama)
                </span>
                <span style={{ color: ollama.online ? '#22c55e' : '#7c6d62' }}>
                  {ollama.online ? `ONLINE (${ollama.models.length} modelos)` : 'OFFLINE'}
                </span>
              </div>

              <input
                type="text"
                className="field-input"
                value={ollamaUrlDraft}
                onChange={(e) => setOllamaUrlDraft(e.target.value)}
                placeholder="http://127.0.0.1:11434"
              />
              <div className="field-label">
                <span>Modelo Texto Local</span>
              </div>
              <input
                type="text"
                className="field-input"
                value={ollamaTextDraft}
                onChange={(e) => setOllamaTextDraft(e.target.value)}
              />
              <div className="field-label">
                <span>Modelo Visão Local (F8 offline)</span>
              </div>
              <input
                type="text"
                className="field-input"
                value={ollamaVisionDraft}
                onChange={(e) => setOllamaVisionDraft(e.target.value)}
              />
              <div className="btn-row">
                <button
                  type="button"
                  className="small-btn primary"
                  onClick={async () => {
                    await onUpdateConfig({
                      ollamaUrl: ollamaUrlDraft,
                      ollamaTextModel: ollamaTextDraft,
                      ollamaVisionModel: ollamaVisionDraft,
                    });
                    await onProbeOllama();
                    flashSaved('Configurações Ollama salvas!');
                  }}
                >
                  Salvar & Testar Ollama
                </button>
              </div>
              {ollama.models.length > 0 && (
                <div style={{ fontSize: 11, color: '#a8998d', fontFamily: 'var(--font-mono)' }}>
                  Instalados: {ollama.models.join(', ')}
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 6: AJUSTES */}
        {tab === 'ajustes' && (
          <>
            <div className="field-card">
              <div className="field-label">
                <span>Atalhos Globais (Electron Desktop)</span>
              </div>
              <div style={{ fontSize: 12, color: '#a8998d', lineHeight: 1.65 }}>
                <div>
                  <strong style={{ color: '#f26b3a' }}>F8</strong> — ANALISA AGORA (captura e lê sua tela até dentro de jogos)
                </div>
                <div>
                  <strong style={{ color: '#f26b3a' }}>Alt + J</strong> — Alterna entre Painel 3 Colunas e Mini Orbe flutuante
                </div>
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Watchdog "Vigia" (Auto-Restart)</span>
              </div>
              <div style={{ fontSize: 12, color: '#a8998d', lineHeight: 1.55 }}>
                Rode <code style={{ color: '#f5efe9' }}>npm run vigia</code> para manter o servidor{' '}
                <code style={{ color: '#f5efe9' }}>localhost:3945</code> protegido com reinício automático em menos de 3s se cair.
              </div>
            </div>

            <div className="field-card">
              <div className="field-label">
                <span>Manutenção</span>
              </div>
              <button type="button" className="small-btn" onClick={onClearDiary}>
                <Trash2 size={13} />
                <span>Limpar Diário de Bordo</span>
              </button>
            </div>

            <div className="field-card" style={{ borderColor: 'rgba(242, 107, 58, 0.35)' }}>
              <div className="field-label">
                <span>Assinatura Oficial</span>
                <strong style={{ color: '#f26b3a' }}>CRAUDE v1.0</strong>
              </div>
              <div style={{ fontSize: 12, color: '#e7dcd2', lineHeight: 1.5 }}>
                Criado e assinado por <strong>Mendes</strong> — 100% TypeScript, Node.js, React & Electron.
              </div>
            </div>
          </>
        )}

        {savedNotice && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(34,197,94,0.14)',
              border: '1px solid rgba(34,197,94,0.45)',
              color: '#bbf7d0',
              fontSize: 12,
              textAlign: 'center',
            }}
          >
            {savedNotice}
          </div>
        )}
      </div>
    </section>
  );
};
