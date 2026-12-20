import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import { ConfigStore, type CloudConfig, type GeminiLiveModelId } from './configStore.js';
import { DiaryStore, type DiaryCategory } from './diaryStore.js';
import { MemoryStore } from './memoryStore.js';
import {
  PERSONALITIES,
  PERSONALITY_LIST,
  buildSystemInstruction,
  type PersonalityId,
} from './personalities.js';
import { GeminiLiveBridge } from './geminiLiveBridge.js';
import {
  probeOllama,
  runOllamaChat,
  synthesizeEdgeTts,
  transcribeWithWhisperCpp,
  type ChatTurn,
  type OllamaStatus,
} from './ollamaFallback.js';
import { getActiveWindowTitle } from './activeWindow.js';
import { capturePrimaryScreenNative } from './nativeCapture.js';

type BrainEngineState = 'sleeping' | 'connecting' | 'gemini_live' | 'ollama_local';

interface ClientMessage {
  type: string;
  [key: string]: unknown;
}

const configStore = new ConfigStore();
const diaryStore = new DiaryStore();
const memoryStore = new MemoryStore();

const startedAt = Date.now();
let engineState: BrainEngineState = 'sleeping';
let activeGeminiModel: GeminiLiveModelId = configStore.get().geminiLiveModel;
let activeWindowTitle = '';
let latestFrameJpeg: string | null = null;
let frameCount = 0;
let speechCount = 0;
let liveSinceTs: number | null = null;
let visionActive = false;
let visionPaused = false;
let micListening = false;
let currentQuote = 'Clique em LIGAR ou aperte F8 para ativar o cérebro e a visão de tela.';
let lastUserSaid = '';
let ollamaCache: OllamaStatus = {
  online: false,
  url: configStore.get().ollamaUrl,
  models: [],
  visionModels: [],
  recommendedTextModel: null,
  recommendedVisionModel: null,
};

const chatHistory: ChatTurn[] = [];
let activeOllamaAbort: AbortController | null = null;
let fallbackPcmChunks: Buffer[] = [];
let fallbackSampleRate = 16000;
let lastSpeakAloneAt = 0;

const clients = new Set<WebSocket>();

function broadcast(payload: Record<string, unknown>): void {
  const raw = JSON.stringify({
    timestamp: new Date().toISOString(),
    ...payload,
  });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function logDiary(category: DiaryCategory, text: string, meta?: Record<string, unknown>): void {
  const entry = diaryStore.add(category, text, meta);
  broadcast({ type: 'diary_entry', entry });
}

function getRuntimeSnapshot() {
  const cfg = configStore.getPublic();
  return {
    engineState,
    activeGeminiModel,
    config: cfg,
    personalities: PERSONALITY_LIST,
    activeWindowTitle,
    frameCount,
    speechCount,
    liveSinceTs,
    uptimeSec: liveSinceTs ? Math.floor((Date.now() - liveSinceTs) / 1000) : 0,
    serverUptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    visionActive,
    visionPaused,
    micListening,
    currentQuote,
    lastUserSaid,
    ollama: ollamaCache,
  };
}

function broadcastState(): void {
  broadcast({ type: 'state_sync', state: getRuntimeSnapshot() });
}

function buildCurrentSystemPrompt(): string {
  const cfg = configStore.get();
  return buildSystemInstruction({
    personalityId: cfg.personalityId,
    gameMode: cfg.gameMode,
    safeMode: cfg.safeMode,
    speakAlone: cfg.speakAlone,
    googleSearchEnabled: cfg.googleSearchEnabled,
    activeWindowTitle,
    memories: memoryStore.listTexts(),
  });
}

function checkVoiceControlCommands(text: string): boolean {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/\b(para de falar sozinho|desliga o fala sozinho|desativa fala sozinho)\b/.test(norm)) {
    configStore.update({ speakAlone: false });
    logDiary('JOGO', 'Comando de voz: FALA SOZINHO desativado.');
    broadcastState();
    return true;
  }
  if (/\b(fala sozinho|ativa o fala sozinho|liga o fala sozinho)\b/.test(norm)) {
    configStore.update({ speakAlone: true });
    logDiary('JOGO', `Comando de voz: FALA SOZINHO ativado (${text}).`);
    broadcastState();
    return true;
  }
  if (/\b(desliga modo jogo|desativa modo jogo|sai do modo jogo)\b/.test(norm)) {
    configStore.update({ gameMode: false });
    logDiary('JOGO', 'Comando de voz: MODO JOGO desativado.');
    broadcastState();
    return true;
  }
  if (/\b(ativa modo jogo|liga modo jogo|entra no modo jogo)\b/.test(norm)) {
    configStore.update({ gameMode: true });
    logDiary('JOGO', 'Comando de voz: MODO JOGO ativado.');
    broadcastState();
    return true;
  }
  return false;
}

const geminiBridge = new GeminiLiveBridge({
  onStatus: (status) => {
    if (status.connected) {
      engineState = 'gemini_live';
      activeGeminiModel = status.model;
      if (configStore.get().geminiLiveModel !== status.model) {
        configStore.update({ geminiLiveModel: status.model });
      }
      if (!liveSinceTs) liveSinceTs = Date.now();
    } else if (engineState === 'gemini_live') {
      engineState = ollamaCache.online ? 'ollama_local' : 'sleeping';
    }
    broadcastState();
  },
  onUserTranscript: (text, isFinal) => {
    lastUserSaid = text;
    broadcast({ type: 'user_transcript', text, isFinal });
    if (isFinal && text.trim()) {
      chatHistory.push({ role: 'user', content: text.trim() });
      logDiary('VOCE', text.trim());
      checkVoiceControlCommands(text);
    }
  },
  onAssistantText: ({ turnId, delta, fullText, isFinal }) => {
    if (fullText) {
      currentQuote = fullText;
    }
    broadcast({ type: 'assistant_text', turnId, delta, fullText, isFinal });
    if (isFinal && fullText.trim()) {
      speechCount += 1;
      chatHistory.push({ role: 'assistant', content: fullText.trim() });
      if (chatHistory.length > 40) chatHistory.splice(0, chatHistory.length - 40);
      logDiary('ELE', fullText.trim());
      broadcastState();
    }
  },
  onAssistantAudio: ({ turnId, audioBase64, sampleRate, isFinal }) => {
    broadcast({
      type: 'assistant_audio',
      turnId,
      audioBase64,
      mimeType: `audio/pcm;rate=${sampleRate}`,
      sampleRate,
      isFinal,
    });
  },
  onInterrupted: () => {
    broadcast({ type: 'assistant_interrupted', reason: 'barge_in' });
    logDiary('VOZ', 'Interrompido por barge-in.');
  },
  onDiary: (category, text, meta) => {
    logDiary(category, text, meta);
  },
  onToolExecute: async (name, args) => {
    if (name === 'remember_fact') {
      const fact = String(args.fact ?? '').trim();
      const tag = String(args.tag ?? 'geral').trim();
      if (!fact) return { ok: false, error: 'fact vazio' };
      const item = memoryStore.add(fact, tag);
      logDiary('MEMORIA', `Guardou: ${item.text}`);
      broadcast({ type: 'memories_updated', memories: memoryStore.list() });
      return { ok: true, saved: item };
    }
    if (name === 'set_speak_alone') {
      const enabled = Boolean(args.enabled);
      configStore.update({ speakAlone: enabled });
      logDiary(
        'JOGO',
        enabled
          ? `FALA SOZINHO ligado (${String(args.reason ?? 'tela ao vivo')})`
          : 'FALA SOZINHO desligado.'
      );
      broadcastState();
      return { ok: true, speakAlone: enabled };
    }
    if (name === 'set_game_mode') {
      const enabled = Boolean(args.enabled);
      configStore.update({ gameMode: enabled });
      logDiary('JOGO', enabled ? 'MODO JOGO ativado.' : 'MODO JOGO desativado.');
      broadcastState();
      return { ok: true, gameMode: enabled };
    }
    if (name === 'get_active_window') {
      const title = await getActiveWindowTitle(500);
      activeWindowTitle = title || activeWindowTitle;
      return { ok: true, activeWindow: activeWindowTitle || 'Desconhecida' };
    }
    return { ok: false, error: `Ferramenta desconhecida: ${name}` };
  },
});

async function startBrain(
  reason = 'manual',
  speakGreeting = false
): Promise<{ ok: boolean; mode: BrainEngineState; message: string }> {
  const cfg = configStore.get();
  engineState = 'connecting';
  currentQuote = 'Conectando cérebro ao vivo...';
  broadcastState();

  ollamaCache = await probeOllama(cfg.ollamaUrl);

  if (cfg.geminiApiKey) {
    const res = await geminiBridge.connect(cfg, buildCurrentSystemPrompt());
    if (res.ok) {
      engineState = 'gemini_live';
      activeGeminiModel = res.model;
      if (!liveSinceTs) liveSinceTs = Date.now();
      currentQuote = `Online em ${res.model} — pode falar ou apertar F8!`;
      broadcastState();

      if (speakGreeting && geminiBridge.isConnected()) {
        if (latestFrameJpeg) {
          geminiBridge.sendVideoFrame(latestFrameJpeg);
        }
        geminiBridge.sendText(
          'Você acabou de ligar. Cumprimente o Mendes em uma frase bem curta e natural em português dizendo que está online e na escuta.'
        );
      }

      return {
        ok: true,
        mode: 'gemini_live',
        message: `Gemini Live conectado (${res.model})`,
      };
    }
    logDiary('SISTEMA', `Falha ao conectar Gemini Live (${reason}): ${res.error ?? 'erro desconhecido'}`);
  }

  if (ollamaCache.online) {
    engineState = 'ollama_local';
    if (!liveSinceTs) liveSinceTs = Date.now();
    const msg = `Modo local RTX 5050 ativo via Ollama (${ollamaCache.recommendedTextModel ?? cfg.ollamaTextModel}).`;
    logDiary('SISTEMA', msg);
    currentQuote = msg;
    broadcastState();
    return { ok: true, mode: 'ollama_local', message: msg };
  }

  engineState = 'sleeping';
  const msg =
    'Falha ao conectar na API e Ollama offline. Verifique sua chave na aba APIs ou inicie o Ollama.';
  currentQuote = msg;
  logDiary('SISTEMA', msg);
  broadcastState();
  return { ok: false, mode: 'sleeping', message: msg };
}

async function stopBrain(): Promise<void> {
  activeOllamaAbort?.abort();
  activeOllamaAbort = null;
  await geminiBridge.close();
  engineState = 'sleeping';
  liveSinceTs = null;
  currentQuote = 'Dormindo. Clique em LIGAR ou aperte F8 quando quiser.';
  logDiary('SISTEMA', 'Cérebro desligado (dormindo).');
  broadcastState();
}

async function reconnectBrain(reason = 'religar'): Promise<void> {
  logDiary('SISTEMA', `Religando cérebro (${reason})...`);
  await geminiBridge.close();
  await startBrain(reason, false);
}

async function runFallbackTextOrVisionTurn(params: {
  text: string;
  imageBase64?: string | null;
  category?: DiaryCategory;
  speakAloud?: boolean;
}): Promise<void> {
  const cfg = configStore.get();
  const turnId = `local_${crypto.randomUUID().slice(0, 8)}`;

  activeOllamaAbort?.abort();
  const controller = new AbortController();
  activeOllamaAbort = controller;

  const result = await runOllamaChat({
    config: cfg,
    systemInstruction: buildCurrentSystemPrompt(),
    history: chatHistory,
    userText: params.text,
    imageBase64: params.imageBase64 ?? undefined,
    signal: controller.signal,
  });

  if (controller.signal.aborted) return;

  const replyText = result.ok
    ? result.text
    : `Sem cérebro conectado agora. ${result.error ?? 'Verifique a aba APIs.'}`;

  currentQuote = replyText;
  speechCount += 1;
  chatHistory.push({ role: 'user', content: params.text });
  chatHistory.push({ role: 'assistant', content: replyText });
  if (chatHistory.length > 40) chatHistory.splice(0, chatHistory.length - 40);

  logDiary(params.category ?? 'ELE', replyText, result.modelUsed ? { model: result.modelUsed } : undefined);
  broadcast({
    type: 'assistant_text',
    turnId,
    delta: '',
    fullText: replyText,
    isFinal: true,
    provider: result.ok ? `ollama:${result.modelUsed}` : 'offline',
  });
  broadcastState();

  if (params.speakAloud !== false) {
    const audio = await synthesizeEdgeTts(replyText, cfg.edgeTtsVoice);
    if (!controller.signal.aborted && audio) {
      broadcast({
        type: 'assistant_audio',
        turnId,
        audioBase64: audio.audioBase64,
        mimeType: audio.mimeType,
        sampleRate: 24000,
        isFinal: true,
      });
    }
  }
}

async function handleAnalyzeNow(customPrompt?: string, frameOverride?: string): Promise<void> {
  const cfg = configStore.get();
  const prompt = (customPrompt || cfg.f8Prompt).trim();
  let frame = frameOverride || latestFrameJpeg;

  // Guaranteed native Windows screen capture fallback if no frame was provided yet!
  if (!frame) {
    const nativeShot = await capturePrimaryScreenNative();
    if (nativeShot?.jpegBase64) {
      frame = nativeShot.jpegBase64;
      latestFrameJpeg = frame;
      frameCount += 1;
      visionActive = true;
      broadcast({ type: 'native_frame_preview', jpegBase64: frame });
      broadcastState();
    }
  }

  const winTitle = await getActiveWindowTitle(400);
  if (winTitle) activeWindowTitle = winTitle;

  logDiary(
    'VISAO',
    `ANALISA AGORA (F8)${activeWindowTitle ? ` [${activeWindowTitle}]` : ''}: lendo tela...`
  );
  broadcast({ type: 'f8_flash' });

  if (!geminiBridge.isConnected() && engineState === 'sleeping') {
    await startBrain('f8_auto', false);
  }

  if (geminiBridge.isConnected()) {
    geminiBridge.analyzeNow(
      frame ?? null,
      `[ANALISA AGORA F8${activeWindowTitle ? ` — Janela: ${activeWindowTitle}` : ''}] ${prompt}`
    );
    return;
  }

  await runFallbackTextOrVisionTurn({
    text: `[ANALISA AGORA F8${activeWindowTitle ? ` — Janela: ${activeWindowTitle}` : ''}] ${prompt}`,
    imageBase64: frame,
    category: 'VISAO',
    speakAloud: true,
  });
}

setInterval(() => {
  if (!visionActive || visionPaused) return;
  void getActiveWindowTitle(2600).then((title) => {
    if (title && title !== activeWindowTitle) {
      activeWindowTitle = title;
      broadcast({ type: 'active_window', title });
    }
  });
}, 2800);

// ─── Express + WebSocket Server on Port 3945 ──────────────────────────────────

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '16mb' }));

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'craude',
    port: configStore.get().port,
    engineState,
    activeGeminiModel,
    uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
  });
});

app.get('/api/capture-screen', async (_req: Request, res: Response) => {
  const shot = await capturePrimaryScreenNative();
  if (!shot) {
    res.status(503).json({ ok: false, error: 'Falha na captura nativa do Windows.' });
    return;
  }
  res.json({ ok: true, ...shot });
});

app.get('/api/state', async (_req: Request, res: Response) => {
  ollamaCache = await probeOllama(configStore.get().ollamaUrl);
  res.json({
    ok: true,
    state: getRuntimeSnapshot(),
    diary: diaryStore.list(160),
    memories: memoryStore.list(),
  });
});

app.post('/api/config', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Partial<CloudConfig>;
  const prev = configStore.get();
  const next = configStore.update(body);

  if (!geminiBridge.isConnected()) {
    activeGeminiModel = next.geminiLiveModel;
  }

  const needsReconnect =
    geminiBridge.isConnected() &&
    (prev.personalityId !== next.personalityId ||
      prev.safeMode !== next.safeMode ||
      prev.gameMode !== next.gameMode ||
      prev.speakAlone !== next.speakAlone ||
      prev.geminiLiveModel !== next.geminiLiveModel ||
      prev.geminiVoiceName !== next.geminiVoiceName ||
      prev.googleSearchEnabled !== next.googleSearchEnabled ||
      prev.geminiApiKey !== next.geminiApiKey);

  if (prev.personalityId !== next.personalityId) {
    logDiary('SISTEMA', `Personalidade trocada para ${PERSONALITIES[next.personalityId].label}.`);
  }
  if (prev.safeMode !== next.safeMode) {
    logDiary('SISTEMA', `Modo seguro ${next.safeMode ? 'LIGADO' : 'DESLIGADO'}.`);
  }
  if (prev.gameMode !== next.gameMode) {
    logDiary('JOGO', `MODO JOGO ${next.gameMode ? 'ATIVADO' : 'DESATIVADO'}.`);
  }
  if (prev.speakAlone !== next.speakAlone) {
    logDiary('JOGO', `FALA SOZINHO ${next.speakAlone ? 'ATIVADO' : 'DESATIVADO'}.`);
  }
  if (body.geminiApiKey !== undefined) {
    logDiary('SISTEMA', next.geminiApiKey ? 'GEMINI_API_KEY configurada.' : 'GEMINI_API_KEY removida.');
  }

  broadcastState();

  if (needsReconnect) {
    void reconnectBrain('config_updated');
  }

  res.json({ ok: true, config: configStore.getPublic() });
});

app.get('/api/ollama/status', async (_req: Request, res: Response) => {
  ollamaCache = await probeOllama(configStore.get().ollamaUrl);
  broadcastState();
  res.json({ ok: true, ollama: ollamaCache });
});

app.get('/api/memories', (_req: Request, res: Response) => {
  res.json({ ok: true, memories: memoryStore.list() });
});

app.post('/api/memories', (req: Request, res: Response) => {
  const text = String(req.body?.text ?? '').trim();
  const tag = String(req.body?.tag ?? 'geral').trim();
  if (!text) {
    res.status(400).json({ ok: false, error: 'Texto da memória é obrigatório.' });
    return;
  }
  const item = memoryStore.add(text, tag);
  logDiary('MEMORIA', `Nova memória: ${item.text}`);
  broadcast({ type: 'memories_updated', memories: memoryStore.list() });
  res.json({ ok: true, item, memories: memoryStore.list() });
});

app.delete('/api/memories/:id', (req: Request, res: Response) => {
  const removed = memoryStore.remove(String(req.params.id ?? ''));
  broadcast({ type: 'memories_updated', memories: memoryStore.list() });
  res.json({ ok: removed, memories: memoryStore.list() });
});

app.get('/api/diary', (_req: Request, res: Response) => {
  res.json({ ok: true, diary: diaryStore.list(200) });
});

app.delete('/api/diary', (_req: Request, res: Response) => {
  diaryStore.clear();
  broadcast({ type: 'diary_cleared' });
  res.json({ ok: true });
});

app.post('/api/tts', async (req: Request, res: Response) => {
  const text = String(req.body?.text ?? '').trim();
  const voice = String(req.body?.voice ?? configStore.get().edgeTtsVoice);
  if (!text) {
    res.status(400).json({ ok: false, error: 'Informe text.' });
    return;
  }
  const audio = await synthesizeEdgeTts(text, voice);
  if (!audio) {
    res.status(503).json({ ok: false, error: 'Falha ao gerar áudio Edge-TTS.' });
    return;
  }
  res.json({ ok: true, ...audio });
});

app.post('/api/trigger-f8', async (req: Request, res: Response) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : undefined;
  const frameBase64 = typeof req.body?.frameBase64 === 'string' ? req.body.frameBase64 : undefined;
  await handleAnalyzeNow(prompt, frameBase64);
  res.json({ ok: true });
});

const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api|health|ws).*/, (_req: Request, res: Response) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(
    JSON.stringify({
      type: 'init',
      timestamp: new Date().toISOString(),
      state: getRuntimeSnapshot(),
      diary: diaryStore.list(160),
      memories: memoryStore.list(),
    })
  );

  ws.on('message', async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString('utf-8')) as ClientMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'power_on': {
        await startBrain('button_ligar', true);
        break;
      }

      case 'power_off': {
        await stopBrain();
        break;
      }

      case 'reconnect_brain': {
        await reconnectBrain('button_religar');
        break;
      }

      case 'shut_up': {
        activeOllamaAbort?.abort();
        activeOllamaAbort = null;
        broadcast({ type: 'assistant_interrupted', reason: 'cala_a_boca' });
        logDiary('VOZ', 'CALA A BOCA acionado — fala interrompida.');
        break;
      }

      case 'vision_state': {
        visionActive = Boolean(msg.active);
        visionPaused = Boolean(msg.paused);
        if (!visionActive) {
          latestFrameJpeg = null;
        }
        broadcastState();
        break;
      }

      case 'mic_state': {
        micListening = Boolean(msg.listening);
        broadcastState();
        break;
      }

      case 'video_frame': {
        const jpeg = typeof msg.jpegBase64 === 'string' ? msg.jpegBase64 : '';
        if (!jpeg) break;
        latestFrameJpeg = jpeg;
        frameCount += 1;
        visionActive = true;
        if (frameCount % 5 === 1) {
          broadcastState();
        }

        if (!visionPaused && geminiBridge.isConnected()) {
          geminiBridge.sendVideoFrame(jpeg);
        }

        const diffScore = typeof msg.diffScore === 'number' ? msg.diffScore : 0;
        const cfg = configStore.get();
        if (
          cfg.speakAlone &&
          !visionPaused &&
          engineState !== 'sleeping' &&
          diffScore >= 0.11 &&
          Date.now() - lastSpeakAloneAt >= cfg.speakAloneCooldownSec * 1000
        ) {
          lastSpeakAloneAt = Date.now();
          const cue = cfg.gameMode
            ? '[FALA SOZINHO — MUDANÇA NA TELA DO JOGO] A tela mudou bastante agora. Faça UM callout ou comentário espontâneo bem curto (1 frase) sobre o que acabou de acontecer.'
            : '[FALA SOZINHO — MUDANÇA NA TELA] Algo relevante mudou na tela do Mendes. Faça UM comentário espontâneo curto (1 frase) apenas se valer a pena comentar.';
          logDiary('JOGO', `Fala Sozinho disparado (mudança ${(diffScore * 100).toFixed(0)}%)`);
          if (geminiBridge.isConnected()) {
            geminiBridge.analyzeNow(jpeg, cue);
          } else if (engineState === 'ollama_local') {
            void runFallbackTextOrVisionTurn({
              text: cue,
              imageBase64: jpeg,
              category: 'JOGO',
              speakAloud: true,
            });
          }
        }
        break;
      }

      case 'analyze_now': {
        const prompt = typeof msg.prompt === 'string' ? msg.prompt : undefined;
        const frame = typeof msg.jpegBase64 === 'string' ? msg.jpegBase64 : undefined;
        if (frame) {
          latestFrameJpeg = frame;
          frameCount += 1;
          visionActive = true;
          broadcastState();
        }
        await handleAnalyzeNow(prompt, frame);
        break;
      }

      case 'audio_chunk': {
        const b64 = typeof msg.audioBase64 === 'string' ? msg.audioBase64 : '';
        const sr = typeof msg.sampleRate === 'number' ? msg.sampleRate : 16000;
        if (!b64) break;
        if (geminiBridge.isConnected()) {
          geminiBridge.sendAudioPcm(b64, sr);
        } else if (engineState === 'ollama_local') {
          fallbackSampleRate = sr;
          fallbackPcmChunks.push(Buffer.from(b64, 'base64'));
          if (fallbackPcmChunks.length > 260) fallbackPcmChunks.shift();
        }
        break;
      }

      case 'audio_turn_end': {
        if (geminiBridge.isConnected()) {
          geminiBridge.sendAudioStreamEnd();
          break;
        }
        const manualTranscript = typeof msg.transcript === 'string' ? msg.transcript.trim() : '';
        const pcm = fallbackPcmChunks.length > 0 ? Buffer.concat(fallbackPcmChunks) : null;
        fallbackPcmChunks = [];

        let text = manualTranscript;
        if (!text && pcm) {
          const stt = await transcribeWithWhisperCpp(pcm, configStore.get(), fallbackSampleRate);
          if (stt) text = stt;
        }
        if (!text) break;

        lastUserSaid = text;
        broadcast({ type: 'user_transcript', text, isFinal: true });
        logDiary('VOCE', text);
        checkVoiceControlCommands(text);

        await runFallbackTextOrVisionTurn({
          text,
          imageBase64: visionActive && !visionPaused ? latestFrameJpeg : null,
          speakAloud: true,
        });
        break;
      }

      case 'user_text': {
        const text = typeof msg.text === 'string' ? msg.text.trim() : '';
        const attachScreen = Boolean(msg.attachScreen);
        if (!text) break;

        lastUserSaid = text;
        broadcast({ type: 'user_transcript', text, isFinal: true });
        logDiary('VOCE', text);
        checkVoiceControlCommands(text);

        if (geminiBridge.isConnected()) {
          if (attachScreen) {
            let frame = latestFrameJpeg;
            if (!frame) {
              const nativeShot = await capturePrimaryScreenNative();
              if (nativeShot?.jpegBase64) {
                frame = nativeShot.jpegBase64;
                latestFrameJpeg = frame;
                frameCount += 1;
                broadcast({ type: 'native_frame_preview', jpegBase64: frame });
              }
            }
            geminiBridge.analyzeNow(frame, text);
          } else {
            geminiBridge.sendText(text);
          }
          break;
        }

        if (engineState === 'sleeping') {
          const boot = await startBrain('auto_wake_text', false);
          if (boot.ok && geminiBridge.isConnected()) {
            if (attachScreen && latestFrameJpeg) {
              geminiBridge.analyzeNow(latestFrameJpeg, text);
            } else {
              geminiBridge.sendText(text);
            }
            break;
          }
        }

        await runFallbackTextOrVisionTurn({
          text,
          imageBase64: (attachScreen || (visionActive && !visionPaused)) ? latestFrameJpeg : null,
          speakAloud: true,
        });
        break;
      }

      case 'set_personality': {
        const pid = String(msg.personalityId ?? 'cloud') as PersonalityId;
        if (pid in PERSONALITIES) {
          const prof = PERSONALITIES[pid];
          configStore.update({ personalityId: pid });
          logDiary('SISTEMA', `Personalidade trocada para ${prof.label}.`);
          broadcastState();
          if (geminiBridge.isConnected()) {
            void reconnectBrain(`personality:${pid}`);
          }
        }
        break;
      }

      case 'ping': {
        ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        break;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
  });
});

const cfg = configStore.get();
void probeOllama(cfg.ollamaUrl).then((status) => {
  ollamaCache = status;
});

httpServer.listen(cfg.port, cfg.host, () => {
  logDiary('SISTEMA', `CRAUDE online em http://${cfg.host}:${cfg.port}`);
  console.log(`[CRAUDE] Servidor online em http://${cfg.host}:${cfg.port}`);
});

process.on('SIGINT', async () => {
  await geminiBridge.close();
  httpServer.close(() => process.exit(0));
});
