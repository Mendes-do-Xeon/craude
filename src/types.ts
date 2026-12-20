export type PersonalityId = 'cloud' | 'parceiro' | 'caos' | 'amorosa' | 'arquiteto';
export type GeminiLiveModelId = 'gemini-live-1' | 'gemini-4-live';
export type BrainEngineState = 'sleeping' | 'connecting' | 'gemini_live' | 'ollama_local';

export type DiaryCategory =
  | 'VOCE'
  | 'ELE'
  | 'VISAO'
  | 'JOGO'
  | 'BUSCA'
  | 'MEMORIA'
  | 'CODE'
  | 'SISTEMA'
  | 'VOZ';

export interface PersonalityProfile {
  id: PersonalityId;
  label: string;
  tagline: string;
  accentColor: string;
  defaultVoice: string;
}

export interface PublicCloudConfig {
  port: number;
  host: string;
  hasGeminiApiKey: boolean;
  geminiApiKeyMask: string;
  geminiLiveModel: GeminiLiveModelId;
  geminiVoiceName: string;
  googleSearchEnabled: boolean;
  proactiveVideoEnabled: boolean;
  ollamaUrl: string;
  ollamaTextModel: string;
  ollamaVisionModel: string;
  edgeTtsVoice: string;
  whisperCliPath: string;
  whisperModelPath: string;
  personalityId: PersonalityId;
  safeMode: boolean;
  gameMode: boolean;
  speakAlone: boolean;
  speakAloneCooldownSec: number;
  visionFps: number;
  autoMemoryEnabled: boolean;
  f8Prompt: string;
}

export interface OllamaStatus {
  online: boolean;
  url: string;
  models: string[];
  visionModels: string[];
  recommendedTextModel: string | null;
  recommendedVisionModel: string | null;
}

export interface RuntimeState {
  engineState: BrainEngineState;
  activeGeminiModel: GeminiLiveModelId;
  config: PublicCloudConfig;
  personalities: PersonalityProfile[];
  activeWindowTitle: string;
  frameCount: number;
  speechCount: number;
  liveSinceTs: number | null;
  uptimeSec: number;
  serverUptimeSec: number;
  visionActive: boolean;
  visionPaused: boolean;
  micListening: boolean;
  currentQuote: string;
  lastUserSaid: string;
  ollama: OllamaStatus;
}

export interface DiaryEntry {
  id: string;
  timestamp: string;
  category: DiaryCategory;
  text: string;
  meta?: Record<string, unknown>;
}

export interface MemoryItem {
  id: string;
  text: string;
  tag: string;
  createdAt: string;
}

export interface ChatBubble {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  streaming?: boolean;
}

export interface DesktopCaptureSource {
  id: string;
  name: string;
  thumbnailDataUrl: string;
  kind: 'screen' | 'window';
}

export interface NativeFrameCapture {
  ok: boolean;
  jpegBase64: string;
  label: string;
  width: number;
  height: number;
}

export interface JarvisCloudDesktopBridge {
  isElectron: true;
  setWindowMode: (mode: 'dashboard' | 'orb') => void;
  setAlwaysOnTop: (value: boolean) => void;
  listCaptureSources: () => Promise<DesktopCaptureSource[]>;
  captureNativeFrame: (sourceId?: string, highDetail?: boolean) => Promise<NativeFrameCapture | null>;
  showNotification: (title: string, body: string) => void;
  onHotkeyF8: (cb: () => void) => () => void;
  onWindowModeChanged: (cb: (mode: 'dashboard' | 'orb') => void) => () => void;
  onTrayAction: (cb: (action: string) => void) => () => void;
}

declare global {
  interface Window {
    jarvisCloudDesktop?: JarvisCloudDesktopBridge;
  }
}
