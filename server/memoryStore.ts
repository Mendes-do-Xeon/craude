import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface MemoryItem {
  id: string;
  text: string;
  tag: string;
  createdAt: string;
}

const STARTER_MEMORIES: Array<{ text: string; tag: string }> = [
  {
    text: 'O usuário se chama Mendes. Nunca sugerir ou escrever Python — usar TypeScript/Node.js ou Rust/C++.',
    tag: 'perfil',
  },
  {
    text: 'PC principal do Mendes tem GPU NVIDIA RTX 5050 (8 GB VRAM) no Windows.',
    tag: 'hardware',
  },
];

export class MemoryStore {
  private readonly filePath: string;
  private items: MemoryItem[] = [];

  constructor(dataDir = path.join(process.cwd(), 'data')) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'memory.json');
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        if (Array.isArray(parsed)) {
          this.items = parsed as MemoryItem[];
          return;
        }
      }
    } catch {
      // Seed defaults below
    }
    this.items = STARTER_MEMORIES.map((m) => ({
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      text: m.text,
      tag: m.tag,
      createdAt: new Date().toISOString(),
    }));
    this.save();
  }

  private save(): void {
    fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2) + '\n', 'utf-8');
  }

  public list(): MemoryItem[] {
    return [...this.items];
  }

  public listTexts(): string[] {
    return this.items.map((i) => `[${i.tag}] ${i.text}`);
  }

  public add(text: string, tag = 'geral'): MemoryItem {
    const clean = text.trim();
    const existing = this.items.find((i) => i.text.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;

    const item: MemoryItem = {
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      text: clean,
      tag: tag.trim() || 'geral',
      createdAt: new Date().toISOString(),
    };
    this.items.unshift(item);
    this.save();
    return item;
  }

  public remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.id !== id);
    if (this.items.length !== before) {
      this.save();
      return true;
    }
    return false;
  }
}
