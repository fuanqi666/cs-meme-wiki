import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, RefreshCw, X } from 'lucide-react';
import { auth } from '../firebase.js';

export default function ApiKeyModal({ onClose, onNotify }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const resp = await fetch('/api/web/api-key/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || '无法读取状态');
        if (active) setStatus(data);
      } catch (err) {
        if (active) setErrorMsg(err instanceof Error ? err.message : '加载失败');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleRotate() {
    if (
      !window.confirm(
        '重置 API Key 后，旧密钥将立即失效，需要同步更新 Muse 中的配置。确认继续？'
      )
    ) {
      return;
    }
    setRotating(true);
    setErrorMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/web/api-key/rotate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || '重置失败');
      setNewKey(data.apiKey);
      setStatus({
        configured: true,
        source: 'firestore',
        keyPrefix: data.keyPrefix,
        updatedAt: data.updatedAt,
      });
      onNotify?.('已生成新的 Muse API Key，请立即妥善保存');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '重置失败');
    } finally {
      setRotating(false);
    }
  }

  async function handleCopyKey() {
    if (!newKey) return;
    try {
      await navigator.clipboard.writeText(newKey);
      onNotify?.('已复制新 API Key');
    } catch {
      onNotify?.('复制失败，请手动选中复制');
    }
  }

  const origin = window.location.origin;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apikey-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !rotating) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="apikey-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={17} />
            API 接入与密钥管理
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {errorMsg && <div className="form-error">{errorMsg}</div>}

          <div className="bot-preview">
            <strong>服务端鉴权状态：</strong>
            {loading
              ? '检查中...'
              : status?.configured
                ? `已启用（前缀 ${status.keyPrefix || 'csmeme_****'}，服务端仅存储单向 SHA-256 哈希，前端无硬编码）`
                : '尚未初始化'}
          </div>

          {newKey && (
            <div className="duplicate-box">
              <strong>新生成的 API Key（仅显示这一次，请立即保存）：</strong>
              <div
                className="duplicate-existing"
                style={{
                  fontFamily: 'var(--font-mono)',
                  wordBreak: 'break-all',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span>{newKey}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyKey}
                >
                  <Copy size={13} />
                  复制
                </button>
              </div>
            </div>
          )}

          <div className="field">
            <span className="field-label">常用接口速查</span>
            <div
              className="duplicate-existing"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 1.7 }}
            >
              <div># Muse 读写接口（需 Header: X-API-Key: &lt;KEY&gt;）</div>
              <div>GET    {origin}/api/memes?category=cs&amp;q=关键词</div>
              <div>POST   {origin}/api/memes</div>
              <div>PUT    {origin}/api/memes/:key</div>
              <div>DELETE {origin}/api/memes/:key</div>
              <div style={{ marginTop: 8 }}># AstrBot 免登录只读接口（带缓存与增量同步）</div>
              <div>GET    {origin}/api/bot/memes?category=cs,anime,cross,game,internet</div>
              <div>GET    {origin}/api/bot/memes?since=1766890000</div>
            </div>
          </div>

          <div className="modal-footer" style={{ margin: '4px -20px -20px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRotate}
              disabled={rotating}
            >
              <RefreshCw size={14} />
              {rotating ? '重置中...' : '生成 / 轮换新 API Key'}
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
