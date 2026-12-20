/**
 * Native JPEG Screen Capture Controller for JARVIS CLOUD (v2 — Zero WebRTC!).
 *
 * - In Electron: polls `window.jarvisCloudDesktop.captureNativeFrame(sourceId)` directly from
 *   Electron's native C++ desktopCapturer thumbnail encoder — zero WebRTC, zero popups, zero freezes!
 * - In Chrome browser (`http://127.0.0.1:3945`): polls `/api/capture-screen` native Windows capture!
 * - Computes fast 32x18 luminance pixel-diff scores (0..1) for proactive FALA SOZINHO commentary.
 */

export interface CapturedFrame {
  jpegBase64: string;
  previewDataUrl: string;
  label: string;
  diffScore: number;
  width: number;
  height: number;
}

export class ScreenCaptureController {
  private diffCanvas: HTMLCanvasElement;
  private prevLuma: Uint8Array | null = null;
  private timer: number | null = null;
  private active = false;
  private paused = false;
  private sourceId = '';
  private sourceLabel = '';
  private busy = false;
  private apiBase = '';

  constructor(
    private readonly onFrame: (frame: CapturedFrame) => void,
    apiBase = ''
  ) {
    this.apiBase = apiBase;
    this.diffCanvas = document.createElement('canvas');
    this.diffCanvas.width = 32;
    this.diffCanvas.height = 18;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getSourceLabel(): string {
    return this.sourceLabel;
  }

  public setPaused(val: boolean): void {
    this.paused = val;
  }

  public async startNative(opts?: { sourceId?: string; label?: string; fps?: number }): Promise<boolean> {
    this.stop();
    this.sourceId = opts?.sourceId || '';
    this.sourceLabel = opts?.label || 'Tela Principal';
    this.active = true;
    this.paused = false;
    this.prevLuma = null;

    const first = await this.captureSnapshot(false);
    if (!first) {
      this.active = false;
      return false;
    }
    this.onFrame(first);
    this.restartLoop(opts?.fps ?? 1);
    return true;
  }

  public restartLoop(fps: number): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.active) return;
    const intervalMs = Math.max(600, Math.round(1000 / Math.max(0.25, fps)));
    this.timer = window.setInterval(() => {
      if (!this.active || this.paused || this.busy) return;
      void this.captureSnapshot(false).then((frame) => {
        if (frame && this.active && !this.paused) {
          this.onFrame(frame);
        }
      });
    }, intervalMs);
  }

  public async captureSnapshot(highDetail = false): Promise<CapturedFrame | null> {
    this.busy = true;
    try {
      let jpegBase64 = '';
      let label = this.sourceLabel || 'Tela Principal';
      let width = 960;
      let height = 540;

      if (window.jarvisCloudDesktop?.captureNativeFrame) {
        const res = await window.jarvisCloudDesktop.captureNativeFrame(this.sourceId, highDetail);
        if (res?.ok && res.jpegBase64) {
          jpegBase64 = res.jpegBase64;
          label = res.label || label;
          width = res.width;
          height = res.height;
        }
      } else {
        const res = await fetch(`${this.apiBase}/api/capture-screen`);
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            jpegBase64?: string;
            width?: number;
            height?: number;
          };
          if (data.ok && data.jpegBase64) {
            jpegBase64 = data.jpegBase64;
            width = data.width || 1024;
            height = data.height || 576;
          }
        }
      }

      if (!jpegBase64) return null;
      this.sourceLabel = label;
      const previewDataUrl = `data:image/jpeg;base64,${jpegBase64}`;
      const diffScore = await this.computeDiffScore(previewDataUrl);

      return {
        jpegBase64,
        previewDataUrl,
        label,
        diffScore,
        width,
        height,
      };
    } catch {
      return null;
    } finally {
      this.busy = false;
    }
  }

  private computeDiffScore(dataUrl: string): Promise<number> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const dCtx = this.diffCanvas.getContext('2d', { willReadFrequently: true });
        if (!dCtx) {
          resolve(0);
          return;
        }
        dCtx.drawImage(img, 0, 0, 32, 18);
        const pixels = dCtx.getImageData(0, 0, 32, 18).data;
        const luma = new Uint8Array(32 * 18);
        let deltaSum = 0;
        for (let i = 0; i < luma.length; i++) {
          const y = Math.round(
            pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114
          );
          luma[i] = y;
          if (this.prevLuma) {
            deltaSum += Math.abs(y - this.prevLuma[i]);
          }
        }
        let score = 0;
        if (this.prevLuma) {
          score = Math.min(1, deltaSum / (luma.length * 140));
        }
        this.prevLuma = luma;
        resolve(score);
      };
      img.onerror = () => resolve(0);
      img.src = dataUrl;
    });
  }

  public stop(): void {
    this.active = false;
    this.paused = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.prevLuma = null;
  }
}
