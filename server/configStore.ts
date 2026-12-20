import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import type { PersonalityId } from './personalities.js';

const ROOT_DIR = process.cwd();
dotenv.config({ path: path.join(ROOT_DIR, '.env') });

export type GeminiLiveModelId = 'gemini-live-1' | 'gemini-4-live';

export interface CloudConfig {
  port: number;
  host: string;
  geminiApiKey: string;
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

export interface PublicCloudConfig extends Omit<CloudConfig, 'geminiApiKey'> {
  hasGeminiApiKey: boolean;
  geminiApiKeyMask: string;
}

const DEFAULT_WHISPER_CLI = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'scratch',
  'jarvis-personal-assistant',
  'server',
  'bin',
  'whisper',
  'Release',
  'whisper-cli.exe'
);
const DEFAULT_WHISPER_MODEL = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'scratch',
  'jarvis-personal-assistant',
  'server',
  'bin',
  'whisper',
  'ggml-base.bin'
);

function parseModel(val: string | undefined): GeminiLiveModelId {
  return val === 'gemini-4-live' ? 'gemini-4-live' : 'gemini-live-1';
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '••••••••';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

export class ConfigStore {
  private readonly filePath: string;
  private config: CloudConfig;

  constructor(dataDir = path.join(ROOT_DIR, 'data')) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'config.json');
    this.config = this.load();
  }

  private defaults(): CloudConfig {
    const port = Number.parseInt(process.env.PORT ?? '3945', 10);
    return {
      port: Number.isFinite(port) ? port : 3945,
      host: process.env.HOST || '127.0.0.1',
      geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
      geminiLiveModel: parseModel(process.env.GEMINI_LIVE_MODEL),
      geminiVoiceName: (process.env.GEMINI_VOICE_NAME || 'Fola').trim(),
      googleSearchEnabled: true,
      proactiveVideoEnabled: true,
      ollamaUrl: (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').trim().replace(/\/+$/, ''),
      ollamaTextModel: (process.env.OLLAMA_TEXT_MODEL || 'qwen3:8b').trim(),
      ollamaVisionModel: (process.env.OLLAMA_VISION_MODEL || 'qwen2.5vl:7b').trim(),
      edgeTtsVoice: (process.env.EDGE_TTS_VOICE || 'pt-BR-ThalitaMultilingualNeural').trim(),
      whisperCliPath: (
        process.env.WHISPER_CLI_PATH || (fs.existsSync(DEFAULT_WHISPER_CLI) ? DEFAULT_WHISPER_CLI : '')
      ).trim(),
      whisperModelPath: (
        process.env.WHISPER_MODEL_PATH || (fs.existsSync(DEFAULT_WHISPER_MODEL) ? DEFAULT_WHISPER_MODEL : '')
      ).trim(),
      personalityId: 'cloud',
      safeMode: false,
      gameMode: false,
      speakAlone: false,
      speakAloneCooldownSec: 14,
      visionFps: 1,
      autoMemoryEnabled: true,
      f8Prompt:
        'Olhe exatamente para o que está na minha tela agora e me dê a análise direta, o ponto mais importante ou a melhor ação/jogada em poucas frases.',
    };
  }

  private load(): CloudConfig {
    const base = this.defaults();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<CloudConfig>;
        return {
          ...base,
          ...raw,
          geminiApiKey: (raw.geminiApiKey ?? base.geminiApiKey).trim(),
          geminiLiveModel: parseModel(raw.geminiLiveModel ?? base.geminiLiveModel),
          ollamaUrl: (raw.ollamaUrl ?? base.ollamaUrl).trim().replace(/\/+$/, ''),
        };
      }
    } catch {
      // Fall back to defaults if JSON is corrupted
    }
    this.save(base);
    return base;
  }

  private save(next: CloudConfig): void {
    fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2) + '\n', 'utf-8');
  }

  public get(): CloudConfig {
    return { ...this.config };
  }

  public getPublic(): PublicCloudConfig {
    const { geminiApiKey, ...rest } = this.config;
    return {
      ...rest,
      hasGeminiApiKey: Boolean(geminiApiKey),
      geminiApiKeyMask: maskKey(geminiApiKey),
    };
  }

  public update(patch: Partial<CloudConfig>): CloudConfig {
    const next: CloudConfig = {
      ...this.config,
      ...patch,
    };
    if (typeof patch.geminiApiKey === 'string') {
      next.geminiApiKey = patch.geminiApiKey.trim();
    }
    if (typeof patch.ollamaUrl === 'string') {
      next.ollamaUrl = patch.ollamaUrl.trim().replace(/\/+$/, '');
    }
    if (patch.geminiLiveModel) {
      next.geminiLiveModel = parseModel(patch.geminiLiveModel);
    }
    if (typeof patch.speakAloneCooldownSec === 'number') {
      next.speakAloneCooldownSec = Math.max(5, Math.min(120, Math.round(patch.speakAloneCooldownSec)));
    }
    if (typeof patch.visionFps === 'number') {
      next.visionFps = Math.max(0.25, Math.min(2, patch.visionFps));
    }
    this.config = next;
    this.save(next);
    return this.get();
  }
}
