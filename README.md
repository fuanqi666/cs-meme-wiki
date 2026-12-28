# CS 梗百科 (CS Meme Wiki)

一个记录与管理 **CS 热门梗、二次元梗、CS×二次元融合梗、热门游戏黑话、互联网热梗** 的全栈 Web 应用，提供移动端自适应界面、Google 登录权限控制、JSON 批量导入导出、面向 Muse 的全功能 REST API，以及面向 QQ 机器人（AstrBot）的高速增量只读接口。

## 核心特性

- **严格五类分库防混放**：
  - `cs`：CS 梗（选手/战队外号、赛事梗）
  - `anime`：二次元梗（MyGO/Mujica、孤独摇滚、FX 战士久留美等）
  - `cross`：CS × 二次元融合梗（强制拆分 `cs_part` 与 `anime_part` 两个来源字段）
  - `game`：其他游戏热门梗（强制标注 `game_name`，如三角洲行动、无畏契约、原神）
  - `internet`：互联网梗（全网热梗、流行语、抽象文化与网络名场面）
- **同名自动去重**：按 `key.trim().toLowerCase()` 生成确定性 SHA-256 文档 ID（`m_<32hex>`），前后端与 Firestore 安全规则三层防重，重复提交时即时提示已有解释并支持切换更新。
- **访客只读 / 仅管理员与 Muse 可写**：基于 Firebase Auth（Google Sign-In）与原生 Firestore Enterprise 数据库，访客与普通登录用户均为只读浏览（普通登录用户可给梗投票热度，每人每条限 1 票），仅管理员账号与持有 API Key 的 Muse 可新增、编辑、删除及批量导入梗条目。
- **Muse REST API**：`GET/POST/PUT/DELETE /api/memes`，支持 API Key 鉴权（服务端仅存单向 SHA-256 哈希，前端零硬编码），成功响应固定返回标准 JSON 数组，方便批量导入导出。
- **AstrBot 增量同步接口**：`GET /api/bot/memes?category=cs,anime,cross,game,internet&since=<timestamp>`，免登录只读，自动拼接融合梗来源与游戏名前缀，自带服务端缓存与 `Cache-Control` / `ETag` 缓存头。

## 目录结构

```text
├── server.js                          # Express 后端（Muse API、AstrBot API、热度事务、托管前端）
├── shared/memeSchema.js               # 前后端共享校验逻辑、SHA-256 去重 ID 与机器人拼接规则
├── src/
│   ├── App.jsx                        # 主界面（搜索、五类筛选、游戏子筛选、热度/时间排序）
│   ├── firebase.js                    # Firebase Web SDK 初始化与结构化错误处理
│   ├── index.css                      # 响应式现代 UI 样式
│   └── components/
│       ├── MemeCard.jsx               # 梗卡片（融合出处拆分、游戏标签、待确认提示）
│       ├── MemeModal.jsx              # 新增/编辑弹窗（实时同名检测与机器人预览）
│       ├── ImportExportModal.jsx      # JSON 批量导入（含校验/去重）与导出
│       └── ApiKeyModal.jsx            # 管理员在线密钥状态查看与一键轮换
├── firestore.rules                    # 最小权限 Firestore 安全规则（部署前需填入管理员邮箱）
├── firebase-blueprint.json            # Firestore 集合与实体 Schema 蓝图
├── firebase-applet-config.example.json # Firebase 前端配置模板
├── .firebaserc.example                # Firebase 项目绑定模板
└── .env.example                       # 服务端环境变量模板
```

## 快速开始

### 1. 准备配置文件（不纳入 Git 版本控制）

```bash
cp firebase-applet-config.example.json firebase-applet-config.json
cp .firebaserc.example .firebaserc
cp .env.example .env
```

1. 将你自己的 Firebase Web App 配置与命名 Firestore 数据库 ID（`firestoreDatabaseId`）填入 `firebase-applet-config.json`。
2. 在 `firestore.rules` 的 `isAdmin()` 函数中，将 `your-admin-email@example.com` 替换为你自己的管理员 Google 邮箱，并发布安全规则：
   ```bash
   gcloud alpha firebase security-rules release "cloud.firestore/<YOUR_DB_ID>" \
     --source=firestore.rules --project="<YOUR_PROJECT_ID>" --quiet
   ```
3. 生成 Muse API Key 及其 SHA-256 哈希，仅将哈希填入 `MUSE_API_KEY_SHA256`（切勿提交明文密钥）：
   ```bash
   node -e "const c=require('crypto'); const k='csmeme_'+c.randomBytes(24).toString('hex'); console.log('API_KEY='+k); console.log('MUSE_API_KEY_SHA256='+c.createHash('sha256').update(k).digest('hex'));"
   ```

### 2. 安装依赖并本地构建运行

```bash
npm install
npm run build
ADMIN_EMAIL="your-admin-email@example.com" \
MUSE_API_KEY_SHA256="<你的64位SHA256哈希>" \
npm start
```

## API 概览

### Muse 读写接口（需 `X-API-Key` 或 `Authorization: Bearer <key>`）

- `GET /api/memes?category=cs&q=关键词&sort=heat|updated_at&since=时间戳` — 返回完整字段 JSON 数组
- `POST /api/memes` — 支持单条对象或批量数组（最多 1000 条），`?upsert=true` 覆盖更新同名条目
- `PUT /api/memes/:key`（兼容 `PUT /api/memes?key=...`）— 按梗名更新条目
- `DELETE /api/memes/:key`（兼容 `DELETE /api/memes?key=...`）— 按梗名删除条目

### QQ 机器人（AstrBot）免登录只读接口

- `GET /api/bot/memes?category=cs,anime,cross,game&since=<timestamp>`
- 返回精简数组 `[{"key": "...", "desc": "..."}]`：
  - 融合梗自动拼接：`【CS】{cs_part}；【二次元】{anime_part}。{desc}`
  - 游戏梗自动拼接：`【{game_name}】{desc}`
  - 未确认条目末尾自动追加：`（待确认）`
- 响应头提供 `Cache-Control`、`ETag` 与 `X-Server-Time`（毫秒时间戳，供下次 `?since=` 增量同步）。

## 安全说明

- 所有密钥与项目配置（`.env*`、`firebase-applet-config.json`、`.firebaserc`）均已加入 `.gitignore`。
- 管理员登录网页后可通过右上角 **「API 密钥」** 随时轮换 Muse API Key，服务端仅将新哈希存入禁止客户端读写的 Firestore 私有文档 `_server_config/muse_auth`。
