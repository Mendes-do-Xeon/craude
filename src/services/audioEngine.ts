/**
 * Bidirectional Web Audio Engine for JARVIS CLOUD:
 * - Captures 16 kHz mono PCM16 microphone stream with selectable input device + RMS VU level + VAD turn end
 * - Plays back 24 kHz PCM16 (Gemini Live) AND MP3/MPEG (Edge-TTS fallback) with GainNode up to 150%
 * - Supports output device selection (setSinkId where supported by Chromium/Electron)
 * - Instant barge-in / CALA A BOCA stop
 */

function floatTo16BitPcm(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function downsampleTo16k(buffer: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return buffer;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export interface AudioCallbacks {
  onPcmChunk: (base64: string, sampleRate: number) => void;
  onTurnEnd: () => void;
  onInputLevel: (rms: number) => void;
  onOutputLevel: (rms: number) => void;
  onSpeakingChange: (speaking: boolean) => void;
}

export class CloudAudioEngine {
  private playCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private volumePercent = 100; // 0 .. 150
  private outputDeviceId = '';
  private speaking = false;
  private outputPollTimer: number | null = null;

  // Mic capture state
  private micCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micActive = false;
  private speechDetectedInTurn = false;
  private silenceFrames = 0;

  constructor(private readonly cb: AudioCallbacks) {}

  private async ensurePlaybackContext(): Promise<AudioContext> {
    if (!this.playCtx || this.playCtx.state === 'closed') {
      const ctx = new AudioContext({ sampleRate: 24000 });
      const gain = ctx.createGain();
      gain.gain.value = this.volumePercent / 100;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      this.playCtx = ctx;
      this.gainNode = gain;
      this.analyser = analyser;
      this.nextPlayTime = ctx.currentTime;

      if (this.outputDeviceId) {
        await this.applySinkId(ctx, this.outputDeviceId);
      }
      this.startOutputMeter();
    }
    if (this.playCtx.state === 'suspended') {
      await this.playCtx.resume();
    }
    return this.playCtx;
  }

  private async applySinkId(ctx: AudioContext, deviceId: string): Promise<void> {
    const maybeSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof maybeSink.setSinkId === 'function') {
      try {
        await maybeSink.setSinkId(deviceId || '');
      } catch {
        // Ignore if browser disallows sink change
      }
    }
  }

  private startOutputMeter(): void {
    if (this.outputPollTimer !== null) return;
    const data = new Uint8Array(128);
    this.outputPollTimer = window.setInterval(() => {
      if (!this.analyser || !this.speaking) {
        this.cb.onOutputLevel(0);
        return;
      }
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      this.cb.onOutputLevel(Math.min(1, Math.sqrt(sum / data.length) * 2.8));
    }, 60);
  }

  private setSpeaking(val: boolean): void {
    if (this.speaking !== val) {
      this.speaking = val;
      this.cb.onSpeakingChange(val);
    }
  }

  public setVolumePercent(percent: number): void {
    this.volumePercent = Math.max(0, Math.min(150, percent));
    if (this.gainNode && this.playCtx) {
      this.gainNode.gain.setTargetAtTime(this.volumePercent / 100, this.playCtx.currentTime, 0.02);
    }
  }

  public async setOutputDevice(deviceId: string): Promise<void> {
    this.outputDeviceId = deviceId;
    if (this.playCtx) {
      await this.applySinkId(this.playCtx, deviceId);
    }
  }

  public async playServerAudio(audioBase64: string, mimeType: string, sampleRate = 24000): Promise<void> {
    if (!audioBase64) return;
    const ctx = await this.ensurePlaybackContext();
    if (!this.gainNode) return;

    const bytes = base64ToBytes(audioBase64);

    if (mimeType.includes('pcm')) {
      const sampleCount = Math.floor(bytes.byteLength / 2);
      if (sampleCount <= 0) return;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const audioBuf = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = audioBuf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }
      this.scheduleBuffer(ctx, audioBuf);
    } else {
      // Encoded audio (e.g. Edge-TTS audio/mpeg)
      try {
        const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const decoded = await ctx.decodeAudioData(copy as ArrayBuffer);
        this.scheduleBuffer(ctx, decoded);
      } catch {
        // ignore bad audio chunk
      }
    }
  }

  private scheduleBuffer(ctx: AudioContext, audioBuf: AudioBuffer): void {
    if (!this.gainNode) return;
    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(this.gainNode);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuf.duration;

    this.activeSources.add(src);
    this.setSpeaking(true);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.setSpeaking(false);
        this.nextPlayTime = ctx.currentTime;
      }
    };
    src.start(startAt);
  }

  public stopPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.playCtx) {
      this.nextPlayTime = this.playCtx.currentTime;
    }
    this.setSpeaking(false);
    this.cb.onOutputLevel(0);
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public async playTestTone(): Promise<void> {
    const ctx = await this.ensurePlaybackContext();
    if (!this.gainNode) return;
    const now = ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      env.gain.setValueAtTime(0.001, now + idx * 0.09);
      env.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.09 + 0.02);
      env.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.24);
      osc.connect(env);
      env.connect(this.gainNode!);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.25);
    });
  }

  public async startMic(deviceId?: string): Promise<boolean> {
    this.stopMic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      const micCtx = new AudioContext();
      const source = micCtx.createMediaStreamSource(stream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);

      this.micStream = stream;
      this.micCtx = micCtx;
      this.micSource = source;
      this.micProcessor = processor;
      this.micActive = true;
      this.speechDetectedInTurn = false;
      this.silenceFrames = 0;

      processor.onaudioprocess = (ev) => {
        if (!this.micActive) return;
        const input = ev.inputBuffer.getChannelData(0);

        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        this.cb.onInputLevel(Math.min(1, rms * 5.2));

        const down = downsampleTo16k(input, micCtx.sampleRate);
        const pcm16 = floatTo16BitPcm(down);
        const bytes = new Uint8Array(pcm16.buffer);
        this.cb.onPcmChunk(bytesToBase64(bytes), 16000);

        // Simple client VAD for fallback turn-end signaling
        if (rms > 0.018) {
          this.speechDetectedInTurn = true;
          this.silenceFrames = 0;
        } else if (this.speechDetectedInTurn) {
          this.silenceFrames += 1;
          if (this.silenceFrames >= 12) {
            this.speechDetectedInTurn = false;
            this.silenceFrames = 0;
            this.cb.onTurnEnd();
          }
        }
      };

      // Connect through muted gain so ScriptProcessor ticks without feeding back mic to speakers
      const zeroGain = micCtx.createGain();
      zeroGain.gain.value = 0;
      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(micCtx.destination);
      return true;
    } catch {
      this.stopMic();
      return false;
    }
  }

  public stopMic(): void {
    this.micActive = false;
    if (this.micProcessor) {
      this.micProcessor.disconnect();
      this.micProcessor.onaudioprocess = null;
      this.micProcessor = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      for (const t of this.micStream.getTracks()) t.stop();
      this.micStream = null;
    }
    if (this.micCtx) {
      void this.micCtx.close();
      this.micCtx = null;
    }
    this.cb.onInputLevel(0);
  }

  public dispose(): void {
    this.stopMic();
    this.stopPlayback();
    if (this.outputPollTimer !== null) {
      window.clearInterval(this.outputPollTimer);
      this.outputPollTimer = null;
    }
    if (this.playCtx) {
      void this.playCtx.close();
      this.playCtx = null;
    }
  }
}
