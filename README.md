# ListenTalk — 面向中国大陆的商业级英语综合训练平台

集 **听力精听与听写（Listening）**、**FSRS 单词读写与造句精批（Vocabulary）**、**音素级跟读打分与 AI 情景口语（Speaking）** 于一体的跨端英语学习平台。

## 核心技术栈

> 详细学习功能全景说明（四步精听法、连读与长难句拆解、文档 FSRS 染色、听音辨义、AI 生词串联故事、免打字语音口语、A/B 对比纠音与听后复述）见 [docs/LEARNING_FEATURES.md](docs/LEARNING_FEATURES.md)。

- **客户端（首发 Windows / macOS，预适配 Android）**：`Tauri 2.0` + `React 19` + `TypeScript` + `Tailwind CSS v4` + `Zustand` + 本地 `Rust SQLite (WAL)`
- **商业高性能后端**：`Rust (Axum + Tokio)` + `SQLite (开发零依赖) / PostgreSQL (生产迁移已内置)` + `DashMap / Redis` 缓存 + `JWT`
- **共享核心引擎（`crates/listentalk-core`）**：客户端与服务端共享 **FSRS v5** 记忆调度引擎与词级 **LCS 听写 Diff** 引擎，彻底保证跨端调度一致
- **国内商业 AI 与评测底座**：
  - **阿里云百炼 DashScope**：`Qwen-Turbo`（高频语境查词 + 缓存）、`Qwen-Plus`、`Qwen-Omni-Realtime`（实时语音外教）、`CosyVoice`
  - **DeepSeek 官方 API**：`DeepSeek-V3`（造句写作精批、语法纠错、情景口语陪练）
  - **口语发音评测**：**科大讯飞 ISE** / **驰声 Chivox** 可插拔音素级打分适配器
  - **商业支付**：中国大陆 **微信支付 Native v3** / **支付宝** 订单收银台架构

## 目录结构

```text
ListenTalk/
├── crates/
│   └── listentalk-core/          # 客户端与服务端共用的 Rust 核心库 (FSRS v5 / 听写 Diff / 领域模型)
├── apps/
│   ├── server/                   # 高性能 Rust (Axum) 商业后端与 AI 编排网关
│   │   └── migrations/           # 生产级 PostgreSQL 建表脚本 (阿里云 RDS)
│   └── client/                   # Tauri 2.0 + React 19 客户端 (支持桌面与未来 Android 打包)
│       ├── src/                  # React 响应式前端 (桌面侧边栏 + 移动底部 Tab)
│       └── src-tauri/            # Tauri 2 Rust 原生层 (Local-First SQLite + 同步队列)
└── packages/
    └── shared-types/             # TypeScript 共享 API 契约
```

## 快速启动

### 1. 配置环境变量（可选）
```powershell
Copy-Item .env.example .env
```
> 不填写外部 API Key 也可直接运行：AI 查词、造句批改、情景对话、讯飞/驰声评测与微信/支付宝收单均内置了**完整可交互的本地沙盒模式**；填入真实密钥后自动切换生产级云端调用。

### 2. 启动高性能 Rust 商业后端
```powershell
pnpm dev:server
# 默认监听 http://127.0.0.1:8080
```

### 3. 启动前端（浏览器开发预览 或 Tauri 2 桌面客户端）
```powershell
# 安装前端依赖
pnpm install

# 方式 A：启动 Tauri 2.0 原生桌面客户端（含本地 SQLite）
pnpm tauri:dev

# 方式 B：仅启动浏览器前端预览（自动直连本地后端）
pnpm dev:client
```

### 4. 后续 Android 端构建准备
```powershell
# 配置好 Android SDK / NDK 与 Rust Android targets 后执行：
pnpm --filter @listentalk/client tauri android init
pnpm --filter @listentalk/client tauri android dev
```
