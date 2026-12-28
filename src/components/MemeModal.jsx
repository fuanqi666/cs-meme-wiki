import React, { useMemo, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  CATEGORY_META,
  PRESET_GAMES,
  PRESET_SOURCES,
  VALID_CATEGORIES,
  formatMemeForBot,
  getMemeDocId,
  validateAndBuildMeme,
} from '../../shared/memeSchema.js';

export default function MemeModal({
  mode: initialMode,
  initialMeme,
  existingByDocId,
  knownGames,
  canEditMeme,
  isAdmin,
  onClose,
  onSave,
  saving,
}) {
  const [mode, setMode] = useState(initialMode);
  const [editingTarget, setEditingTarget] = useState(initialMeme || null);

  const [category, setCategory] = useState(initialMeme?.category || 'cs');
  const [key, setKey] = useState(initialMeme?.key || '');
  const [desc, setDesc] = useState(initialMeme?.desc || '');
  const [csPart, setCsPart] = useState(initialMeme?.cs_part || '');
  const [animePart, setAnimePart] = useState(initialMeme?.anime_part || '');
  const [gameName, setGameName] = useState(initialMeme?.game_name || '');
  const [source, setSource] = useState(initialMeme?.source || '社区');
  const [confirmed, setConfirmed] = useState(
    initialMeme ? initialMeme.confirmed !== false : true
  );
  const [heat, setHeat] = useState(
    initialMeme ? String(initialMeme.heat ?? 0) : '0'
  );
  const [errorMsg, setErrorMsg] = useState('');

  const allGameSuggestions = useMemo(() => {
    const merged = new Set([...PRESET_GAMES, ...(knownGames || [])]);
    return [...merged];
  }, [knownGames]);

  const currentDocId = useMemo(() => getMemeDocId(key), [key]);

  const duplicateEntry = useMemo(() => {
    if (!currentDocId) return null;
    const found = existingByDocId.get(currentDocId);
    if (!found) return null;
    if (mode === 'edit' && editingTarget && found.id === editingTarget.id) {
      return null;
    }
    return found;
  }, [currentDocId, existingByDocId, mode, editingTarget]);

  const botPreview = useMemo(() => {
    if (!key.trim() && !desc.trim()) return '';
    return formatMemeForBot({
      key: key.trim(),
      desc: desc.trim() || '解释内容...',
      category,
      cs_part: csPart.trim() || 'CS出处',
      anime_part: animePart.trim() || '二次元出处',
      game_name: gameName.trim() || '游戏名',
      confirmed,
    }).desc;
  }, [key, desc, category, csPart, animePart, gameName, confirmed]);

  function handleLoadDuplicateForUpdate() {
    if (!duplicateEntry) return;
    setMode('edit');
    setEditingTarget(duplicateEntry);
    setCategory(duplicateEntry.category || 'cs');
    setKey(duplicateEntry.key || '');
    setDesc(duplicateEntry.desc || '');
    setCsPart(duplicateEntry.cs_part || '');
    setAnimePart(duplicateEntry.anime_part || '');
    setGameName(duplicateEntry.game_name || '');
    setSource(duplicateEntry.source || '社区');
    setConfirmed(duplicateEntry.confirmed !== false);
    setHeat(String(duplicateEntry.heat ?? 0));
    setErrorMsg('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');

    if (duplicateEntry) {
      setErrorMsg(
        `梗「${duplicateEntry.key}」已存在，请先点击下方“载入并更新已有解释”或修改梗名。`
      );
      return;
    }

    const safeHeat = isAdmin
      ? Number(heat || 0)
      : mode === 'edit' && editingTarget
        ? Number(editingTarget.heat || 0)
        : 0;

    const check = validateAndBuildMeme(
      {
        key,
        desc,
        category,
        cs_part: csPart,
        anime_part: animePart,
        game_name: gameName,
        source,
        confirmed,
        heat: safeHeat,
      },
      { existing: mode === 'edit' ? editingTarget : null }
    );

    if (!check.ok) {
      setErrorMsg(check.errors.join('；'));
      return;
    }

    try {
      await onSave({
        mode,
        previousDocId: mode === 'edit' ? editingTarget?.id : null,
        existing: mode === 'edit' ? editingTarget : null,
        payload: {
          key,
          desc,
          category,
          cs_part: csPart,
          anime_part: animePart,
          game_name: gameName,
          source,
          confirmed,
          heat: safeHeat,
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存失败，请重试');
    }
  }

  const canEditDuplicate = duplicateEntry ? canEditMeme(duplicateEntry) : false;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meme-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="meme-modal-title" className="modal-title">
            {mode === 'edit' ? `编辑梗：${editingTarget?.key || ''}` : '收录新梗'}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            disabled={saving}
            aria-label="关闭弹窗"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          {errorMsg && <div className="form-error">{errorMsg}</div>}

          <div className="field">
            <label className="field-label">
              <span>
                所属分类<span className="field-req">*</span>
              </span>
              <span className="field-hint">
                {CATEGORY_META[category]?.description}
              </span>
            </label>
            <div className="cat-picker">
              {VALID_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`cat-pick-btn${category === cat ? ' selected' : ''}`}
                  onClick={() => setCategory(cat)}
                >
                  {CATEGORY_META[cat].shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="meme-key-input" className="field-label">
              <span>
                梗名 (key)<span className="field-req">*</span>
              </span>
              <span className="field-hint">
                {mode === 'edit' && !isAdmin ? '编辑模式不可更改梗名' : '全库唯一，自动去重'}
              </span>
            </label>
            <input
              id="meme-key-input"
              type="text"
              className="text-input"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="例如：绝航 / kskbl / 一辈子 / 载物"
              maxLength={120}
              disabled={mode === 'edit' && !isAdmin}
              required
            />
          </div>

          {duplicateEntry && (
            <div className="duplicate-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <AlertTriangle size={15} />
                <span>
                  同名梗「{duplicateEntry.key}」已存在于「
                  {CATEGORY_META[duplicateEntry.category]?.label}」
                </span>
              </div>
              <div className="duplicate-existing">
                {duplicateEntry.category === 'cross' && (
                  <div style={{ marginBottom: 4 }}>
                    <strong>CS：</strong>
                    {duplicateEntry.cs_part} ｜ <strong>二次元：</strong>
                    {duplicateEntry.anime_part}
                  </div>
                )}
                {duplicateEntry.category === 'game' && duplicateEntry.game_name && (
                  <div style={{ marginBottom: 4 }}>
                    <strong>游戏：</strong>
                    {duplicateEntry.game_name}
                  </div>
                )}
                <div>{duplicateEntry.desc}</div>
              </div>
              <div>
                {canEditDuplicate ? (
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={handleLoadDuplicateForUpdate}
                  >
                    载入并更新已有解释
                  </button>
                ) : (
                  <span style={{ fontSize: 12 }}>
                    该条目由其他用户维护，若需更新请联系管理员或登录原作者账号。
                  </span>
                )}
              </div>
            </div>
          )}

          {category === 'cross' && (
            <div className="two-col">
              <div className="field">
                <label htmlFor="cs-part-input" className="field-label">
                  <span>
                    CS 部分来源 (cs_part)<span className="field-req">*</span>
                  </span>
                </label>
                <input
                  id="cs-part-input"
                  type="text"
                  className="text-input"
                  value={csPart}
                  onChange={(e) => setCsPart(e.target.value)}
                  placeholder="例如：Major 决赛名场面 / 选手外号"
                  maxLength={500}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="anime-part-input" className="field-label">
                  <span>
                    二次元部分来源 (anime_part)
                    <span className="field-req">*</span>
                  </span>
                </label>
                <input
                  id="anime-part-input"
                  type="text"
                  className="text-input"
                  value={animePart}
                  onChange={(e) => setAnimePart(e.target.value)}
                  placeholder="例如：MyGO!!!!! 经典台词"
                  maxLength={500}
                  required
                />
              </div>
            </div>
          )}

          {category === 'game' && (
            <div className="field">
              <label htmlFor="game-name-input" className="field-label">
                <span>
                  所属游戏 (game_name)<span className="field-req">*</span>
                </span>
              </label>
              <input
                id="game-name-input"
                type="text"
                className="text-input"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                placeholder="例如：三角洲行动 / 无畏契约 / 原神"
                maxLength={80}
                required
              />
              <div className="preset-row">
                {allGameSuggestions.map((g) => (
                  <button
                    key={g}
                    type="button"
                    className={`preset-pill${gameName === g ? ' active' : ''}`}
                    onClick={() => setGameName(g)}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="meme-desc-input" className="field-label">
              <span>
                一句话解释 / 出处 (desc)<span className="field-req">*</span>
              </span>
              <span className="field-hint">{desc.length} / 2000</span>
            </label>
            <textarea
              id="meme-desc-input"
              className="text-area"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="简明说明这个梗的意思、出处或常用场景..."
              maxLength={2000}
              required
            />
          </div>

          <div className="two-col">
            <div className="field">
              <label htmlFor="meme-source-input" className="field-label">
                <span>来源 (source)</span>
              </label>
              <input
                id="meme-source-input"
                type="text"
                className="text-input"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="小黑盒 / 完美梗百科 / 用户教的 / 社区"
                maxLength={60}
              />
              <div className="preset-row">
                {PRESET_SOURCES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`preset-pill${source === s ? ' active' : ''}`}
                    onClick={() => setSource(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              {isAdmin && (
                <>
                  <label htmlFor="meme-heat-input" className="field-label">
                    <span>热度值 (heat)</span>
                    <span className="field-hint">管理员可直接调整</span>
                  </label>
                  <input
                    id="meme-heat-input"
                    type="number"
                    min={0}
                    max={10000000}
                    className="text-input"
                    value={heat}
                    onChange={(e) => setHeat(e.target.value)}
                  />
                </>
              )}
              <label className="checkbox-row" style={{ marginTop: isAdmin ? 6 : 28 }}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  {confirmed
                    ? '已确认（确切出处）'
                    : '待确认（标为待确认，不作定论）'}
                </span>
              </label>
            </div>
          </div>

          {(category === 'cross' || category === 'game' || !confirmed) && botPreview && (
            <div className="bot-preview">
              <strong>机器人拉取拼接预览：</strong>
              {botPreview}
            </div>
          )}

          <div className="modal-footer" style={{ margin: '4px -20px -20px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={saving}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || Boolean(duplicateEntry)}
            >
              {saving ? '保存中...' : mode === 'edit' ? '保存修改' : '确认收录'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
