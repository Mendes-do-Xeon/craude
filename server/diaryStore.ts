import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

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

export interface DiaryEntry {
  id: string;
  timestamp: string;
  category: DiaryCategory;
  text: string;
  meta?: Record<string, unknown>;
}

const MAX_ENTRIES = 350;

export class DiaryStore {
  private readonly filePath: string;
  private entries: DiaryEntry[] = [];
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataDir = path.join(process.cwd(), 'data')) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'diary.json');
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        if (Array.isArray(parsed)) {
          this.entries = parsed.slice(-MAX_ENTRIES) as DiaryEntry[];
        }
      }
    } catch {
      this.entries = [];
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf-8');
      } catch {
        // ignore write errors
      }
    }, 350);
  }

  public add(category: DiaryCategory, text: string, meta?: Record<string, unknown>): DiaryEntry {
    const entry: DiaryEntry = {
      id: `d_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      category,
      text: text.trim().slice(0, 600),
      meta,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    this.scheduleSave();
    return entry;
  }

  public list(limit = 150): DiaryEntry[] {
    return this.entries.slice(-limit);
  }

  public clear(): void {
    this.entries = [];
    this.scheduleSave();
  }
}
