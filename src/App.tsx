import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, X } from 'lucide-react';
import { HeaderBar } from './components/HeaderBar';
import { VisionPanel } from './components/VisionPanel';
import { DiaryLog } from './components/DiaryLog';
import { CenterStage } from './components/CenterStage';
import { RightTabs } from './components/RightTabs';
import { MiniOrbHud } from './components/MiniOrbHud';
import { CloudWsClient, type WsConnectionStatus, type WsMessage } from './services/wsClient';
import { CloudAudioEngine } from './services/audioEngine';
import { ScreenCaptureController } from './services/screenCapture';
import type {
  ChatBubble,
  DesktopCaptureSource,
  DiaryEntry,
  MemoryItem,
  PersonalityId,
  RuntimeState,
} from './types';

function resolveApiBase(): string {
  if (window.location.protocol === 'file:') {
    return 'http://127.0.0.1:3945';
  }
  return '';
}

function resolveWsUrl(): string {
  if (window.location.protocol === 'file:') {
    return 'ws://127.0.0.1:3945/ws';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

const DEFAULT_STATE: RuntimeState = {
  engineState: 'sleeping',
  activeGeminiModel: 'gemini-live-1',
  config: {
    port: 3945,
    host: '127.0.0.1',
    hasGeminiApiKey: false,
    geminiApiKeyMask: '',
    geminiLiveModel: 'gemini-live-1',
    geminiVoiceName: 'Fola',
    googleSearchEnabled: true,
    proactiveVideoEnabled: true,
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaTextModel: 'qwen3:8b',
    ollamaVisionModel: 'qwen2.5vl:7b',
    edgeTtsVoice: 'pt-BR-AntonioNeural',
    whisperCliPath: '',
    whisperModelPath: '',
    personalityId: 'cloud',
    safeMode: false,
    gameMode: false,
    speakAlone: false,
    speakAloneCooldownSec: 14,
    visionFps: 1,
    autoMemoryEnabled: true,
    f8Prompt:
      'Olhe exatamente para o que está na minha tela agora e me dê a análise direta, o ponto mais importante ou a melhor ação/jogada em poucas frases.',
  },
  personalities: [
    { id: 'cloud', label: 'Craude', tagline: 'Rápida, esperta e visão afiada', accentColor: '#f26b3a', defaultVoice: 'Fola' },
    { id: 'parceiro', label: 'Parceiro', tagline: 'Amigão de call no Discord', accentColor: '#f59e0b', defaultVoice: 'Puck' },
    { id: 'caos', label: 'Coisa Ruim', tagline: 'Sarcástico e rápido no gatilho', accentColor: '#ef4444', defaultVoice: 'Fenrir' },
    { id: 'amorosa', label: 'Amorosa', tagline: 'Carinhosa, provocante e voz feminina', accentColor: '#f472b6', defaultVoice: 'Aoede' },
    { id: 'arquiteto', label: 'Arquiteto', tagline: 'Engenheiro sênior cirúrgico', accentColor: '#38bdf8', defaultVoice: 'Charon' },
  ],
  activeWindowTitle: '',
  frameCount: 0,
  speechCount: 0,
  liveSinceTs: null,
  uptimeSec: 0,
  serverUptimeSec: 0,
  visionActive: false,
  visionPaused: false,
  micListening: false,
  currentQuote: 'Clique em LIGAR ou aperte F8 para ativar o cérebro e a visão de tela.',
  lastUserSaid: '',
  ollama: {
    online: false,
    url: 'http://127.0.0.1:11434',
    models: [],
    visionModels: [],
    recommendedTextModel: null,
    recommendedVisionModel: null,
  },
};

export const App: React.FC = () => {
  const apiBase = useMemo(() => resolveApiBase(), []);

  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [state, setState] = useState<RuntimeState>(DEFAULT_STATE);
  const [diary, setDiary] = useState<DiaryEntry[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [windowMode, setWindowMode] = useState<'dashboard' | 'orb'>('dashboard');

  // Native Vision states (zero WebRTC)
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [visionActive, setVisionActive] = useState(false);
  const [sourceLabel, setSourceLabel] = useState('');
  const [localVisionPaused, setLocalVisionPaused] = useState(false);
  const [localMicOn, setLocalMicOn] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [lastMotionScore, setLastMotionScore] = useState(0);
  const [f8Flashing, setF8Flashing] = useState(false);
  const [liveUptimeSec, setLiveUptimeSec] = useState(0);

  // Audio device settings
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState(() => localStorage.getItem('jarvisCloud.micId') || '');
  const [selectedOutputId, setSelectedOutputId] = useState(() => localStorage.getItem('jarvisCloud.outId') || '');
  const [volumePercent, setVolumePercent] = useState(() => {
    const saved = Number(localStorage.getItem('jarvisCloud.vol') || '100');
    return Number.isFinite(saved) ? Math.max(0, Math.min(150, saved)) : 100;
  });

  // Optional window source picker in Electron
  const [pickerSources, setPickerSources] = useState<DesktopCaptureSource[] | null>(null);

  const wsRef = useRef<CloudWsClient | null>(null);
  const audioRef = useRef<CloudAudioEngine | null>(null);
  const captureRef = useRef<ScreenCaptureController | null>(null);
  const stateRef = useRef<RuntimeState>(state);
  stateRef.current = state;

  const triggerF8Flash = useCallback(() => {
    setF8Flashing(true);
    window.setTimeout(() => setF8Flashing(false), 680);
  }, []);

  useEffect(() => {
    if (!state.liveSinceTs) {
      setLiveUptimeSec(0);
      return;
    }
    const tick = () => {
      setLiveUptimeSec(Math.max(0, Math.floor((Date.now() - (state.liveSinceTs ?? Date.now())) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [state.liveSinceTs]);

  const refreshAudioDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setInputDevices(devices.filter((d) => d.kind === 'audioinput'));
      setOutputDevices(devices.filter((d) => d.kind === 'audiooutput'));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshAudioDevices();
    const onChange = () => void refreshAudioDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
  }, [refreshAudioDevices]);

  // Initialize Audio Engine
  useEffect(() => {
    const engine = new CloudAudioEngine({
      onPcmChunk: (audioBase64, sampleRate) => {
        wsRef.current?.send({ type: 'audio_chunk', audioBase64, sampleRate });
      },
      onTurnEnd: () => {
        wsRef.current?.send({ type: 'audio_turn_end' });
      },
      onInputLevel: (rms) => setInputLevel(rms),
      onOutputLevel: (rms) => setOutputLevel(rms),
      onSpeakingChange: (speaking) => setIsSpeaking(speaking),
    });
    engine.setVolumePercent(volumePercent);
    if (selectedOutputId) {
      void engine.setOutputDevice(selectedOutputId);
    }
    audioRef.current = engine;
    return () => {
      engine.dispose();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize Direct Native Screen Capture Controller
  useEffect(() => {
    const ctrl = new ScreenCaptureController((frame) => {
      setPreviewDataUrl(frame.previewDataUrl);
      setSourceLabel(frame.label);
      setLastMotionScore(frame.diffScore);
      wsRef.current?.send({
        type: 'video_frame',
        jpegBase64: frame.jpegBase64,
        diffScore: frame.diffScore,
      });
    }, apiBase);
    captureRef.current = ctrl;
    return () => {
      ctrl.stop();
      captureRef.current = null;
    };
  }, [apiBase]);

  useEffect(() => {
    if (captureRef.current?.isActive()) {
      captureRef.current.restartLoop(state.config.visionFps);
    }
  }, [state.config.visionFps]);

  const startMainScreenVision = useCallback(async (sourceId?: string, label?: string) => {
    const ok = await captureRef.current?.startNative({
      sourceId,
      label: label || 'Tela Principal',
      fps: stateRef.current.config.visionFps,
    });
    if (ok) {
      setVisionActive(true);
      setLocalVisionPaused(false);
      setSourceLabel(captureRef.current?.getSourceLabel() || label || 'Tela Principal');
      wsRef.current?.send({ type: 'vision_state', active: true, paused: false });
    }
    return Boolean(ok);
  }, []);

  const openSourcePicker = useCallback(async () => {
    if (window.jarvisCloudDesktop) {
      const sources = await window.jarvisCloudDesktop.listCaptureSources();
      setPickerSources(sources);
      return;
    }
    await startMainScreenVision();
  }, [startMainScreenVision]);

  const selectElectronSource = useCallback(
    async (source: DesktopCaptureSource) => {
      setPickerSources(null);
      await startMainScreenVision(source.id, source.name);
    },
    [startMainScreenVision]
  );

  const stopScreenCapture = useCallback(() => {
    captureRef.current?.stop();
    setVisionActive(false);
    setPreviewDataUrl(null);
    setSourceLabel('');
    setLocalVisionPaused(false);
    wsRef.current?.send({ type: 'vision_state', active: false, paused: false });
  }, []);

  // ANALISA AGORA (F8) — always works in 1 keypress!
  const handleAnalyzeNow = useCallback(
    async (customPrompt?: string) => {
      triggerF8Flash();

      if (!captureRef.current?.isActive()) {
        await startMainScreenVision();
      }

      const snap = await captureRef.current?.captureSnapshot(true);
      if (snap) {
        setPreviewDataUrl(snap.previewDataUrl);
        setVisionActive(true);
      }
      wsRef.current?.send({
        type: 'analyze_now',
        jpegBase64: snap?.jpegBase64,
        prompt: customPrompt,
      });
    },
    [startMainScreenVision, triggerF8Flash]
  );

  const handleWsMessage = useCallback(
    (msg: WsMessage) => {
      switch (msg.type) {
        case 'init': {
          if (msg.state) setState(msg.state as RuntimeState);
          if (Array.isArray(msg.diary)) setDiary(msg.diary as DiaryEntry[]);
          if (Array.isArray(msg.memories)) setMemories(msg.memories as MemoryItem[]);
          break;
        }
        case 'state_sync': {
          if (msg.state) setState(msg.state as RuntimeState);
          break;
        }
        case 'active_window': {
          const title = String(msg.title ?? '');
          setState((prev) => ({ ...prev, activeWindowTitle: title }));
          break;
        }
        case 'native_frame_preview': {
          const b64 = String(msg.jpegBase64 ?? '');
          if (b64) {
            setPreviewDataUrl(`data:image/jpeg;base64,${b64}`);
            setVisionActive(true);
          }
          break;
        }
        case 'diary_entry': {
          const entry = msg.entry as DiaryEntry | undefined;
          if (entry) {
            setDiary((prev) => [...prev.slice(-249), entry]);
          }
          break;
        }
        case 'diary_cleared': {
          setDiary([]);
          break;
        }
        case 'memories_updated': {
          if (Array.isArray(msg.memories)) {
            setMemories(msg.memories as MemoryItem[]);
          }
          break;
        }
        case 'user_transcript': {
          const text = String(msg.text ?? '');
          const isFinal = Boolean(msg.isFinal);
          setState((prev) => ({ ...prev, lastUserSaid: text }));
          if (isFinal && text.trim()) {
            setMessages((prev) => [
              ...prev.slice(-80),
              {
                id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                role: 'user',
                text: text.trim(),
                timestamp: String(msg.timestamp ?? new Date().toISOString()),
              },
            ]);
          }
          break;
        }
        case 'assistant_text': {
          const turnId = String(msg.turnId ?? `a_${Date.now()}`);
          const fullText = String(msg.fullText ?? '');
          const isFinal = Boolean(msg.isFinal);
          if (fullText) {
            setState((prev) => ({ ...prev, currentQuote: fullText }));
            setMessages((prev) => {
              const idx = prev.findIndex((m) => m.id === turnId);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = { ...copy[idx], text: fullText, streaming: !isFinal };
                return copy;
              }
              return [
                ...prev.slice(-80),
                {
                  id: turnId,
                  role: 'assistant',
                  text: fullText,
                  timestamp: String(msg.timestamp ?? new Date().toISOString()),
                  streaming: !isFinal,
                },
              ];
            });
          }
          break;
        }
        case 'assistant_audio': {
          const b64 = String(msg.audioBase64 ?? '');
          const mime = String(msg.mimeType ?? 'audio/pcm;rate=24000');
          const sr = typeof msg.sampleRate === 'number' ? msg.sampleRate : 24000;
          if (b64) {
            void audioRef.current?.playServerAudio(b64, mime, sr);
          }
          break;
        }
        case 'assistant_interrupted': {
          audioRef.current?.stopPlayback();
          break;
        }
        case 'f8_flash': {
          triggerF8Flash();
          break;
        }
      }
    },
    [triggerF8Flash]
  );

  useEffect(() => {
    const client = new CloudWsClient(resolveWsUrl(), {
      onStatus: setWsStatus,
      onMessage: handleWsMessage,
    });
    wsRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      wsRef.current = null;
    };
  }, [handleWsMessage]);

  const handleToggleMic = useCallback(async () => {
    if (localMicOn) {
      audioRef.current?.stopMic();
      setLocalMicOn(false);
      wsRef.current?.send({ type: 'mic_state', listening: false });
      return;
    }
    const ok = await audioRef.current?.startMic(selectedMicId || undefined);
    if (ok) {
      setLocalMicOn(true);
      wsRef.current?.send({ type: 'mic_state', listening: true });
      void refreshAudioDevices();
    }
  }, [localMicOn, selectedMicId, refreshAudioDevices]);

  const handleShutUp = useCallback(() => {
    audioRef.current?.stopPlayback();
    wsRef.current?.send({ type: 'shut_up' });
  }, []);

  const setAppWindowMode = useCallback((mode: 'dashboard' | 'orb') => {
    setWindowMode(mode);
    window.jarvisCloudDesktop?.setWindowMode(mode);
  }, []);

  useEffect(() => {
    const bridge = window.jarvisCloudDesktop;
    if (!bridge) return;
    const offF8 = bridge.onHotkeyF8(() => void handleAnalyzeNow());
    const offMode = bridge.onWindowModeChanged((mode) => setWindowMode(mode));
    const offTray = bridge.onTrayAction((action) => {
      if (action === 'shut_up') handleShutUp();
      if (action === 'reconnect') wsRef.current?.send({ type: 'reconnect_brain' });
      if (action === 'toggle_mic') void handleToggleMic();
    });
    return () => {
      offF8();
      offMode();
      offTray();
    };
  }, [handleAnalyzeNow, handleShutUp, handleToggleMic]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        void handleAnalyzeNow();
      } else if (e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAppWindowMode(windowMode === 'orb' ? 'dashboard' : 'orb');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAnalyzeNow, setAppWindowMode, windowMode]);

  const updateConfig = useCallback(
    async (patch: Record<string, unknown>) => {
      await fetch(`${apiBase}/api/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    },
    [apiBase]
  );

  // 1-Click LIGAR: connects Gemini Live + starts Mic + starts Native Screen Vision automatically!
  const handleTogglePower = useCallback(async () => {
    const isOn = state.engineState === 'gemini_live' || state.engineState === 'ollama_local';
    if (isOn) {
      audioRef.current?.stopMic();
      audioRef.current?.stopPlayback();
      setLocalMicOn(false);
      stopScreenCapture();
      wsRef.current?.send({ type: 'mic_state', listening: false });
      wsRef.current?.send({ type: 'power_off' });
      return;
    }

    if (!captureRef.current?.isActive()) {
      void startMainScreenVision();
    }

    wsRef.current?.send({ type: 'power_on' });

    if (!localMicOn) {
      const ok = await audioRef.current?.startMic(selectedMicId || undefined);
      if (ok) {
        setLocalMicOn(true);
        wsRef.current?.send({ type: 'mic_state', listening: true });
        void refreshAudioDevices();
      }
    }
  }, [state.engineState, localMicOn, selectedMicId, refreshAudioDevices, startMainScreenVision, stopScreenCapture]);

  const handleTogglePauseVision = useCallback(() => {
    const next = !localVisionPaused;
    setLocalVisionPaused(next);
    captureRef.current?.setPaused(next);
    wsRef.current?.send({ type: 'vision_state', active: visionActive, paused: next });
  }, [localVisionPaused, visionActive]);

  const handleToggleLiveVision = useCallback(() => {
    if (!visionActive) {
      void startMainScreenVision();
      return;
    }
    if (localVisionPaused) {
      setLocalVisionPaused(false);
      captureRef.current?.setPaused(false);
      wsRef.current?.send({ type: 'vision_state', active: true, paused: false });
    } else {
      stopScreenCapture();
    }
  }, [visionActive, localVisionPaused, startMainScreenVision, stopScreenCapture]);

  const handleSendPrompt = useCallback(async (text: string, attachScreen = false) => {
    if (attachScreen && captureRef.current?.isActive()) {
      const snap = await captureRef.current.captureSnapshot(true);
      if (snap?.jpegBase64) {
        setPreviewDataUrl(snap.previewDataUrl);
        wsRef.current?.send({ type: 'video_frame', jpegBase64: snap.jpegBase64, diffScore: 0 });
      }
    }
    wsRef.current?.send({ type: 'user_text', text, attachScreen });
  }, []);

  const handleTestNeuralVoice = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'E aí Mendes, Craude na escuta. Áudio calibrado e pronto pro combate.',
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (data.audioBase64) {
        await audioRef.current?.playServerAudio(data.audioBase64, data.mimeType || 'audio/mpeg', 24000);
      }
    } catch {
      // ignore
    }
  }, [apiBase]);

  const activePersonality =
    state.personalities.find((p) => p.id === state.config.personalityId) ?? state.personalities[0];

  const activeModelLabel =
    state.engineState === 'gemini_live'
      ? state.activeGeminiModel
      : state.engineState === 'ollama_local'
        ? `RTX 5050 • ${state.ollama.recommendedTextModel ?? state.config.ollamaTextModel}`
        : state.config.hasGeminiApiKey
          ? state.config.geminiLiveModel
          : 'sem API key (configurar)';

  if (windowMode === 'orb') {
    if (window.jarvisCloudDesktop) {
      return (
        <MiniOrbHud
          engineState={state.engineState}
          personalityLabel={activePersonality.label}
          currentQuote={state.currentQuote}
          micListening={localMicOn}
          isSpeaking={isSpeaking}
          inputLevel={inputLevel}
          outputLevel={outputLevel}
          f8Flashing={f8Flashing}
          onAnalyzeNow={() => void handleAnalyzeNow()}
          onToggleMic={() => void handleToggleMic()}
          onShutUp={handleShutUp}
          onExpand={() => setAppWindowMode('dashboard')}
        />
      );
    }

    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          background: 'radial-gradient(circle at 80% 80%, rgba(242,107,58,0.12), #0e0c0a 60%)',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'fixed',
            right: 24,
            bottom: 24,
            width: 244,
            height: 276,
          }}
        >
          <MiniOrbHud
            engineState={state.engineState}
            personalityLabel={activePersonality.label}
            currentQuote={state.currentQuote}
            micListening={localMicOn}
            isSpeaking={isSpeaking}
            inputLevel={inputLevel}
            outputLevel={outputLevel}
            f8Flashing={f8Flashing}
            onAnalyzeNow={() => void handleAnalyzeNow()}
            onToggleMic={() => void handleToggleMic()}
            onShutUp={handleShutUp}
            onExpand={() => setAppWindowMode('dashboard')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cloud-shell">
      <HeaderBar
        engineState={state.engineState}
        activeModelLabel={activeModelLabel}
        personalities={state.personalities}
        activePersonality={state.config.personalityId}
        safeMode={state.config.safeMode}
        micListening={localMicOn}
        wsConnected={wsStatus === 'connected'}
        onSelectPersonality={(id: PersonalityId) => {
          wsRef.current?.send({ type: 'set_personality', personalityId: id });
        }}
        onToggleSafeMode={() => void updateConfig({ safeMode: !state.config.safeMode })}
        onTogglePower={() => void handleTogglePower()}
        onEnterOrbMode={() => setAppWindowMode('orb')}
      />

      <main className="cloud-grid">
        <div className="col-left">
          <VisionPanel
            previewDataUrl={previewDataUrl}
            visionActive={visionActive}
            visionPaused={localVisionPaused}
            visionFps={state.config.visionFps}
            frameCount={state.frameCount}
            uptimeSec={liveUptimeSec}
            speechCount={state.speechCount}
            activeWindowTitle={state.activeWindowTitle}
            sourceLabel={sourceLabel}
            f8Flashing={f8Flashing}
            onStartMainScreen={() => void startMainScreenVision()}
            onPickSource={() => void openSourcePicker()}
            onStopScreen={stopScreenCapture}
          />

          <DiaryLog
            entries={diary}
            onClear={() => void fetch(`${apiBase}/api/diary`, { method: 'DELETE' })}
          />
        </div>

        <CenterStage
          personalityLabel={activePersonality.label}
          currentQuote={state.currentQuote}
          lastUserSaid={state.lastUserSaid}
          isSpeaking={isSpeaking}
          micListening={localMicOn}
          visionActive={visionActive}
          visionPaused={localVisionPaused}
          gameMode={state.config.gameMode}
          speakAlone={state.config.speakAlone}
          googleSearchEnabled={state.config.googleSearchEnabled}
          inputLevel={inputLevel}
          outputLevel={outputLevel}
          lastMotionScore={lastMotionScore}
          onShutUp={handleShutUp}
          onTogglePauseVision={handleTogglePauseVision}
          onToggleMic={() => void handleToggleMic()}
          onReconnectBrain={() => wsRef.current?.send({ type: 'reconnect_brain' })}
          onAnalyzeNow={() => void handleAnalyzeNow()}
          onToggleGameMode={() => void updateConfig({ gameMode: !state.config.gameMode })}
          onToggleSpeakAlone={() => void updateConfig({ speakAlone: !state.config.speakAlone })}
          onToggleLiveVision={handleToggleLiveVision}
          onSendPrompt={(t, attach) => void handleSendPrompt(t, attach)}
        />

        <div className="col-right">
          <RightTabs
            messages={messages}
            config={state.config}
            memories={memories}
            ollama={state.ollama}
            inputDevices={inputDevices}
            outputDevices={outputDevices}
            selectedMicId={selectedMicId}
            selectedOutputId={selectedOutputId}
            volumePercent={volumePercent}
            inputLevel={inputLevel}
            onSelectMicDevice={(id) => {
              setSelectedMicId(id);
              localStorage.setItem('jarvisCloud.micId', id);
              if (localMicOn) {
                void audioRef.current?.startMic(id || undefined);
              }
            }}
            onSelectOutputDevice={(id) => {
              setSelectedOutputId(id);
              localStorage.setItem('jarvisCloud.outId', id);
              void audioRef.current?.setOutputDevice(id);
            }}
            onRefreshAudioDevices={() => void refreshAudioDevices()}
            onVolumeChange={(v) => {
              setVolumePercent(v);
              localStorage.setItem('jarvisCloud.vol', String(v));
              audioRef.current?.setVolumePercent(v);
            }}
            onTestSpeaker={() => void audioRef.current?.playTestTone()}
            onTestNeuralVoice={() => void handleTestNeuralVoice()}
            onUpdateConfig={updateConfig}
            onProbeOllama={async () => {
              await fetch(`${apiBase}/api/ollama/status`);
            }}
            onAddMemory={async (text, tag) => {
              await fetch(`${apiBase}/api/memories`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, tag }),
              });
            }}
            onDeleteMemory={async (id) => {
              await fetch(`${apiBase}/api/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
            }}
            onClearDiary={() => void fetch(`${apiBase}/api/diary`, { method: 'DELETE' })}
          />
        </div>
      </main>

      {pickerSources && (
        <div className="modal-backdrop" onClick={() => setPickerSources(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="panel-header">
              <div className="panel-title">
                <Monitor size={14} color="#f26b3a" />
                <span>ESCOLHER TELA OU JANELA PARA A CRAUDE VER</span>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPickerSources(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="source-grid">
              {pickerSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  className="source-tile"
                  onClick={() => void selectElectronSource(src)}
                >
                  <img src={src.thumbnailDataUrl} alt={src.name} />
                  <div className="source-tile-name" title={src.name}>
                    {src.kind === 'screen' ? '🖥️ ' : '🪟 '}
                    {src.name}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
