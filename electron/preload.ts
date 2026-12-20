import { contextBridge, ipcRenderer } from 'electron';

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

const api = {
  isElectron: true as const,
  setWindowMode(mode: 'dashboard' | 'orb'): void {
    if (mode === 'dashboard' || mode === 'orb') {
      ipcRenderer.send('jarvis:set-window-mode', mode);
    }
  },
  setAlwaysOnTop(value: boolean): void {
    ipcRenderer.send('jarvis:set-always-on-top', Boolean(value));
  },
  listCaptureSources(): Promise<DesktopCaptureSource[]> {
    return ipcRenderer.invoke('jarvis:list-sources');
  },
  captureNativeFrame(sourceId?: string, highDetail?: boolean): Promise<NativeFrameCapture | null> {
    return ipcRenderer.invoke('jarvis:capture-frame', {
      sourceId: sourceId || '',
      highDetail: Boolean(highDetail),
    });
  },
  showNotification(title: string, body: string): void {
    ipcRenderer.send('jarvis:notify', { title: String(title), body: String(body) });
  },
  onHotkeyF8(cb: () => void): () => void {
    const handler = () => cb();
    ipcRenderer.on('jarvis:hotkey-f8', handler);
    return () => ipcRenderer.removeListener('jarvis:hotkey-f8', handler);
  },
  onWindowModeChanged(cb: (mode: 'dashboard' | 'orb') => void): () => void {
    const handler = (_ev: Electron.IpcRendererEvent, mode: 'dashboard' | 'orb') => cb(mode);
    ipcRenderer.on('jarvis:window-mode-changed', handler);
    return () => ipcRenderer.removeListener('jarvis:window-mode-changed', handler);
  },
  onTrayAction(cb: (action: string) => void): () => void {
    const handler = (_ev: Electron.IpcRendererEvent, action: string) => cb(action);
    ipcRenderer.on('jarvis:tray-action', handler);
    return () => ipcRenderer.removeListener('jarvis:tray-action', handler);
  },
};

contextBridge.exposeInMainWorld('jarvisCloudDesktop', api);
