import React, { useMemo, useRef, useState } from 'react';
import { Download, FileJson, Upload, X } from 'lucide-react';
import {
  CATEGORY_META,
  VALID_CATEGORIES,
  formatMemeForApi,
  getMemeDocId,
  validateAndBuildMeme,
} from '../../shared/memeSchema.js';

const SAMPLE_TEMPLATE = [
  {
    key: '呼吸权',
    desc: '指 CS 选手或队伍在某张地图或某场比赛里把对手压制到完全没有操作空间。',
    category: 'cs',
    source: '完美梗百科',
    confirmed: true,
    heat: 15,
  },
  {
    key: '一辈子',
    desc: '出自《BanG Dream! It’s MyGO!!!!!》，形容沉重又极易破防的乐队承诺。',
    category: 'anime',
    source: '社区',
    confirmed: true,
    heat: 20,
  },
  {
    key: '重力场战队',
    desc: '把 CS 战队内部频繁宫斗拆队的戏码，类比成 MyGO/Mujica 式的沉重人际重力场。',
    category: 'cross',
    cs_part: 'CS 职业战队频繁换阵、队内宫斗与赛后抓马',
    anime_part: 'MyGO!!!!! / Ave Mujica 沉重扭曲的人际关系“重力场”',
    source: '小黑盒',
    confirmed: true,
    heat: 18,
  },
  {
    key: '绝航',
    desc: '航天基地绝密行动的简称，高战备高风险高回报摸金局。',
    category: 'game',
    game_name: '三角洲行动',
    source: '小黑盒',
    confirmed: true,
    heat: 25,
  },
  {
    key: 'kskbl',
    desc: '“开赛开不了 / 快死快别拉”等语境衍生的无畏契约社区黑话缩写（具体用法随语境变化）。',
    category: 'game',
    game_name: '无畏契约',
    source: '社区',
    confirmed: false,
    heat: 10,
  },
];

function extractRawEntries(parsed) {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.memes)) return parsed.memes;
    if (Array.isArray(parsed.data)) return parsed.data;
    // Support category-grouped JSON: { cs: [...], anime: [...], cross: [...], ... }
    const grouped = [];
    let matchedAny = false;
    for (const cat of VALID_CATEGORIES) {
      if (Array.isArray(parsed[cat])) {
        matchedAny = true;
        parsed[cat].forEach((item) => {
          if (item && typeof item === 'object') {
            grouped.push({ ...item, category: item.category || cat });
          }
        });
      }
    }
    if (matchedAny) return grouped;
  }
  return null;
}

export default function ImportExportModal({
  memes,
  existingByDocId,
  canEditMeme,
  onClose,
  onBatchImport,
}) {
  const [tab, setTab] = useState('import');
  const [rawText, setRawText] = useState('');
  const [duplicateMode, setDuplicateMode] = useState('skip');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [importError, setImportError] = useState('');
  const [exportCat, setExportCat] = useState('all');
  const fileInputRef = useRef(null);

  const analysis = useMemo(() => {
    if (!rawText.trim()) return null;
    try {
      const parsed = JSON.parse(rawText);
      const rawEntries = extractRawEntries(parsed);
      if (!rawEntries) {
        return {
          parseError:
            'JSON 顶层必须是数组 [...]，或按分类分组的对象 { "cs": [...], "anime": [...], "cross": [...] }。',
        };
      }

      const deduped = new Map();
      const errors = [];
      let inFileDuplicates = 0;

      rawEntries.forEach((entry, idx) => {
        const check = validateAndBuildMeme(entry, { actorId: 'preview' });
        if (!check.ok) {
          errors.push({
            index: idx + 1,
            key: entry?.key || '(无梗名)',
            reason: check.errors.join('；'),
          });
          return;
        }
        if (deduped.has(check.docId)) {
          inFileDuplicates += 1;
        }
        deduped.set(check.docId, { docId: check.docId, raw: entry, category: check.data.category });
      });

      const toCreate = [];
      const toUpdate = [];
      const blockedExisting = [];
      const byCategory = { cs: 0, anime: 0, cross: 0, game: 0, internet: 0 };

      for (const item of deduped.values()) {
        byCategory[item.category] = (byCategory[item.category] || 0) + 1;
        const existing = existingByDocId.get(item.docId);
        if (!existing) {
          toCreate.push(item);
        } else if (canEditMeme(existing)) {
          toUpdate.push({ ...item, existing });
        } else {
          blockedExisting.push({ ...item, existing });
        }
      }

      return {
        parseError: null,
        totalRaw: rawEntries.length,
        validUnique: deduped.size,
        inFileDuplicates,
        toCreate,
        toUpdate,
        blockedExisting,
        errors,
        byCategory,
      };
    } catch (err) {
      return {
        parseError: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }, [rawText, existingByDocId, canEditMeme]);

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
    };
    reader.onerror = () => {
      setImportError('读取文件失败，请重试');
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleDownloadTemplate() {
    const blob = new Blob([JSON.stringify(SAMPLE_TEMPLATE, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cs-memes-template.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadExport() {
    const filtered =
      exportCat === 'all'
        ? memes
        : memes.filter((m) => m.category === exportCat);
    const payload = filtered.map(formatMemeForApi);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cs-memes-${exportCat}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRunImport() {
    if (!analysis || analysis.parseError) return;
    const itemsToWrite =
      duplicateMode === 'overwrite'
        ? [...analysis.toCreate, ...analysis.toUpdate]
        : [...analysis.toCreate];

    if (itemsToWrite.length === 0) {
      setImportError('没有需要写入的新条目（全部已跳过或存在校验错误）。');
      return;
    }

    setImporting(true);
    setImportError('');
    setProgress({ done: 0, total: itemsToWrite.length });

    try {
      await onBatchImport(itemsToWrite, (done, total) => {
        setProgress({ done, total });
      });
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '批量导入失败');
    } finally {
      setImporting(false);
    }
  }

  const writeCount = analysis && !analysis.parseError
    ? duplicateMode === 'overwrite'
      ? analysis.toCreate.length + analysis.toUpdate.length
      : analysis.toCreate.length
    : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-export-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !importing) onClose();
      }}
    >
      <div className="modal-panel wide">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h2 id="import-export-title" className="modal-title">
              批量导入 / 导出 JSON
            </h2>
            <div className="segmented-tabs">
              <button
                type="button"
                className={`segmented-tab${tab === 'import' ? ' active' : ''}`}
                onClick={() => setTab('import')}
              >
                批量导入
              </button>
              <button
                type="button"
                className={`segmented-tab${tab === 'export' ? ' active' : ''}`}
                onClick={() => setTab('export')}
              >
                导出数据
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            disabled={importing}
            aria-label="关闭弹窗"
          >
            <X size={18} />
          </button>
        </div>

        {tab === 'import' ? (
          <div className="modal-body">
            {importError && <div className="form-error">{importError}</div>}

            <div
              className="dropzone"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) {
                  const reader = new FileReader();
                  reader.onload = () => setRawText(String(reader.result || ''));
                  reader.readAsText(file, 'utf-8');
                }
              }}
            >
              <FileJson size={28} style={{ color: '#71717a', marginBottom: 6 }} />
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                点击选择或拖拽 JSON 文件到此处
              </div>
              <div style={{ fontSize: 12.5, color: '#71717a', marginTop: 4 }}>
                支持数组格式 <code>[{`{key, desc, category, ...}`}]</code> 或按五类分组的对象格式（自动按梗名去重）
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">或直接粘贴 JSON 内容</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadTemplate}
              >
                <Download size={13} />
                下载示例模板
              </button>
            </div>

            <textarea
              className="text-area"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, minHeight: 120 }}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder='[{"key": "绝航", "desc": "...", "category": "game", "game_name": "三角洲行动", "source": "小黑盒", "confirmed": true}]'
            />

            {analysis?.parseError && (
              <div className="form-error">{analysis.parseError}</div>
            )}

            {analysis && !analysis.parseError && (
              <>
                <div className="summary-grid">
                  <div className="summary-stat">
                    <div className="summary-stat-val">{analysis.toCreate.length}</div>
                    <div className="summary-stat-lbl">新增条目</div>
                  </div>
                  <div className="summary-stat">
                    <div className="summary-stat-val">
                      {analysis.toUpdate.length + analysis.blockedExisting.length}
                    </div>
                    <div className="summary-stat-lbl">库中已存在</div>
                  </div>
                  <div className="summary-stat">
                    <div className="summary-stat-val">{analysis.inFileDuplicates}</div>
                    <div className="summary-stat-lbl">文件内去重</div>
                  </div>
                  <div className="summary-stat">
                    <div
                      className="summary-stat-val"
                      style={{ color: analysis.errors.length > 0 ? '#dc2626' : undefined }}
                    >
                      {analysis.errors.length}
                    </div>
                    <div className="summary-stat-lbl">校验失败</div>
                  </div>
                </div>

                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  分类分布：
                  {VALID_CATEGORIES.map(
                    (c) => `${CATEGORY_META[c].shortLabel} ${analysis.byCategory[c] || 0}`
                  ).join(' · ')}
                </div>

                {analysis.errors.length > 0 && (
                  <div className="error-list">
                    <strong>以下条目未通过结构校验（将被忽略）：</strong>
                    {analysis.errors.slice(0, 30).map((er, i) => (
                      <div key={i}>
                        第 {er.index} 条「{er.key}」：{er.reason}
                      </div>
                    ))}
                    {analysis.errors.length > 30 && (
                      <div>... 其余 {analysis.errors.length - 30} 条错误未展开</div>
                    )}
                  </div>
                )}

                <div className="field">
                  <span className="field-label">同名梗去重策略</span>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                    <label className="checkbox-row">
                      <input
                        type="radio"
                        name="dup-mode"
                        checked={duplicateMode === 'skip'}
                        onChange={() => setDuplicateMode('skip')}
                      />
                      <span>跳过已存在的梗（仅导入新梗）</span>
                    </label>
                    <label className="checkbox-row">
                      <input
                        type="radio"
                        name="dup-mode"
                        checked={duplicateMode === 'overwrite'}
                        onChange={() => setDuplicateMode('overwrite')}
                      />
                      <span>
                        覆盖更新已有梗（可更新 {analysis.toUpdate.length} 条）
                      </span>
                    </label>
                  </div>
                </div>
              </>
            )}

            {importing && progress.total > 0 && (
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                  <span>正在批量写入...</span>
                  <span>
                    {progress.done} / {progress.total}
                  </span>
                </div>
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="modal-footer" style={{ margin: '4px -20px -20px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={importing}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleRunImport}
                disabled={importing || writeCount === 0}
              >
                <Upload size={14} />
                {importing ? '写入中...' : `开始导入 (${writeCount} 条)`}
              </button>
            </div>
          </div>
        ) : (
          <div className="modal-body">
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
              导出为标准 JSON 数组，包含全部字段（key、desc、category、cs_part、anime_part、game_name、source、confirmed、heat、created_at、updated_at），可直接备份或供外部工具批量导入。
            </p>

            <div className="field">
              <label htmlFor="export-category-select" className="field-label">
                选择导出范围
              </label>
              <select
                id="export-category-select"
                className="control-select"
                value={exportCat}
                onChange={(e) => setExportCat(e.target.value)}
              >
                <option value="all">全部分类（共 {memes.length} 条）</option>
                {VALID_CATEGORIES.map((c) => {
                  const count = memes.filter((m) => m.category === c).length;
                  return (
                    <option key={c} value={c}>
                      {CATEGORY_META[c].label}（{count} 条）
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="modal-footer" style={{ margin: '4px -20px -20px' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                关闭
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadExport}
              >
                <Download size={14} />
                下载 JSON 文件
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
