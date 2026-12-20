import crypto from 'node:crypto';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
  type Tool,
} from '@google/genai';
import type { CloudConfig, GeminiLiveModelId } from './configStore.js';
import type { DiaryCategory } from './diaryStore.js';

export interface GeminiLiveBridgeCallbacks {
  onStatus: (status: {
    connected: boolean;
    model: GeminiLiveModelId;
    voice: string;
    googleSearch: boolean;
    proactiveVideo: boolean;
    reason?: string;
  }) => void;
  onUserTranscript: (text: string, isFinal: boolean) => void;
  onAssistantText: (payload: { turnId: string; delta: string; fullText: string; isFinal: boolean }) => void;
  onAssistantAudio: (payload: { turnId: string; audioBase64: string; sampleRate: number; isFinal: boolean }) => void;
  onInterrupted: () => void;
  onDiary: (category: DiaryCategory, text: string, meta?: Record<string, unknown>) => void;
  onToolExecute: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

function buildFunctionDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: 'remember_fact',
      description:
        'Salva um fato permanente na memória da CRAUDE sobre o Mendes, preferências, jogos ou projetos atuais.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          fact: {
            type: Type.STRING,
            description: 'Fato curto e claro para lembrar nas próximas sessões.',
          },
          tag: {
            type: Type.STRING,
            description: 'Categoria curta: perfil, jogo, projeto, preferencia ou geral.',
          },
        },
        required: ['fact'],
      },
    },
    {
      name: 'set_speak_alone',
      description:
        'Ativa ou desativa o modo FALA SOZINHO (comentários proativos quando a tela muda, ex.: xadrez, poker, jogos). Use quando o usuário disser "fala sozinho" ou "para de falar sozinho".',
      parameters: {
        type: Type.OBJECT,
        properties: {
          enabled: {
            type: Type.BOOLEAN,
            description: 'true para ativar Fala Sozinho, false para desativar.',
          },
          reason: {
            type: Type.STRING,
            description: 'Contexto curto (ex.: xadrez, poker, jogo).',
          },
        },
        required: ['enabled'],
      },
    },
    {
      name: 'set_game_mode',
      description:
        'Ativa ou desativa o MODO JOGO (respostas ultra-curtas estilo callout de partida).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          enabled: {
            type: Type.BOOLEAN,
            description: 'true para ativar Modo Jogo, false para desativar.',
          },
        },
        required: ['enabled'],
      },
    },
    {
      name: 'get_active_window',
      description: 'Retorna o título da janela que está em foco no Windows do Mendes agora.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
  ];
}

export class GeminiLiveBridge {
  private session: Session | null = null;
  private connected = false;
  private setupReady = false;
  private activeModel: GeminiLiveModelId = 'gemini-live-1';
  private activeVoice = 'Fola';
  private proactiveVideoActive = false;
  private googleSearchActive = true;
  private currentTurnId = '';
  private currentAssistantText = '';
  private currentUserTranscript = '';
  private closingIntentionally = false;

  constructor(private readonly cb: GeminiLiveBridgeCallbacks) {}

  public isConnected(): boolean {
    return this.connected && this.setupReady && this.session !== null;
  }

  public getActiveModel(): GeminiLiveModelId {
    return this.activeModel;
  }

  public async connect(
    config: CloudConfig,
    systemInstruction: string
  ): Promise<{ ok: boolean; model: GeminiLiveModelId; error?: string }> {
    if (!config.geminiApiKey) {
      return {
        ok: false,
        model: config.geminiLiveModel,
        error: 'GEMINI_API_KEY não configurada (configure na aba APIs).',
      };
    }

    await this.close();
    this.closingIntentionally = false;

    const tryOpen = async (
      model: GeminiLiveModelId,
      enableProactiveVideo: boolean
    ): Promise<Session> => {
      const ai = new GoogleGenAI({
        apiKey: config.geminiApiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });

      const tools: Tool[] = [];
      if (config.googleSearchEnabled) {
        tools.push({ googleSearch: {} });
      }
      tools.push({ functionDeclarations: buildFunctionDeclarations() });

      const liveConfig: LiveConnectConfig = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: config.geminiVoiceName || 'Fola',
            },
          },
        },
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: {
          slidingWindow: {},
        },
        tools,
        ...(enableProactiveVideo ? { proactivity: { proactiveVideo: true } } : {}),
      };

      return new Promise<Session>((resolve, reject) => {
        let handshakeDone = false;
        let resolvedSession: Session | null = null;
        const handshakeTimer = setTimeout(() => {
          if (!handshakeDone) {
            handshakeDone = true;
            try {
              resolvedSession?.close();
            } catch {
              // ignore
            }
            reject(new Error(`Timeout aguardando setupComplete do ${model}`));
          }
        }, 9000);

        ai.live
          .connect({
            model,
            config: liveConfig,
            callbacks: {
              onopen: () => {
                this.connected = true;
              },
              onmessage: (msg: LiveServerMessage) => {
                if (msg.setupComplete && !handshakeDone) {
                  handshakeDone = true;
                  clearTimeout(handshakeTimer);
                  this.setupReady = true;
                  this.activeModel = model;
                  this.activeVoice = config.geminiVoiceName || 'Fola';
                  this.proactiveVideoActive = enableProactiveVideo;
                  this.googleSearchActive = config.googleSearchEnabled;
                  // Wait microtask so resolvedSession is assigned if setupComplete fires synchronously
                  queueMicrotask(() => {
                    if (resolvedSession) {
                      this.cb.onStatus({
                        connected: true,
                        model,
                        voice: this.activeVoice,
                        googleSearch: this.googleSearchActive,
                        proactiveVideo: this.proactiveVideoActive,
                      });
                      resolve(resolvedSession);
                    }
                  });
                  return;
                }
                void this.handleServerMessage(msg);
              },
              onerror: (errEvent) => {
                const msgText = errEvent?.message || 'Erro WebSocket no Gemini Live';
                if (!handshakeDone) {
                  handshakeDone = true;
                  clearTimeout(handshakeTimer);
                  reject(new Error(msgText));
                  return;
                }
                this.cb.onDiary('SISTEMA', `Gemini Live erro: ${msgText}`);
              },
              onclose: (closeEvent) => {
                const reason = closeEvent?.reason || `code ${closeEvent?.code ?? 0}`;
                if (!handshakeDone) {
                  handshakeDone = true;
                  clearTimeout(handshakeTimer);
                  this.connected = false;
                  this.setupReady = false;
                  reject(new Error(reason));
                  return;
                }
                const wasReady = this.setupReady;
                this.connected = false;
                this.setupReady = false;
                this.session = null;
                if (!this.closingIntentionally) {
                  if (wasReady) {
                    this.cb.onDiary('SISTEMA', `Gemini Live desconectado (${reason})`);
                  }
                  this.cb.onStatus({
                    connected: false,
                    model: this.activeModel,
                    voice: this.activeVoice,
                    googleSearch: this.googleSearchActive,
                    proactiveVideo: false,
                    reason,
                  });
                }
              },
            },
          })
          .then((s) => {
            resolvedSession = s;
            if (this.setupReady) {
              this.cb.onStatus({
                connected: true,
                model,
                voice: this.activeVoice,
                googleSearch: this.googleSearchActive,
                proactiveVideo: this.proactiveVideoActive,
              });
              resolve(s);
            }
          })
          .catch((err) => {
            if (!handshakeDone) {
              handshakeDone = true;
              clearTimeout(handshakeTimer);
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          });
      });
    };

    const wantProactiveVideo = Boolean(config.speakAlone && config.proactiveVideoEnabled);

    const connectWithProactiveFallback = async (model: GeminiLiveModelId): Promise<Session> => {
      if (wantProactiveVideo) {
        try {
          return await tryOpen(model, true);
        } catch {
          return await tryOpen(model, false);
        }
      }
      return await tryOpen(model, false);
    };

    const primaryModel: GeminiLiveModelId = config.geminiLiveModel;
    const backupModel: GeminiLiveModelId =
      primaryModel === 'gemini-live-1' ? 'gemini-4-live' : 'gemini-live-1';

    try {
      this.session = await connectWithProactiveFallback(primaryModel);
      this.cb.onDiary(
        'SISTEMA',
        `Cérebro ligado: ${this.activeModel} (v1beta • voz ${this.activeVoice}${
          config.googleSearchEnabled ? ' • busca no Google ligada' : ''
        })`
      );
      return { ok: true, model: this.activeModel };
    } catch (firstErr) {
      const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      this.cb.onDiary(
        'SISTEMA',
        `${primaryModel} recusou (${firstMsg.slice(0, 110)}). Alternando automaticamente para ${backupModel}...`
      );
      try {
        this.session = await connectWithProactiveFallback(backupModel);
        this.cb.onDiary(
          'SISTEMA',
          `Cérebro ligado automaticamente em ${this.activeModel} (voz ${this.activeVoice})`
        );
        return { ok: true, model: this.activeModel };
      } catch (secondErr) {
        const secondMsg = secondErr instanceof Error ? secondErr.message : String(secondErr);
        return { ok: false, model: primaryModel, error: secondMsg };
      }
    }
  }

  public sendAudioPcm(audioBase64: string, sampleRate = 16000): void {
    if (!this.session || !this.isConnected()) return;
    try {
      this.session.sendRealtimeInput({
        audio: {
          mimeType: `audio/pcm;rate=${sampleRate}`,
          data: audioBase64,
        },
      });
    } catch {
      // ignore transient send errors
    }
  }

  public sendAudioStreamEnd(): void {
    if (!this.session || !this.isConnected()) return;
    try {
      this.session.sendRealtimeInput({ audioStreamEnd: true });
    } catch {
      // ignore
    }
  }

  public sendVideoFrame(jpegBase64: string): void {
    if (!this.session || !this.isConnected() || !jpegBase64) return;
    try {
      this.session.sendRealtimeInput({
        video: {
          mimeType: 'image/jpeg',
          data: jpegBase64,
        },
      });
    } catch {
      // ignore
    }
  }

  public sendText(text: string): void {
    if (!this.session || !this.isConnected() || !text.trim()) return;
    try {
      this.session.sendRealtimeInput({ text: text.trim() });
    } catch {
      // ignore
    }
  }

  public analyzeNow(jpegBase64: string | null, prompt: string): void {
    if (!this.session || !this.isConnected()) return;
    if (jpegBase64) {
      this.sendVideoFrame(jpegBase64);
    }
    this.sendText(prompt);
  }

  public async close(): Promise<void> {
    this.closingIntentionally = true;
    this.connected = false;
    this.setupReady = false;
    this.currentTurnId = '';
    this.currentAssistantText = '';
    this.currentUserTranscript = '';
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // ignore
      }
      this.session = null;
    }
  }

  private async handleServerMessage(msg: LiveServerMessage): Promise<void> {
    const sc = msg.serverContent;

    if (sc?.interrupted) {
      this.currentAssistantText = '';
      this.currentTurnId = '';
      this.cb.onInterrupted();
      return;
    }

    const searchQueries = sc?.groundingMetadata?.webSearchQueries;
    if (Array.isArray(searchQueries) && searchQueries.length > 0) {
      this.cb.onDiary('BUSCA', `Google Search: ${searchQueries.join(' • ')}`);
    }

    if (sc?.inputTranscription?.text) {
      const piece = sc.inputTranscription.text;
      this.currentUserTranscript = `${this.currentUserTranscript} ${piece}`.replace(/\s+/g, ' ').trim();
      this.cb.onUserTranscript(this.currentUserTranscript, false);
    }

    if (sc?.outputTranscription?.text) {
      if (!this.currentTurnId) {
        this.currentTurnId = `live_${crypto.randomUUID().slice(0, 8)}`;
        if (this.currentUserTranscript) {
          this.cb.onUserTranscript(this.currentUserTranscript, true);
          this.currentUserTranscript = '';
        }
      }
      const delta = sc.outputTranscription.text;
      this.currentAssistantText += delta;
      this.cb.onAssistantText({
        turnId: this.currentTurnId,
        delta,
        fullText: this.currentAssistantText,
        isFinal: false,
      });
    }

    if (sc?.modelTurn?.parts) {
      if (!this.currentTurnId) {
        this.currentTurnId = `live_${crypto.randomUUID().slice(0, 8)}`;
      }
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.data) {
          const rawBuf = Buffer.from(part.inlineData.data, 'base64');
          if (rawBuf.length <= 4 && rawBuf.every((b) => b === 0)) {
            continue;
          }
          this.cb.onAssistantAudio({
            turnId: this.currentTurnId,
            audioBase64: part.inlineData.data,
            sampleRate: 24000,
            isFinal: false,
          });
        }
      }
    }

    if (sc?.turnComplete) {
      if (this.currentUserTranscript) {
        this.cb.onUserTranscript(this.currentUserTranscript, true);
        this.currentUserTranscript = '';
      }
      if (this.currentTurnId) {
        const finalText = this.currentAssistantText.trim();
        this.cb.onAssistantText({
          turnId: this.currentTurnId,
          delta: '',
          fullText: finalText,
          isFinal: true,
        });
        this.cb.onAssistantAudio({
          turnId: this.currentTurnId,
          audioBase64: '',
          sampleRate: 24000,
          isFinal: true,
        });
      }
      this.currentTurnId = '';
      this.currentAssistantText = '';
    }

    if (msg.toolCall?.functionCalls?.length && this.session && this.isConnected()) {
      const responses = [];
      for (const fnCall of msg.toolCall.functionCalls) {
        const id = fnCall.id || `call_${crypto.randomUUID().slice(0, 8)}`;
        const name = fnCall.name || '';
        const args = (fnCall.args ?? {}) as Record<string, unknown>;
        try {
          const result = await this.cb.onToolExecute(name, args);
          responses.push({ id, name, response: result });
        } catch (err) {
          responses.push({
            id,
            name,
            response: { ok: false, error: err instanceof Error ? err.message : String(err) },
          });
        }
      }
      if (this.session && this.isConnected()) {
        this.session.sendToolResponse({ functionResponses: responses });
      }
    }
  }
}
