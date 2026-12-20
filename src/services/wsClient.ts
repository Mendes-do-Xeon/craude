export type WsConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface WsMessage {
  type: string;
  [key: string]: unknown;
}

export class CloudWsClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private closedByUser = false;

  constructor(
    private readonly url: string,
    private readonly handlers: {
      onStatus: (status: WsConnectionStatus) => void;
      onMessage: (msg: WsMessage) => void;
    }
  ) {}

  public connect(): void {
    this.closedByUser = false;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.closedByUser) return;
    this.handlers.onStatus('connecting');
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.handlers.onStatus('connected');
        this.startPing();
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as WsMessage;
          this.handlers.onMessage(data);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        this.stopPing();
        this.ws = null;
        this.handlers.onStatus('disconnected');
        if (!this.closedByUser) {
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1800);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.handlers.onStatus('disconnected');
      this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2000);
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping' });
    }, 25_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(payload: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  public isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  public disconnect(): void {
    this.closedByUser = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
