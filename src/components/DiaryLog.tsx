import React, { useMemo, useState } from 'react';
import { ScrollText, Trash2 } from 'lucide-react';
import type { DiaryCategory, DiaryEntry } from '../types';

interface DiaryLogProps {
  entries: DiaryEntry[];
  onClear: () => void;
}

const CAT_META: Record<DiaryCategory, { label: string; color: string }> = {
  VOCE: { label: 'VOCÊ', color: '#38bdf8' },
  ELE: { label: 'ELE', color: '#f26b3a' },
  VISAO: { label: 'VISÃO', color: '#c084fc' },
  JOGO: { label: 'JOGO', color: '#f59e0b' },
  BUSCA: { label: 'BUSCA', color: '#22c55e' },
  MEMORIA: { label: 'MEMÓRIA', color: '#f472b6' },
  CODE: { label: 'CODE', color: '#60a5fa' },
  SISTEMA: { label: 'SISTEMA', color: '#a8998d' },
  VOZ: { label: 'VOZ', color: '#fb923c' },
};

const FILTER_ORDER: DiaryCategory[] = ['VOCE', 'ELE', 'VISAO', 'JOGO', 'BUSCA', 'MEMORIA', 'SISTEMA', 'VOZ'];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

export const DiaryLog: React.FC<DiaryLogProps> = ({ entries, onClear }) => {
  const [activeFilter, setActiveFilter] = useState<DiaryCategory | 'ALL'>('ALL');

  const filtered = useMemo(() => {
    const list = activeFilter === 'ALL' ? entries : entries.filter((e) => e.category === activeFilter);
    return [...list].reverse();
  }, [entries, activeFilter]);

  return (
    <section className="panel diary-panel">
      <div className="panel-header">
        <div className="panel-title">
          <ScrollText size={13} color="#f26b3a" />
          <span>DIÁRIO DE BORDO</span>
        </div>
        <button type="button" className="icon-btn" onClick={onClear} title="Limpar diário">
          <Trash2 size={13} />
        </button>
      </div>

      <div className="diary-filters">
        <button
          type="button"
          className={`filter-chip ${activeFilter === 'ALL' ? 'active' : ''}`}
          onClick={() => setActiveFilter('ALL')}
        >
          TODOS
        </button>
        {FILTER_ORDER.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`filter-chip ${activeFilter === cat ? 'active' : ''}`}
            onClick={() => setActiveFilter(activeFilter === cat ? 'ALL' : cat)}
          >
            <span className="filter-dot" style={{ background: CAT_META[cat].color }} />
            <span>{CAT_META[cat].label}</span>
          </button>
        ))}
      </div>

      <div className="diary-list">
        {filtered.length === 0 ? (
          <div style={{ padding: 16, textAlign: 'center', fontSize: 12, color: '#7c6d62' }}>
            Nenhum evento nessa categoria ainda.
          </div>
        ) : (
          filtered.map((entry) => {
            const meta = CAT_META[entry.category] ?? CAT_META.SISTEMA;
            return (
              <div key={entry.id} className="diary-row">
                <div className="diary-meta">
                  <span className="diary-cat" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                  <span className="diary-time">{formatTime(entry.timestamp)}</span>
                </div>
                <div className="diary-text">{entry.text}</div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
