import React from 'react';
import {
  AlertTriangle,
  Copy,
  Flame,
  Gamepad2,
  Pencil,
  Trash2,
} from 'lucide-react';
import { CATEGORY_META } from '../../shared/memeSchema.js';

function formatRelativeTime(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}天前`;
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function MemeCard({
  meme,
  canEdit,
  voted,
  onHeat,
  onCopy,
  onEdit,
  onDelete,
  heatBusy,
}) {
  const catMeta = CATEGORY_META[meme.category] || CATEGORY_META.cs;
  const isUnconfirmed = meme.confirmed === false;

  return (
    <article
      className={`meme-card${isUnconfirmed ? ' unconfirmed' : ''}`}
      data-category={meme.category}
    >
      <div className="meme-card-header">
        <div className="meme-key-wrap">
          <h2 className="meme-key">{meme.key}</h2>
          <div className="meme-badges">
            <span className={`cat-badge cat-${meme.category}`}>
              {catMeta.label}
            </span>
            {meme.category === 'game' && meme.game_name && (
              <span className="game-tag">
                <Gamepad2 size={12} />
                {meme.game_name}
              </span>
            )}
            {isUnconfirmed && (
              <span
                className="unconfirmed-tag"
                title="此条解释尚未完全核实，仅供参考、不作定论"
              >
                <AlertTriangle size={11} />
                待确认 · 不作定论
              </span>
            )}
          </div>
        </div>
      </div>

      {meme.category === 'cross' && (
        <div className="cross-parts">
          <div className="cross-part-row">
            <span className="cross-part-label cs">CS</span>
            <span className="cross-part-text">{meme.cs_part}</span>
          </div>
          <div className="cross-part-row">
            <span className="cross-part-label anime">二次元</span>
            <span className="cross-part-text">{meme.anime_part}</span>
          </div>
        </div>
      )}

      <p className="meme-desc">{meme.desc}</p>

      <div className="meme-card-footer">
        <div className="meme-meta-left">
          <span className="source-tag">{meme.source || '社区'}</span>
          <span className="time-label" title={meme.updated_at || ''}>
            {formatRelativeTime(meme.updated_at)}
          </span>
        </div>

        <div className="meme-actions">
          <button
            type="button"
            className={`heat-btn${voted ? ' voted' : ''}`}
            onClick={() => onHeat(meme)}
            disabled={heatBusy}
            title={voted ? '再次点击取消热度投票' : '给这条梗加一点热度（需登录，每人限投一次）'}
            aria-label={`给 ${meme.key} 加热度`}
            aria-pressed={Boolean(voted)}
          >
            <Flame size={13} />
            <span>{Number(meme.heat || 0)}</span>
          </button>

          <button
            type="button"
            className="card-icon-btn"
            onClick={() => onCopy(meme)}
            title="复制梗解释"
            aria-label={`复制 ${meme.key}`}
          >
            <Copy size={14} />
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                className="card-icon-btn"
                onClick={() => onEdit(meme)}
                title="编辑梗条目"
                aria-label={`编辑 ${meme.key}`}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className="card-icon-btn danger"
                onClick={() => onDelete(meme)}
                title="删除梗条目"
                aria-label={`删除 ${meme.key}`}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
