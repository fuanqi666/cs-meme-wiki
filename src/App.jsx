import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  ExternalLink,
  FileUp,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CATEGORY_META,
  VALID_CATEGORIES,
  formatMemeForBot,
  getMemeDocId,
  validateAndBuildMeme,
} from '../shared/memeSchema.js';
import {
  OperationType,
  auth,
  db,
  getStandaloneUrl,
  handleFirestoreError,
  isEmbeddedPreview,
  onAuthStateChanged,
  signInWithGoogle,
  signOut,
} from './firebase.js';
import MemeCard from './components/MemeCard.jsx';
import MemeModal from './components/MemeModal.jsx';
import ImportExportModal from './components/ImportExportModal.jsx';
import ApiKeyModal from './components/ApiKeyModal.jsx';

const PAGE_SIZE = 60;

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [votedMemeIds, setVotedMemeIds] = useState(() => new Set());
  const [authBanner, setAuthBanner] = useState(null);

  const [memes, setMemes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedGame, setSelectedGame] = useState('all');
  const [confirmedFilter, setConfirmedFilter] = useState('all');
  const [sortBy, setSortBy] = useState('heat');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const [modalState, setModalState] = useState(null); // { mode: 'create' | 'edit', meme?: object }
  const [showImportExport, setShowImportExport] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [heatBusyId, setHeatBusyId] = useState(null);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // Auth listener + verified admin check + scoped per-user meme_votes listener
  useEffect(() => {
    let unsubVotes = null;

    const unsubAuth = onAuthStateChanged(auth, async (currentUser) => {
      unsubVotes?.();
      unsubVotes = null;

      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setIsAdmin(false);
        setVotedMemeIds(new Set());
        return;
      }

      // Listen strictly to the current user's own heat votes (matches firestore.rules)
      const votesQuery = query(
        collection(db, 'meme_votes'),
        where('uid', '==', currentUser.uid)
      );
      unsubVotes = onSnapshot(
        votesQuery,
        (snap) => {
          const next = new Set();
          snap.docs.forEach((d) => {
            const memeId = d.data()?.meme_id;
            if (memeId) next.add(memeId);
          });
          setVotedMemeIds(next);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'meme_votes');
          } catch {
            // Logged in structured JSON format
          }
        }
      );

      try {
        const idToken = await currentUser.getIdToken();
        const resp = await fetch('/api/auth/session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        if (resp.ok) {
          const data = await resp.json();
          setIsAdmin(Boolean(data?.isAdmin));
        } else {
          setIsAdmin(false);
        }
      } catch {
        setIsAdmin(false);
      }
    });

    return () => {
      unsubVotes?.();
      unsubAuth();
    };
  }, []);

  // Realtime public-read Firestore listener for memes
  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'memes'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
        setMemes(list);
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        setLoading(false);
        setLoadError('无法加载词典数据，请刷新页面重试。');
        try {
          handleFirestoreError(err, OperationType.LIST, 'memes');
        } catch {
          // Logged in structured JSON format by handleFirestoreError
        }
      }
    );
    return () => unsub();
  }, []);

  const existingByDocId = useMemo(() => {
    const map = new Map();
    memes.forEach((m) => {
      map.set(m.id, m);
      const computed = getMemeDocId(m.key);
      if (computed) map.set(computed, m);
    });
    return map;
  }, [memes]);

  const categoryCounts = useMemo(() => {
    const counts = { all: memes.length, cs: 0, anime: 0, cross: 0, game: 0, internet: 0 };
    memes.forEach((m) => {
      if (counts[m.category] !== undefined) counts[m.category] += 1;
    });
    return counts;
  }, [memes]);

  const knownGames = useMemo(() => {
    const set = new Set();
    memes.forEach((m) => {
      if (m.category === 'game' && m.game_name) {
        set.add(m.game_name);
      }
    });
    return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [memes]);

  const filteredMemes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = memes.filter((m) => {
      if (selectedCategory !== 'all' && m.category !== selectedCategory) {
        return false;
      }
      if (
        selectedCategory === 'game' &&
        selectedGame !== 'all' &&
        m.game_name !== selectedGame
      ) {
        return false;
      }
      if (confirmedFilter === 'confirmed' && m.confirmed === false) {
        return false;
      }
      if (confirmedFilter === 'unconfirmed' && m.confirmed !== false) {
        return false;
      }
      if (q) {
        const haystack = [
          m.key,
          m.desc,
          m.cs_part,
          m.anime_part,
          m.game_name,
          m.source,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'heat') {
        const diff = Number(b.heat || 0) - Number(a.heat || 0);
        if (diff !== 0) return diff;
        return Number(b.updated_at_ms || 0) - Number(a.updated_at_ms || 0);
      }
      if (sortBy === 'updated_at') {
        return Number(b.updated_at_ms || 0) - Number(a.updated_at_ms || 0);
      }
      if (sortBy === 'created_at') {
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      }
      return String(a.key || '').localeCompare(String(b.key || ''), 'zh-CN');
    });
  }, [memes, searchQuery, selectedCategory, selectedGame, confirmedFilter, sortBy]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [searchQuery, selectedCategory, selectedGame, confirmedFilter, sortBy]);

  const visibleMemes = useMemo(
    () => filteredMemes.slice(0, visibleLimit),
    [filteredMemes, visibleLimit]
  );

  const canEditMeme = useCallback(
    (meme) => Boolean(user && isAdmin && meme),
    [user, isAdmin]
  );

  const ensureSignedIn = useCallback(async () => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (res.redirected) return null;
    if (res.user) {
      setAuthBanner(null);
      showToast(`欢迎回来，${res.user.displayName || '已登录用户'}`);
      return res.user;
    }
    if (res.popupIssue) {
      setAuthBanner({
        message:
          res.popupIssue === 'auth/unauthorized-domain'
            ? '当前域名正在等待授权同步（约 1 分钟），请稍后刷新或在新标签页打开重试。'
            : '登录弹窗被拦截或已关闭，请点击右侧按钮在独立浏览器标签页中登录。',
        standaloneUrl: res.standaloneUrl || getStandaloneUrl(),
      });
    }
    return null;
  }, [showToast]);

  async function handleSignInClick() {
    await ensureSignedIn();
  }

  async function handleSignOutClick() {
    await signOut(auth);
    setIsAdmin(false);
    setVotedMemeIds(new Set());
    showToast('已退出登录，当前为访客只读模式');
  }

  async function handleSaveMeme({ mode, previousDocId, existing, payload }) {
    const activeUser = await ensureSignedIn();
    if (!activeUser) {
      throw new Error('请先使用管理员 Google 账号登录后再保存');
    }
    if (!isAdmin) {
      throw new Error('仅管理员账号可新增或修改梗条目');
    }

    const built = validateAndBuildMeme(payload, {
      existing: mode === 'edit' ? existing : null,
      actorId: activeUser.uid,
      now: new Date(),
    });
    if (!built.ok) {
      throw new Error(built.errors.join('；'));
    }

    setSaving(true);
    try {
      if (mode === 'edit' && previousDocId && previousDocId !== built.docId) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'memes', built.docId), built.data);
        batch.delete(doc(db, 'memes', previousDocId));
        await batch.commit();
      } else {
        await setDoc(doc(db, 'memes', built.docId), built.data);
      }
      setModalState(null);
      showToast(mode === 'edit' ? `已更新「${built.data.key}」` : `已收录「${built.data.key}」`);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          mode === 'edit' ? OperationType.UPDATE : OperationType.CREATE,
          `memes/${built.docId}`
        );
      } catch {
        // Logged in structured JSON format
      }
      throw new Error('保存被权限拒绝或网络异常，请确认当前已使用管理员账号登录');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMeme(meme) {
    const activeUser = await ensureSignedIn();
    if (!activeUser || !isAdmin) {
      showToast('仅管理员账号可删除梗条目');
      return;
    }
    if (!window.confirm(`确定要删除梗「${meme.key}」吗？删除后无法恢复。`)) {
      return;
    }
    try {
      await deleteDoc(doc(db, 'memes', meme.id));
      showToast(`已删除「${meme.key}」`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `memes/${meme.id}`);
      } catch {
        // Logged
      }
      showToast('删除失败：仅管理员账号可删除');
    }
  }

  async function handleHeatClick(meme) {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setHeatBusyId(meme.id);
    try {
      const idToken = await activeUser.getIdToken();
      const resp = await fetch('/api/web/heat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ memeId: meme.id }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || '热度更新失败');
      }
      const data = await resp.json();
      showToast(data.voted ? `「${meme.key}」热度 +1` : `已取消对「${meme.key}」的热度投票`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '热度更新失败，请稍后重试');
    } finally {
      setHeatBusyId(null);
    }
  }

  async function handleCopyMeme(meme) {
    const formatted = formatMemeForBot(meme);
    const text = `${formatted.key}：${formatted.desc}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制「${meme.key}」`);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  }

  async function handleBatchImport(itemsToWrite, onProgress) {
    const activeUser = await ensureSignedIn();
    if (!activeUser) {
      throw new Error('请先使用管理员 Google 账号登录后再执行批量导入');
    }
    if (!isAdmin) {
      throw new Error('仅管理员账号可执行批量导入');
    }

    const now = new Date();
    const total = itemsToWrite.length;
    let done = 0;

    for (let i = 0; i < total; i += 400) {
      const slice = itemsToWrite.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of slice) {
        const built = validateAndBuildMeme(item.raw, {
          existing: item.existing || null,
          actorId: activeUser.uid,
          now,
        });
        if (built.ok) {
          batch.set(doc(db, 'memes', built.docId), built.data);
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, 'memes');
        } catch {
          // Logged
        }
        throw new Error('批量写入失败，请确认管理员登录状态与字段格式');
      }
      done += slice.length;
      onProgress?.(done, total);
    }

    showToast(`批量导入完成，共写入 ${done} 条梗`);
  }

  const embedded = isEmbeddedPreview();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Crosshair size={18} />
            </div>
            <div className="brand-text">
              <h1 className="brand-title">
                <span>CS 梗百科</span>
                <span className="count-pill">{memes.length}</span>
              </h1>
              <p className="brand-sub">
                CS · 二次元 · 融合梗 · 游戏黑话 · 互联网热梗
              </p>
            </div>
          </div>

          <div className="topbar-actions">
            {isAdmin && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowApiKey(true)}
                  id="btn-api-key"
                  title="管理 Muse API 密钥与接口速查"
                >
                  <KeyRound size={15} />
                  <span className="hide-mobile">API 密钥</span>
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowImportExport(true)}
                  id="btn-import-export"
                >
                  <FileUp size={15} />
                  <span className="hide-mobile">导入 / 导出</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setModalState({ mode: 'create', meme: null })}
                  id="btn-add-meme"
                >
                  <Plus size={15} />
                  <span>新增梗</span>
                </button>
              </>
            )}

            {authReady && user ? (
              <div className="user-chip">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || '用户头像'}
                    className="user-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="user-avatar-fallback">
                    {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span className="user-name">{user.displayName || '已登录'}</span>
                {isAdmin && <span className="admin-badge">管理</span>}
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={handleSignOutClick}
                  title="退出登录"
                  aria-label="退出登录"
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleSignInClick}
                id="btn-google-signin"
              >
                <LogIn size={15} />
                <span>Google 登录</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-container">
        {(authBanner || (embedded && !user)) && (
          <div className="notice-banner" role="alert">
            <span>
              {authBanner?.message ||
                '当前处于嵌入预览环境，如需 Google 登录编辑梗条目，建议在新标签页中打开完整页面。'}
            </span>
            <div className="notice-banner-actions">
              <a
                href={authBanner?.standaloneUrl || getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-accent btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={13} />
                Open in Browser to Sign In
              </a>
              {authBanner && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => setAuthBanner(null)}
                  aria-label="关闭提示"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {loadError && (
          <div className="notice-banner error" role="alert">
            <span>{loadError}</span>
          </div>
        )}

        <section className="controls-panel" aria-label="搜索与筛选">
          <div className="search-sort-row">
            <div className="search-box">
              <Search size={16} className="search-icon" />
              <input
                id="search-memes-input"
                type="search"
                className="search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索梗名、解释、CS/二次元出处、游戏名或来源..."
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="select-group">
              <select
                id="confirmed-filter-select"
                className="control-select"
                value={confirmedFilter}
                onChange={(e) => setConfirmedFilter(e.target.value)}
                aria-label="按确认状态筛选"
              >
                <option value="all">全部状态</option>
                <option value="confirmed">仅看已确认</option>
                <option value="unconfirmed">仅看待确认</option>
              </select>

              <select
                id="sort-memes-select"
                className="control-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="排序方式"
              >
                <option value="heat">按热度排序</option>
                <option value="updated_at">按更新时间</option>
                <option value="created_at">按收录时间</option>
                <option value="key">按梗名排序</option>
              </select>
            </div>
          </div>

          <div className="category-tabs" role="tablist" aria-label="梗分类">
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              className={`cat-tab${selectedCategory === 'all' ? ' active' : ''}`}
              onClick={() => {
                setSelectedCategory('all');
                setSelectedGame('all');
              }}
            >
              <span>全部</span>
              <span className="cat-tab-count">{categoryCounts.all}</span>
            </button>

            {VALID_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat}
                className={`cat-tab${selectedCategory === cat ? ' active' : ''}`}
                onClick={() => {
                  setSelectedCategory(cat);
                  if (cat !== 'game') setSelectedGame('all');
                }}
              >
                <span>{CATEGORY_META[cat].label}</span>
                <span className="cat-tab-count">{categoryCounts[cat]}</span>
              </button>
            ))}
          </div>

          {selectedCategory === 'game' && knownGames.length > 0 && (
            <div className="subfilter-row">
              <span className="subfilter-label">所属游戏：</span>
              <button
                type="button"
                className={`game-chip${selectedGame === 'all' ? ' active' : ''}`}
                onClick={() => setSelectedGame('all')}
              >
                全部游戏
              </button>
              {knownGames.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`game-chip${selectedGame === g ? ' active' : ''}`}
                  onClick={() => setSelectedGame(g)}
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="results-meta">
          <span>
            {loading
              ? '正在加载梗词典...'
              : `共找到 ${filteredMemes.length} 条记录${
                  selectedCategory !== 'all'
                    ? ` · ${CATEGORY_META[selectedCategory].label}`
                    : ''
                }`}
          </span>
          {authReady && !isAdmin && (
            <span className="readonly-hint">
              {user
                ? '只读模式 · 仅管理员与 Muse API 可增删改（当前账号可投票热度）'
                : '访客只读模式 · 仅管理员登录或 Muse API 可增删改'}
            </span>
          )}
        </div>

        {loading ? (
          <div className="empty-state">
            <Sparkles size={26} style={{ color: '#d97706' }} />
            <h3>正在读取梗库...</h3>
            <p>正在同步最新收录的梗条目</p>
          </div>
        ) : visibleMemes.length === 0 ? (
          <div className="empty-state">
            <Search size={26} style={{ color: '#a1a1aa' }} />
            <h3>{memes.length === 0 ? '词典还没有条目' : '没有匹配的梗条目'}</h3>
            <p>
              {memes.length === 0
                ? isAdmin
                  ? '你可以点击下方按钮收录第一条梗，或通过 JSON 批量导入现有词库。'
                  : '词典暂未收录条目，等待管理员或 Muse 导入更新。'
                : '试试更换搜索关键词、切换分类或放宽确认状态筛选。'}
            </p>
            <div className="empty-actions">
              {(searchQuery || selectedCategory !== 'all' || confirmedFilter !== 'all') && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setSelectedGame('all');
                    setConfirmedFilter('all');
                  }}
                >
                  重置全部筛选
                </button>
              )}
              {isAdmin && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setModalState({ mode: 'create', meme: null })}
                  >
                    <Plus size={15} />
                    收录新梗
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowImportExport(true)}
                  >
                    <FileUp size={15} />
                    JSON 批量导入
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="meme-grid">
              {visibleMemes.map((meme) => (
                <MemeCard
                  key={meme.id}
                  meme={meme}
                  canEdit={canEditMeme(meme)}
                  voted={votedMemeIds.has(meme.id)}
                  onHeat={handleHeatClick}
                  onCopy={handleCopyMeme}
                  onEdit={(m) => setModalState({ mode: 'edit', meme: m })}
                  onDelete={handleDeleteMeme}
                  heatBusy={heatBusyId === meme.id}
                />
              ))}
            </div>

            {filteredMemes.length > visibleLimit && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                >
                  加载更多（剩余 {filteredMemes.length - visibleLimit} 条）
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>CS 梗百科 · 严格五类分库防混放，同名自动去重</span>
          <span>未确认条目均标注「待确认」，仅供讨论参考</span>
        </div>
      </footer>

      {modalState && (
        <MemeModal
          mode={modalState.mode}
          initialMeme={modalState.meme}
          existingByDocId={existingByDocId}
          knownGames={knownGames}
          canEditMeme={canEditMeme}
          isAdmin={isAdmin}
          onClose={() => setModalState(null)}
          onSave={handleSaveMeme}
          saving={saving}
        />
      )}

      {showImportExport && (
        <ImportExportModal
          memes={memes}
          existingByDocId={existingByDocId}
          canEditMeme={canEditMeme}
          onClose={() => setShowImportExport(false)}
          onBatchImport={handleBatchImport}
        />
      )}

      {showApiKey && isAdmin && (
        <ApiKeyModal
          onClose={() => setShowApiKey(false)}
          onNotify={showToast}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
