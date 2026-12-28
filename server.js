import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  VALID_CATEGORIES,
  formatMemeForApi,
  formatMemeForBot,
  getMemeDocId,
  normalizeMemeKey,
  parseSinceTimestamp,
  validateAndBuildMeme,
} from './shared/memeSchema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);
const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const memesCollection = db.collection('memes');
const memeVotesCollection = db.collection('meme_votes');
const serverConfigDoc = db.collection('_server_config').doc('muse_auth');

const PRIMARY_ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || '')
  .trim()
  .toLowerCase();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

// Short read-through cache for the unauthenticated full-list bot endpoint
const BOT_CACHE_TTL_MS = 15_000;
let botCache = {
  expiresAt: 0,
  docs: null,
};

function invalidateBotCache() {
  botCache = { expiresAt: 0, docs: null };
}

// Short cache for server-only API key hash lookup
const AUTH_CONFIG_TTL_MS = 30_000;
let authConfigCache = {
  expiresAt: 0,
  data: null,
};

function invalidateAuthConfigCache() {
  authConfigCache = { expiresAt: 0, data: null };
}

function sha256HexNode(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

async function getActiveMuseKeyConfig() {
  // 1. Optional Secret Manager / direct secret override (if upgraded to BYOP with --set-secrets)
  const rawSecret = String(process.env.MUSE_API_KEY || '').trim();
  if (rawSecret) {
    return {
      source: 'secret_env',
      hash: sha256HexNode(rawSecret),
      keyPrefix: `${rawSecret.slice(0, 10)}...`,
      updatedAt: null,
    };
  }

  // 2. Server-only Firestore rotated hash (_server_config/muse_auth; denied to all clients)
  const now = Date.now();
  if (authConfigCache.data !== null && now < authConfigCache.expiresAt) {
    if (authConfigCache.data.hash) return authConfigCache.data;
  } else {
    try {
      const snap = await serverConfigDoc.get();
      if (snap.exists && snap.data()?.api_key_hash) {
        const d = snap.data();
        const cfg = {
          source: 'firestore',
          hash: String(d.api_key_hash).trim().toLowerCase(),
          keyPrefix: String(d.key_prefix || ''),
          updatedAt: String(d.updated_at || ''),
        };
        authConfigCache = { expiresAt: now + AUTH_CONFIG_TTL_MS, data: cfg };
        return cfg;
      }
      authConfigCache = { expiresAt: now + AUTH_CONFIG_TTL_MS, data: { hash: '' } };
    } catch (err) {
      console.error('[authConfig] Failed reading _server_config/muse_auth:', err?.message || err);
    }
  }

  // 3. Initial non-secret one-way SHA-256 hash passed via Cloud Run runtime config
  const envHash = String(process.env.MUSE_API_KEY_SHA256 || '').trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(envHash)) {
    return {
      source: 'env_hash',
      hash: envHash,
      keyPrefix: String(process.env.MUSE_API_KEY_PREFIX || 'csmeme_****'),
      updatedAt: null,
    };
  }

  return null;
}

async function getAllMemeDocsCached(bypassCache = false) {
  const now = Date.now();
  if (!bypassCache && botCache.docs && now < botCache.expiresAt) {
    return botCache.docs;
  }
  const snap = await memesCollection.get();
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  botCache = {
    expiresAt: now + BOT_CACHE_TTL_MS,
    docs,
  };
  return docs;
}

function extractApiKey(req) {
  const headerKey = req.get('x-api-key');
  if (headerKey) return headerKey.trim();
  const authHeader = req.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function timingSafeMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function requireMuseApiKey(req, res, next) {
  try {
    const activeConfig = await getActiveMuseKeyConfig();
    if (!activeConfig || !activeConfig.hash) {
      return res.status(503).json({
        error: 'API Key 尚未在服务端初始化，请管理员登录后生成或配置密钥',
      });
    }
    const provided = extractApiKey(req);
    const providedHash = provided ? sha256HexNode(provided) : '';
    if (!timingSafeMatch(providedHash, activeConfig.hash)) {
      return res.status(401).json({
        error: '鉴权失败：请通过 X-API-Key 或 Authorization: Bearer <key> 提供有效的 API Key',
      });
    }
    return next();
  } catch (err) {
    console.error('[requireMuseApiKey] Error:', err);
    return res.status(500).json({ error: 'API Key 鉴权服务异常' });
  }
}

async function verifyBearerUser(req) {
  const authHeader = req.get('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;
  return adminAuth.verifyIdToken(idToken);
}

function isDecodedAdmin(decoded) {
  if (!decoded) return false;
  const email = String(decoded.email || '').trim().toLowerCase();
  return decoded.email_verified === true && Boolean(email) && email === PRIMARY_ADMIN_EMAIL;
}

async function findMemeDocByKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return null;
  const docId = getMemeDocId(key);
  const directSnap = await memesCollection.doc(docId).get();
  if (directSnap.exists) {
    return directSnap;
  }
  const querySnap = await memesCollection
    .where('key_lower', '==', normalizeMemeKey(key))
    .limit(1)
    .get();
  if (!querySnap.empty) {
    return querySnap.docs[0];
  }
  return null;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
  });
});

// Verified Firebase Auth session check (reports whether caller is primary admin)
app.post('/api/auth/session', async (req, res) => {
  try {
    const decoded = await verifyBearerUser(req);
    if (!decoded) {
      return res.status(401).json({ error: 'Missing Authorization Bearer token' });
    }
    return res.status(200).json({ uid: decoded.uid, isAdmin: isDecodedAdmin(decoded) });
  } catch (err) {
    console.error('[POST /api/auth/session] Token verification failed:', err?.message || err);
    return res.status(401).json({ error: 'Invalid or expired ID token' });
  }
});

// Admin-only Muse API Key status (never returns raw key)
app.get('/api/web/api-key/status', async (req, res) => {
  try {
    const decoded = await verifyBearerUser(req);
    if (!isDecodedAdmin(decoded)) {
      return res.status(403).json({ error: '仅管理员可查看 API 密钥状态' });
    }
    const cfg = await getActiveMuseKeyConfig();
    return res.status(200).json({
      configured: Boolean(cfg?.hash),
      source: cfg?.source || 'none',
      keyPrefix: cfg?.keyPrefix || '',
      updatedAt: cfg?.updatedAt || null,
    });
  } catch (err) {
    console.error('[GET /api/web/api-key/status] Error:', err);
    return res.status(500).json({ error: '读取密钥状态失败' });
  }
});

// Admin-only Muse API Key rotation (stores only SHA-256 hash in server-only Firestore doc)
app.post('/api/web/api-key/rotate', async (req, res) => {
  try {
    const decoded = await verifyBearerUser(req);
    if (!isDecodedAdmin(decoded)) {
      return res.status(403).json({ error: '仅管理员可重置 API 密钥' });
    }
    const newKey = `csmeme_${crypto.randomBytes(24).toString('hex')}`;
    const hash = sha256HexNode(newKey);
    const keyPrefix = `${newKey.slice(0, 13)}...`;
    const nowIso = new Date().toISOString();

    await serverConfigDoc.set({
      api_key_hash: hash,
      key_prefix: keyPrefix,
      updated_at: nowIso,
      rotated_by: decoded.uid,
    });
    invalidateAuthConfigCache();

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      apiKey: newKey,
      keyPrefix,
      updatedAt: nowIso,
    });
  } catch (err) {
    console.error('[POST /api/web/api-key/rotate] Error:', err);
    return res.status(500).json({ error: '重置 API Key 失败' });
  }
});

// Server-side verified heat toggle (1 vote per signed-in user per meme)
app.post('/api/web/heat', async (req, res) => {
  try {
    const decoded = await verifyBearerUser(req);
    if (!decoded) {
      return res.status(401).json({ error: '请先登录后再给梗加热度' });
    }
    const memeId = String(req.body?.memeId || '').trim();
    if (!/^m_[0-9a-f]{32}$/.test(memeId)) {
      return res.status(400).json({ error: '无效的 memeId' });
    }

    const uid = decoded.uid;
    const memeRef = memesCollection.doc(memeId);
    const voteRef = memeVotesCollection.doc(`${memeId}_${uid}`);

    const outcome = await db.runTransaction(async (tx) => {
      const [memeSnap, voteSnap] = await Promise.all([tx.get(memeRef), tx.get(voteRef)]);
      if (!memeSnap.exists) {
        return { notFound: true };
      }
      const currentHeat = Number(memeSnap.data()?.heat || 0);
      if (voteSnap.exists) {
        const nextHeat = Math.max(0, currentHeat - 1);
        tx.delete(voteRef);
        tx.update(memeRef, { heat: nextHeat });
        return { voted: false, heat: nextHeat };
      }
      const nextHeat = Math.min(10000000, currentHeat + 1);
      tx.set(voteRef, {
        meme_id: memeId,
        uid,
        created_at: new Date().toISOString(),
      });
      tx.update(memeRef, { heat: nextHeat });
      return { voted: true, heat: nextHeat };
    });

    if (outcome.notFound) {
      return res.status(404).json({ error: '该梗条目不存在' });
    }
    return res.status(200).json(outcome);
  } catch (err) {
    console.error('[POST /api/web/heat] Error:', err);
    return res.status(500).json({ error: '更新热度失败，请稍后重试' });
  }
});

// ============================================================================
// Bot Read-Only Endpoint (AstrBot / QQ Bot, No Auth, Fast + Cache Headers)
// GET /api/bot/memes?category=cs,anime,cross,game&since=<timestamp>
// ============================================================================
app.get('/api/bot/memes', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const rawCategory = String(req.query.category || '').trim();
    let categoryFilter = null;
    if (rawCategory) {
      const requested = rawCategory
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
      const invalid = requested.filter((c) => !VALID_CATEGORIES.includes(c));
      if (invalid.length > 0) {
        return res.status(400).json({
          error: `无效的分类参数: ${invalid.join(', ')}。可选值: ${VALID_CATEGORIES.join(',')}`,
        });
      }
      categoryFilter = new Set(requested);
    }

    const sinceMs = parseSinceTimestamp(req.query.since);
    if (Number.isNaN(sinceMs)) {
      return res.status(400).json({
        error: '无效的 since 时间戳，请传入 Unix 秒/毫秒时间戳或 ISO 8601 时间字符串',
      });
    }

    const confirmedOnly =
      req.query.confirmed_only === 'true' || req.query.confirmed_only === '1';
    const bypassCache = req.query.nocache === '1';

    let docs;
    if (sinceMs !== null) {
      // Indexed single-field query: only pulls records modified after sinceMs
      const snap = await memesCollection
        .where('updated_at_ms', '>', sinceMs)
        .orderBy('updated_at_ms', 'asc')
        .get();
      docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else {
      docs = await getAllMemeDocsCached(bypassCache);
      docs = [...docs].sort((a, b) => (b.updated_at_ms || 0) - (a.updated_at_ms || 0));
    }

    const filtered = docs.filter((item) => {
      if (categoryFilter && !categoryFilter.has(item.category)) return false;
      if (confirmedOnly && item.confirmed === false) return false;
      return true;
    });

    const payload = filtered.map(formatMemeForBot);
    const body = JSON.stringify(payload);
    const etag = `"${crypto.createHash('sha1').update(body).digest('hex')}"`;

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.setHeader('ETag', etag);
    res.setHeader('X-Server-Time', String(Date.now()));
    res.setHeader('X-Total-Count', String(payload.length));

    if (req.get('if-none-match') === etag) {
      return res.status(304).end();
    }
    return res.status(200).send(body);
  } catch (err) {
    console.error('[GET /api/bot/memes] Error:', err);
    return res.status(500).json({ error: '读取梗库失败，请稍后重试' });
  }
});

// ============================================================================
// Muse REST API (API Key Authenticated, Always Returns JSON Array on Success)
// ============================================================================
app.use('/api/memes', requireMuseApiKey);

// GET /api/memes?category=cs&q=关键词&sort=heat|updated_at|created_at|key&confirmed=true|false&game_name=xxx
app.get('/api/memes', async (req, res) => {
  try {
    const rawCategory = String(req.query.category || '').trim();
    let categoryFilter = null;
    if (rawCategory) {
      const requested = rawCategory
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
      const invalid = requested.filter((c) => !VALID_CATEGORIES.includes(c));
      if (invalid.length > 0) {
        return res.status(400).json({
          error: `无效的 category 参数: ${invalid.join(', ')}`,
        });
      }
      categoryFilter = new Set(requested);
    }

    const q = String(req.query.q || '').trim().toLowerCase();
    const gameNameFilter = String(req.query.game_name || '').trim().toLowerCase();
    const confirmedParam = req.query.confirmed;
    const sortBy = String(req.query.sort || 'updated_at').trim().toLowerCase();
    const sinceMs = parseSinceTimestamp(req.query.since);
    if (Number.isNaN(sinceMs)) {
      return res.status(400).json({ error: '无效的 since 时间戳' });
    }

    let snap;
    if (sinceMs !== null) {
      snap = await memesCollection.where('updated_at_ms', '>', sinceMs).get();
    } else if (categoryFilter && categoryFilter.size === 1) {
      const [singleCategory] = [...categoryFilter];
      snap = await memesCollection.where('category', '==', singleCategory).get();
    } else {
      snap = await memesCollection.get();
    }

    let items = snap.docs.map((d) => d.data());

    if (categoryFilter && categoryFilter.size > 1) {
      items = items.filter((item) => categoryFilter.has(item.category));
    }

    if (gameNameFilter) {
      items = items.filter(
        (item) => String(item.game_name || '').toLowerCase() === gameNameFilter
      );
    }

    if (confirmedParam === 'true' || confirmedParam === 'false') {
      const target = confirmedParam === 'true';
      items = items.filter((item) => Boolean(item.confirmed) === target);
    }

    if (q) {
      items = items.filter((item) => {
        const haystack = [
          item.key,
          item.desc,
          item.cs_part,
          item.anime_part,
          item.game_name,
          item.source,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    items.sort((a, b) => {
      if (sortBy === 'heat') {
        const diff = Number(b.heat || 0) - Number(a.heat || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'created_at') {
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      } else if (sortBy === 'key') {
        return String(a.key || '').localeCompare(String(b.key || ''), 'zh-CN');
      }
      return Number(b.updated_at_ms || 0) - Number(a.updated_at_ms || 0);
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(items.map(formatMemeForApi));
  } catch (err) {
    console.error('[GET /api/memes] Error:', err);
    return res.status(500).json({ error: '查询梗条目失败' });
  }
});

// POST /api/memes (supports single object OR array for batch import; ?upsert=true updates duplicates)
app.post('/api/memes', async (req, res) => {
  try {
    const isBatch = Array.isArray(req.body);
    const entries = isBatch ? req.body : [req.body];
    if (entries.length === 0) {
      return res.status(400).json({ error: '请求体不能为空' });
    }
    if (entries.length > 1000) {
      return res.status(400).json({ error: '单次批量导入最多支持 1000 条' });
    }

    const upsert =
      req.query.upsert === 'true' ||
      req.query.upsert === '1' ||
      req.query.mode === 'overwrite';

    // Deduplicate input payload by normalized key (last one wins within the same request)
    const dedupedInputMap = new Map();
    const validationErrors = [];

    entries.forEach((entry, idx) => {
      const check = validateAndBuildMeme(entry, { actorId: 'muse-api' });
      if (!check.ok) {
        validationErrors.push({
          index: idx,
          key: entry?.key ?? '',
          errors: check.errors,
        });
        return;
      }
      dedupedInputMap.set(check.docId, { raw: entry, docId: check.docId });
    });

    if (validationErrors.length > 0) {
      return res.status(400).json({
        error: '数据校验失败',
        details: validationErrors.slice(0, 20),
      });
    }

    // Fetch existing docs in chunks of 200 using getAll
    const docIds = [...dedupedInputMap.keys()];
    const existingMap = new Map();
    for (let i = 0; i < docIds.length; i += 200) {
      const slice = docIds.slice(i, i + 200);
      const refs = slice.map((id) => memesCollection.doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach((snap) => {
        if (snap.exists) {
          existingMap.set(snap.id, snap.data());
        }
      });
    }

    // Single-item duplicate check without upsert -> return 409 Conflict with existing entry
    if (!isBatch && !upsert && existingMap.size > 0) {
      const existingDoc = [...existingMap.values()][0];
      return res.status(409).json({
        error: `梗「${existingDoc.key}」已存在，请使用 PUT /api/memes/${encodeURIComponent(existingDoc.key)} 或 POST /api/memes?upsert=true 更新解释`,
        existing: [formatMemeForApi(existingDoc)],
      });
    }

    const now = new Date();
    const toWrite = [];
    const results = [];

    for (const [docId, { raw }] of dedupedInputMap.entries()) {
      const existing = existingMap.get(docId) || null;
      if (existing && !upsert) {
        // In batch mode without upsert, skip duplicates while keeping existing in output or skipping write
        continue;
      }
      const built = validateAndBuildMeme(raw, {
        existing,
        actorId: 'muse-api',
        now,
      });
      toWrite.push({ docId, data: built.data });
      results.push(formatMemeForApi(built.data));
    }

    // Commit in Firestore batches of 400
    for (let i = 0; i < toWrite.length; i += 400) {
      const chunk = toWrite.slice(i, i + 400);
      const batch = db.batch();
      chunk.forEach(({ docId, data }) => {
        batch.set(memesCollection.doc(docId), data);
      });
      await batch.commit();
    }

    invalidateBotCache();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(isBatch ? 200 : 201).json(results);
  } catch (err) {
    console.error('[POST /api/memes] Error:', err);
    return res.status(500).json({ error: '写入梗条目失败' });
  }
});

// PUT /api/memes/:key (updates an existing meme by key)
async function handleUpdateMeme(req, res) {
  try {
    const rawKey = req.params.key || req.query.key;
    if (!rawKey) {
      return res.status(400).json({ error: '缺少梗名 (key)' });
    }
    const existingSnap = await findMemeDocByKey(rawKey);
    if (!existingSnap) {
      return res.status(404).json({ error: `未找到梗「${rawKey}」` });
    }
    const existingData = existingSnap.data();

    const mergedInput = {
      ...existingData,
      ...req.body,
      key: req.body?.key ? String(req.body.key).trim() : existingData.key,
    };

    const built = validateAndBuildMeme(mergedInput, {
      existing: existingData,
      actorId: 'muse-api',
      now: new Date(),
    });
    if (!built.ok) {
      return res.status(400).json({ error: '数据校验失败', details: built.errors });
    }

    // If the key was renamed, check collision on new docId and migrate atomically
    if (built.docId !== existingSnap.id) {
      const targetSnap = await memesCollection.doc(built.docId).get();
      if (targetSnap.exists) {
        return res.status(409).json({
          error: `目标梗名「${built.data.key}」已存在`,
          existing: [formatMemeForApi(targetSnap.data())],
        });
      }
      const batch = db.batch();
      batch.set(memesCollection.doc(built.docId), built.data);
      batch.delete(existingSnap.ref);
      await batch.commit();
    } else {
      await existingSnap.ref.set(built.data);
    }

    invalidateBotCache();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json([formatMemeForApi(built.data)]);
  } catch (err) {
    console.error('[PUT /api/memes/:key] Error:', err);
    return res.status(500).json({ error: '更新梗条目失败' });
  }
}

app.put('/api/memes/:key', handleUpdateMeme);
app.put('/api/memes', handleUpdateMeme);

// DELETE /api/memes/:key
async function handleDeleteMeme(req, res) {
  try {
    const rawKey = req.params.key || req.query.key;
    if (!rawKey) {
      return res.status(400).json({ error: '缺少梗名 (key)' });
    }
    const existingSnap = await findMemeDocByKey(rawKey);
    if (!existingSnap) {
      return res.status(404).json({ error: `未找到梗「${rawKey}」` });
    }
    const deleted = formatMemeForApi(existingSnap.data());
    await existingSnap.ref.delete();

    invalidateBotCache();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json([deleted]);
  } catch (err) {
    console.error('[DELETE /api/memes/:key] Error:', err);
    return res.status(500).json({ error: '删除梗条目失败' });
  }
}

app.delete('/api/memes/:key', handleDeleteMeme);
app.delete('/api/memes', handleDeleteMeme);

// Serve Vite production build
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: '1h', index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('Frontend build not found. Run `npm run build` first.');
  });
}

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
