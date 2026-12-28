export const VALID_CATEGORIES = ['cs', 'anime', 'cross', 'game', 'internet'];

export const CATEGORY_META = {
  cs: {
    id: 'cs',
    label: 'CS 梗',
    shortLabel: 'CS',
    description: '选手 / 战队外号、赛事经典名场面',
  },
  anime: {
    id: 'anime',
    label: '二次元梗',
    shortLabel: '二次元',
    description: 'MyGO/Mujica、孤独摇滚、FX战士久留美等',
  },
  cross: {
    id: 'cross',
    label: 'CS×二次元融合',
    shortLabel: '融合梗',
    description: '需分别标注 CS 部分与二次元部分出处',
  },
  game: {
    id: 'game',
    label: '游戏热门梗',
    shortLabel: '游戏梗',
    description: '三角洲行动、无畏契约、原神等黑话与热梗',
  },
  internet: {
    id: 'internet',
    label: '互联网梗',
    shortLabel: '互联网',
    description: '全网热梗、流行语、抽象文化与网络名场面',
  },
};

export const PRESET_SOURCES = ['小黑盒', '完美梗百科', '用户教的', '社区'];

export const PRESET_GAMES = ['三角洲行动', '无畏契约', '原神', '英雄联盟', 'Apex 英雄'];

// Pure-JS synchronous SHA-256 (UTF-8) so browser and Node.js generate identical
// deterministic Firestore document IDs without needing secure-context crypto.subtle.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function normalizeMemeKey(key) {
  return String(key ?? '').trim().toLowerCase();
}

export function getMemeDocId(key) {
  const normalized = normalizeMemeKey(key);
  if (!normalized) return '';
  return `m_${sha256Hex(normalized).slice(0, 32)}`;
}

export function validateAndBuildMeme(input, options = {}) {
  const {
    existing = null,
    actorId = 'api',
    now = new Date(),
  } = options;

  const errors = [];
  const key = String(input?.key ?? '').trim();
  const desc = String(input?.desc ?? '').trim();
  const category = String(input?.category ?? '').trim().toLowerCase();
  const rawCsPart = String(input?.cs_part ?? '').trim();
  const rawAnimePart = String(input?.anime_part ?? '').trim();
  const rawGameName = String(input?.game_name ?? '').trim();
  const source = String(input?.source ?? '社区').trim() || '社区';

  if (!key) errors.push('梗名 (key) 不能为空');
  else if (key.length > 120) errors.push('梗名长度不能超过 120 字符');

  if (!desc) errors.push('解释/出处 (desc) 不能为空');
  else if (desc.length > 2000) errors.push('解释长度不能超过 2000 字符');

  if (!VALID_CATEGORIES.includes(category)) {
    errors.push(`分类 (category) 必须是 ${VALID_CATEGORIES.join(' / ')} 之一`);
  }

  if (category === 'cross') {
    if (!rawCsPart) errors.push('融合梗必须填写 CS 部分来源 (cs_part)');
    else if (rawCsPart.length > 500) errors.push('cs_part 不能超过 500 字符');
    if (!rawAnimePart) errors.push('融合梗必须填写二次元部分来源 (anime_part)');
    else if (rawAnimePart.length > 500) errors.push('anime_part 不能超过 500 字符');
  }

  if (category === 'game') {
    if (!rawGameName) errors.push('游戏梗必须填写所属游戏名 (game_name)');
    else if (rawGameName.length > 80) errors.push('game_name 不能超过 80 字符');
  }

  if (source.length > 60) {
    errors.push('来源 (source) 不能超过 60 字符');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const confirmed =
    typeof input?.confirmed === 'boolean'
      ? input.confirmed
      : input?.confirmed === undefined && existing
        ? Boolean(existing.confirmed)
        : input?.confirmed === 'false' || input?.confirmed === false
          ? false
          : true;

  let heat = existing ? Number(existing.heat || 0) : 0;
  if (input?.heat !== undefined && input?.heat !== null && input?.heat !== '') {
    const parsedHeat = Number(input.heat);
    if (Number.isFinite(parsedHeat) && parsedHeat >= 0) {
      heat = Math.min(10000000, Math.floor(parsedHeat));
    }
  }

  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();

  const createdAt =
    existing?.created_at ||
    (typeof input?.created_at === 'string' && !Number.isNaN(Date.parse(input.created_at))
      ? new Date(input.created_at).toISOString()
      : nowIso);

  const doc = {
    key,
    key_lower: normalizeMemeKey(key),
    desc,
    category,
    cs_part: category === 'cross' ? rawCsPart : '',
    anime_part: category === 'cross' ? rawAnimePart : '',
    game_name: category === 'game' ? rawGameName : '',
    source,
    confirmed,
    heat,
    created_at: createdAt,
    updated_at: nowIso,
    updated_at_ms: nowMs,
    owner_id: existing?.owner_id || String(actorId),
    updated_by: String(actorId),
  };

  return {
    ok: true,
    docId: getMemeDocId(key),
    data: doc,
  };
}

export function formatMemeForApi(doc) {
  return {
    key: doc.key || '',
    desc: doc.desc || '',
    category: doc.category || 'cs',
    cs_part: doc.category === 'cross' ? doc.cs_part || '' : '',
    anime_part: doc.category === 'cross' ? doc.anime_part || '' : '',
    game_name: doc.category === 'game' ? doc.game_name || '' : '',
    source: doc.source || '社区',
    confirmed: Boolean(doc.confirmed),
    heat: Number(doc.heat || 0),
    created_at: doc.created_at || '',
    updated_at: doc.updated_at || '',
  };
}

export function formatMemeForBot(doc) {
  let formattedDesc = String(doc.desc || '').trim();
  if (doc.category === 'cross') {
    const csPart = String(doc.cs_part || '').trim();
    const animePart = String(doc.anime_part || '').trim();
    formattedDesc = `【CS】${csPart}；【二次元】${animePart}。${formattedDesc}`;
  } else if (doc.category === 'game') {
    const gameName = String(doc.game_name || '').trim();
    if (gameName) {
      formattedDesc = `【${gameName}】${formattedDesc}`;
    }
  }
  if (doc.confirmed === false) {
    formattedDesc = `${formattedDesc}（待确认）`;
  }
  return {
    key: doc.key || '',
    desc: formattedDesc,
  };
}

export function parseSinceTimestamp(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  const str = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num) || num < 0) return Number.NaN;
    // Heuristic: <= 1e11 means seconds (up to year 5138), otherwise milliseconds
    return num < 1e11 ? Math.floor(num * 1000) : Math.floor(num);
  }
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}
