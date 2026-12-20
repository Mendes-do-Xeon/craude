import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { CloudConfig } from './configStore.js';

export interface OllamaStatus {
  online: boolean;
  url: string;
  models: string[];
  visionModels: string[];
  recommendedTextModel: string | null;
  recommendedVisionModel: string | null;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const VISION_HINTS = ['vl', 'vision', 'llava', 'minicpm', 'moondream', 'bakllava', 'gemma3', 'pixtral'];

function isVisionModelName(name: string): boolean {
  const lower = name.toLowerCase();
  return VISION_HINTS.some((hint) => lower.includes(hint));
}

export async function probeOllama(ollamaUrl: string): Promise<OllamaStatus> {
  try {
    const res = await fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      return {
        online: false,
        url: ollamaUrl,
        models: [],
        visionModels: [],
        recommendedTextModel: null,
        recommendedVisionModel: null,
      };
    }
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (json.models ?? [])
      .map((m) => m.name || '')
      .filter(Boolean);
    const visionModels = models.filter(isVisionModelName);
    return {
      online: true,
      url: ollamaUrl,
      models,
      visionModels,
      recommendedTextModel: models.find((m) => m.includes('qwen3')) ?? models[0] ?? null,
      recommendedVisionModel: visionModels[0] ?? null,
    };
  } catch {
    return {
      online: false,
      url: ollamaUrl,
      models: [],
      visionModels: [],
      recommendedTextModel: null,
      recommendedVisionModel: null,
    };
  }
}

export async function runOllamaChat(params: {
  config: CloudConfig;
  systemInstruction: string;
  history: ChatTurn[];
  userText: string;
  imageBase64?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; text: string; modelUsed: string; error?: string }> {
  const { config, systemInstruction, history, userText, imageBase64, signal } = params;
  const status = await probeOllama(config.ollamaUrl);
  if (!status.online) {
    return {
      ok: false,
      text: '',
      modelUsed: '',
      error: `Ollama offline em ${config.ollamaUrl}. Abra o Ollama ou configure sua GEMINI_API_KEY na aba APIs.`,
    };
  }

  let model = config.ollamaTextModel;
  let attachImage = Boolean(imageBase64);

  if (attachImage) {
    if (status.models.includes(config.ollamaVisionModel)) {
      model = config.ollamaVisionModel;
    } else if (status.recommendedVisionModel) {
      model = status.recommendedVisionModel;
    } else {
      // No vision model installed — still reply with text model and mention how to pull a vision model
      attachImage = false;
      model = status.models.includes(config.ollamaTextModel)
        ? config.ollamaTextModel
        : (status.recommendedTextModel ?? config.ollamaTextModel);
    }
  } else if (!status.models.includes(model) && status.recommendedTextModel) {
    model = status.recommendedTextModel;
  }

  const messages: Array<{ role: string; content: string; images?: string[] }> = [
    { role: 'system', content: systemInstruction },
    ...history.slice(-10).map((t) => ({ role: t.role, content: t.content })),
    {
      role: 'user',
      content:
        imageBase64 && !attachImage
          ? `${userText}\n\n[Nota: captura de tela recebida, mas nenhum modelo de visão está instalado no Ollama (ex.: execute "ollama pull qwen2.5vl:7b" para visão local na RTX 5050, ou configure sua GEMINI_API_KEY na aba APIs).]`
          : userText,
      ...(attachImage && imageBase64 ? { images: [imageBase64] } : {}),
    },
  ];

  try {
    const res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        messages,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        text: '',
        modelUsed: model,
        error: `Ollama HTTP ${res.status}: ${errBody.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const cleanText = (data.message?.content ?? '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();

    return {
      ok: Boolean(cleanText),
      text: cleanText || 'Não recebi texto de resposta do Ollama.',
      modelUsed: model,
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      modelUsed: model,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Generates expressive PT-BR neural audio using Edge-TTS (zero API key, zero Python).
 */
export async function synthesizeEdgeTts(
  text: string,
  voice = 'pt-BR-AntonioNeural'
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const clean = text
    .replace(/```[\s\S]*?```/g, ' código exibido na tela. ')
    .replace(/[*_`#>]/g, '')
    .replace(/https?:\/\/\S+/g, 'link na tela')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);

  if (!clean) return null;

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(clean);
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      audioStream.on('end', () => resolve());
      audioStream.on('error', reject);
    });
    const full = Buffer.concat(chunks);
    if (full.length < 100) return null;
    return {
      audioBase64: full.toString('base64'),
      mimeType: 'audio/mpeg',
    };
  } catch {
    return null;
  }
}

/**
 * Wraps raw 16kHz mono PCM16 into a WAV header buffer for whisper-cli.exe C++ STT.
 */
export function pcm16ToWav(pcm: Buffer, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Local C++ whisper.cpp STT (ZERO Python!) when Gemini Live is offline.
 */
export async function transcribeWithWhisperCpp(
  pcm16: Buffer,
  config: CloudConfig,
  sampleRate = 16000
): Promise<string | null> {
  if (!config.whisperCliPath || !config.whisperModelPath) return null;
  if (!fs.existsSync(config.whisperCliPath) || !fs.existsSync(config.whisperModelPath)) return null;
  if (pcm16.length < 6400) return null;

  const tmpWav = path.join(os.tmpdir(), `jarvis-cloud-${crypto.randomUUID().slice(0, 8)}.wav`);
  try {
    fs.writeFileSync(tmpWav, pcm16ToWav(pcm16, sampleRate));
    const text = await new Promise<string>((resolve) => {
      execFile(
        config.whisperCliPath,
        ['-m', config.whisperModelPath, '-f', tmpWav, '-l', 'pt', '--no-timestamps', '-nt'],
        { timeout: 15_000, windowsHide: true },
        (err, stdout) => {
          if (err || !stdout) {
            resolve('');
            return;
          }
          const cleaned = stdout
            .replace(/\[.*?\]/g, '')
            .replace(/\(.*?\)/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          resolve(cleaned);
        }
      );
    });
    return text.length >= 2 ? text : null;
  } finally {
    fs.rmSync(tmpWav, { force: true });
  }
}
