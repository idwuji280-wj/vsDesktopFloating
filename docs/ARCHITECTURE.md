# Claude Code 桌面悬浮通知窗 — 架构文档 & 交接说明

> **状态**：第一阶段代码完成、编译通过。Electron 悬浮窗因二进制兼容性问题待替换方案。
> **最后更新**：2026-06-06

---

## 一、项目概述

在 VS Code 中使用 Claude Code 时，当命令需要用户授权或执行完毕，用户若在其他窗口工作会错过提示导致会话阻塞。

**解决方案**：创建一个桌面级悬浮小窗，自动检测 Claude Code 状态，翻译为中文，通过 Cyber Neon 科技感动效提醒用户。用户点击按钮即可响应，无需切回 VS Code。

### 核心交互模式

```
收起状态（默认 80×32px）         展开状态（hover）
┌──────────────┐                ┌──────────────────────────┐
│ 🔵 ●●● 等待中 │  ──hover──→    │ 🔵 是否删除 auth.ts？      │
└──────────────┘                │                          │
                                │ [允许] [拒绝] [查看详情]    │
                                └──────────────────────────┘
```

---

## 二、整体架构

```
┌─────────────────────┐         ┌──────────────────────┐
│   VS Code 扩展       │  WS     │  桌面悬浮窗程序        │
│   (TypeScript)       │◄───────►│  (Electron/待替换)     │
│                     │ 127.0.0.1│                       │
│  ├─ PTY 接管         │         │  ├─ 胶囊态 (80×32)     │
│  ├─ 状态机解析       │         │  ├─ 卡片态 (360×auto)  │
│  ├─ 翻译模块         │         │  ├─ 动效渲染           │
│  ├─ WebSocket 服务端  │         │  └─ 按钮交互           │
│  └─ 窗口进程管理      │         │                       │
└──────────┬──────────┘         └──────────────────────┘
           │ spawn
           ▼
┌─────────────────────┐
│   Claude Code CLI    │
│   (pty 子进程)        │
└─────────────────────┘
```

**核心原则**：
- VS Code 扩展是"大脑"——所有业务逻辑（检测、翻译、通信）
- 悬浮窗是"皮肤"——只接收展示指令，回传按钮事件
- 两者通过本地 WebSocket 全双工通信

---

## 三、项目结构 & 文件说明

```
e:\vs code\
├── package.json                          # npm workspaces 根（3 个子包）
├── .claude/CLAUDE.md                     # 项目 AI 开发指令
│
├── packages/shared/                      # 🔷 共享类型定义（无外部依赖）
│   ├── package.json
│   ├── tsconfig.json
│   └── src/protocol.ts                   # ★ 消息类型：PromptMessage, ActionMessage 等
│
├── packages/extension/                   # 🔷 VS Code 扩展（TypeScript → 编译到 out/）
│   ├── package.json                      # 依赖: vscode, ws
│   ├── tsconfig.json
│   ├── .vscodeignore                     # 打包时排除源码
│   └── src/
│       ├── extension.ts                  # ★ 入口：注册命令、协调全部模块
│       ├── pty/
│       │   ├── ClaudePty.ts              # 自定义 Pseudoterminal：spawn Claude Code
│       │   └── AnsiStripper.ts           # ANSI 转义码清洗（去颜色码/光标控制）
│       ├── parser/
│       │   ├── StateMachine.ts           # 状态机：IDLE→PROCESSING→WAITING_USER→FINISHED
│       │   └── patterns.ts               # 11 条正则匹配规则
│       ├── translate/
│       │   ├── Translator.ts             # L1 静态翻译 + 占位符填充
│       │   └── zh-CN.json                # 12 组中文翻译映射（50+ 条英文模式）
│       ├── comm/
│       │   └── WsServer.ts               # WebSocket 服务端（含心跳 5s/超时 15s）
│       ├── window/
│       │   └── WindowManager.ts          # Electron 进程启动/监控/重启
│       └── status/
│           └── StatusBar.ts              # VS Code 底部状态栏 + 勿扰模式
│
├── packages/overlay/                     # 🔷 Electron 悬浮窗（纯 JavaScript）
│   ├── package.json                      # 依赖: electron 28
│   ├── electron-builder.yml              # 打包配置
│   └── src/
│       ├── main.js                       # Electron 主进程：窗口创建/位置/胶囊↔卡片切换
│       ├── preload.js                    # contextBridge 安全桥接（仅暴露 expandCard 等）
│       └── renderer/
│           ├── index.html                # 单页 HTML 结构
│           ├── style.css                 # ★ Cyber Neon 全套样式 + CSS 动画
│           ├── app.js                    # ★ WebSocket 客户端 + UI 状态管理
│           └── effects.js                # 动效函数库（水波纹、音效、状态色）
│
├── .vscode/
│   ├── launch.json                       # F5 调试扩展
│   └── tasks.json                        # npm build/watch 任务
│
└── docs/
    └── ARCHITECTURE.md                   # 本文档
```

---

## 四、各模块功能清单

### 4.1 共享协议 (`packages/shared/src/protocol.ts`)

| 类型 | 方向 | 用途 |
|------|------|------|
| `PromptMessage` | 扩展→窗口 | 提示文本、按钮、紧急程度 |
| `ActionMessage` | 窗口→扩展 | 用户点击了哪个按钮 |
| `HeartbeatMessage` | 窗口→扩展 | 每 5 秒心跳 |
| `HeartbeatAckMessage` | 扩展→窗口 | 心跳确认 |
| `AuthMessage` | 窗口→扩展 | 连接时发送 Token |
| `CloseMessage` | 扩展→窗口 | 关闭窗口指令 |

### 4.2 VS Code 扩展功能清单

| 功能 | 文件 | 状态 |
|------|------|------|
| PTY 接管 spawn Claude Code | `ClaudePty.ts` | ✅ 完成 |
| ANSI 转义码清洗 | `AnsiStripper.ts` | ✅ 完成 |
| 状态机解析（4 状态） | `StateMachine.ts` | ✅ 完成 |
| 11 条正则匹配规则 | `patterns.ts` | ✅ 完成 |
| L1 静态翻译（12 组映射） | `Translator.ts` + `zh-CN.json` | ✅ 完成 |
| WebSocket 服务端 + 心跳 | `WsServer.ts` | ✅ 完成 |
| Electron 进程管理 | `WindowManager.ts` | ✅ 代码完成，待 Electron 就绪 |
| 状态栏 + 勿扰模式 | `StatusBar.ts` | ✅ 完成 |
| 命令注册 (3 条命令) | `extension.ts` | ✅ 完成 |

### 4.3 Electron 悬浮窗功能清单

| 功能 | 文件 | 状态 |
|------|------|------|
| 窗口创建（无边框/置顶/透明） | `main.js` | ✅ 代码完成 |
| 胶囊↔卡片切换 IPC | `main.js` | ✅ 代码完成 |
| 窗口位置记忆 | `main.js` | ✅ 代码完成 |
| 安全桥接 | `preload.js` | ✅ 完成 |
| WebSocket 客户端 + 重连 | `app.js` | ✅ 完成 |
| Cyber Neon 全样式 | `style.css` | ✅ 完成 |
| 呼吸灯动画 | `style.css` | ✅ CSS @keyframes |
| 扫描线动画 | `style.css` | ✅ CSS @keyframes |
| 按钮水波纹 | `effects.js` | ✅ Canvas-free CSS |
| 提示音效 (Web Audio) | `effects.js` | ✅ 合成音 |
| 入场/淡出动画 | `style.css` + `app.js` | ✅ 完成 |
| hover 展开/收起 | `app.js` | ✅ 完成 |

---

## 五、已验证通过的项目

| 验证项 | 结果 |
|--------|------|
| TypeScript 编译 (shared) | ✅ 零错误 |
| TypeScript 编译 (extension) | ✅ 零错误，输出到 `out/` |
| JavaScript 语法检查 (overlay × 4) | ✅ `node -c` 全部通过 |
| 依赖安装 (shared + extension) | ✅ ws, vscode 等就绪 |
| 依赖安装 (Electron) | ⚠️ 已安装但二进制有问题（见下文） |

---

## 六、⚠️ 已遇坑：Electron `require('electron')` 问题

### 现象

在 Electron 主进程中执行 `const { app, BrowserWindow, ipcMain } = require('electron')`，所有变量均为 `undefined`。

### 调试过程

| 步骤 | 测试内容 | 结果 |
|------|---------|------|
| 1 | `electron.exe main.js --port=12345 --token=test` | `ipcMain` is undefined |
| 2 | `electron.exe .` (通过 package.json main) | 同上 |
| 3 | `node cli.js main.js` (通过 electron/cli.js) | 同上 |
| 4 | 3 行最小脚本: `const e = require('electron'); console.log(typeof e)` | 返回 `string`（npm 包路径），不是 API 对象 |
| 5 | 在 `/tmp/` 干净目录运行 | `MODULE_NOT_FOUND`（找不到 electron 模块） |
| 6 | 检查 `process.versions.electron` | 正确输出 `"28.3.3"`（确实在 Electron 内运行） |
| 7 | 检查 `require('electron')` 解析路径 | 命中了 `node_modules/electron/index.js`，该文件只返回 exe 路径字符串 |
| 8 | 检查 `process._linkedBinding` | 存在，但 `electron_common_*` 绑定不可用 |

### 根因分析

1. **npm workspaces 提升 (hoisting)**：`electron` 包被提升到根 `node_modules/`
2. **Electron 二进制来源**：使用 npmmirror.com 国内镜像下载
3. **Node.js 模块解析顺序**：`require('electron')` → 先在文件系统找到 `node_modules/electron/index.js` → 返回路径字符串
4. **期望行为**：Electron 应在 C++ 层拦截 `require('electron')`，在其到达文件系统之前返回内置 API 对象
5. **实际情况**：此 Electron 28.3.3 二进制文件的内置模块拦截未生效

### 已尝试的修复

| 尝试 | 结果 |
|------|------|
| 加 `nohoist` 阻止提升 | npm 仍然提升（npm 10 bug） |
| `--install-strategy=nested` | 仍然提升 |
| 从官方 GitHub 下载 Electron | ETIMEDOUT（被墙） |
| 修改 `index.js` 做运行时检测 | `Module._cache['electron']` 不可用 |
| `process._linkedBinding('electron_*')` | 绑定不存在 |

### 结论

**npmmirror.com 下载的 Electron 28.3.3 Windows 二进制文件，内置 `electron` 模块解析器不工作。**

---

## 七、建议的替代方案

### 方案 A：尝试其他 Electron 源/版本（风险：可能继续失败）

- 华为云镜像：`https://mirrors.huaweicloud.com/electron/`
- 腾讯云镜像：`https://mirrors.cloud.tencent.com/electron/`
- 换 Electron 27.x 或 26.x 版本
- 手动下载 electron.zip 并解压到 `node_modules/electron/dist/`

### 方案 B：Windows WebView2（推荐，如果先不做 macOS）

微软 WebView2 是 Edge 浏览器内核，Windows 10/11 自带，不需要下载 Chromium。

- 用 `npm install electron` 换为 `npm install webview2`（或直接用 COM 调用）
- 优点：零额外体积、系统自带、Native 窗口
- 缺点：仅 Windows

### 方案 C：Tauri（轻量，跨平台）

Rust 框架，用系统 WebView（Windows 用 WebView2，macOS 用 WKWebView）。

- 包体积 ~5MB（vs Electron 的 ~150MB）
- 需安装 Rust 工具链
- 通信用 Tauri Commands（IPC）替代 WebSocket

### 方案 D：Python + webview（最轻量）

```python
import webview
webview.create_window('Claude Notify', 'http://127.0.0.1:PORT/overlay')
```

- 跨平台，包体积 ~2MB
- HTML/CSS/JS 全部复用（现有的 style.css/app.js/effects.js 不改）
- 缺点：需用户安装 Python 或打包为 exe

---

## 八、给接手者的快速启动指南

### 环境要求
- Node.js 18+
- npm 9+
- VS Code（用于调试扩展）

### 安装

```bash
cd "e:/vs code"
npm install                              # 安装 shared + extension 依赖
cd packages/overlay
# 如果 Electron 问题解决：
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

### 编译 & 验证

```bash
# TypeScript 编译
npx tsc -p packages/shared/tsconfig.json --noEmit   # 应输出空（无错误）
npx tsc -p packages/extension/tsconfig.json --noEmit # 应输出空（无错误）

# 或一键编译
cd packages/extension && npm run build   # 输出 JS 到 out/
```

### 调试扩展

在 VS Code 中按 `F5`（已配置 `.vscode/launch.json`），会：
1. 自动编译 TypeScript
2. 启动扩展开发宿主
3. 按 `Ctrl+Shift+P` → `Claude Notify: 启动 Claude Code` 触发

### 当前阻塞

Electron 悬浮窗无法启动（`require('electron')` 返回 undefined）。需要先解决 Electron 二进制问题（见第七章）。

---

## 九、关键设计决策（不可随意推翻）

1. **PTY 路线 A**：扩展主动 spawn Claude Code，不监听普通终端
2. **纯静态翻译 P1**：不调用外部 API，隐私优先
3. **胶囊收起态是默认**：用户 hover 才展开，最小化干扰
4. **扩展是大脑，悬浮窗是皮肤**：不把业务逻辑放进 Electron
5. **npm workspaces single repo**：shared/extension/overlay 三个包共享协议类型

---

## 十、文件复用价值

如果替换 Electron 方案，以下文件 **完全不需要改**：

- `packages/shared/src/protocol.ts` — 协议类型
- `packages/extension/` — 全部文件（扩展端不关心悬浮窗用什么技术实现）
- `packages/overlay/src/renderer/style.css` — **全部 CSS + 动效**
- `packages/overlay/src/renderer/app.js` — **WebSocket 客户端逻辑**（仅需适配 IPC 层）
- `packages/overlay/src/renderer/effects.js` — **全部动效函数**
- `packages/overlay/src/renderer/index.html` — **全部 HTML 结构**

仅需要重写的：
- `packages/overlay/src/main.js` — 窗口创建部分（如果用 WebView2/Tauri/Python 替代）
- `packages/overlay/src/preload.js` — IPC 桥接部分
