# Claude Code 桌面悬浮通知窗 — 项目 AI 指令

## 项目概述

为 VS Code 中的 Claude Code 创建一个桌面悬浮通知窗。当 Claude Code 需要用户授权/确认时，自动弹出 Cyber Neon 风格的悬浮胶囊，hover 展开为卡片，用户点击按钮即可响应，无需切回 VS Code 终端。

## 核心架构

```
VS Code 扩展（主脑）          Electron 悬浮窗（纯展示+交互）
├── PTY 接管 spawn Claude     ├── 胶囊收起态 80×32px
├── ANSI 清洗 + 状态机解析     ├── Hover 展开卡片 360×自适应
├── 静态翻译映射 L1            ├── Cyber Neon 动效全套
├── WebSocket 服务端           ├── 按钮交互 → 回传消息
└── 窗口进程管理              └── WebSocket 客户端
         │                            │
         └──── WebSocket 127.0.0.1 ───┘
```

**关键原则**：
- 扩展是"大脑"：所有业务逻辑在扩展侧
- 悬浮窗是"皮肤"：只接收展示指令，回传按钮事件
- 共享协议类型在 `packages/shared/`

## 项目结构

```
e:\vs code\
├── package.json                    ← npm workspaces 根
├── packages/
│   ├── shared/src/protocol.ts      ← 消息类型定义（单一真相源）
│   ├── extension/                  ← VS Code 扩展
│   │   └── src/
│   │       ├── extension.ts        ← 入口：registerCommand, activate
│   │       ├── pty/                ← PTY 层
│   │       │   ├── ClaudePty.ts    ←   spawn Claude, 读写流
│   │       │   └── AnsiStripper.ts ←   去 ANSI 转义码
│   │       ├── parser/             ← 解析层
│   │       │   ├── StateMachine.ts ←   状态机: IDLE→PROCESSING→WAITING_USER→FINISHED
│   │       │   └── patterns.ts     ←   匹配规则配置
│   │       ├── translate/          ← 翻译层
│   │       │   ├── Translator.ts   ←   L1 静态映射 + 占位符填充
│   │       │   └── zh-CN.json      ←   50条中文对照表
│   │       ├── comm/WsServer.ts    ← WebSocket 服务端
│   │       ├── window/WindowManager.ts ← Electron 进程生命周期
│   │       └── status/StatusBar.ts ← 状态栏 + 勿扰模式
│   └── overlay/                    ← Electron 悬浮窗
│       └── src/
│           ├── main.ts             ← BrowserWindow 创建、置顶、位置
│           ├── preload.ts          ← contextBridge 暴露安全 API
│           └── renderer/
│               ├── index.html      ← 单页
│               ├── style.css       ← 全部样式 + CSS 动效
│               ├── app.js          ← WebSocket 客户端 + 状态管理
│               └── effects.js      ← 动效函数（呼吸灯/扫描线/波纹）
```

## 技术栈约束

| 层 | 语言 | 关键库 |
|----|------|--------|
| VS Code 扩展 | TypeScript | `@types/vscode`, `ws` |
| Electron 悬浮窗 | JavaScript（纯，不编译） | Electron 28+ |
| 共享类型 | TypeScript | 无依赖 |
| 翻译 | JSON | 无外部 API 调用（P1） |

## 通信协议（单一真相源在 packages/shared/src/protocol.ts）

```typescript
// 扩展 → 窗口
interface PromptMessage {
  type: 'prompt';
  id: string;              // UUID，唯一标识此次请求
  sessionId: string;       // 终端会话 ID
  sessionLabel: string;    // 终端显示名，如 "Claude #1 — src/"
  text: string;            // 翻译后的中文提示
  originalText: string;    // 英文原文（供详情查看）
  buttons: string[];       // 2~3 个按钮文案
  urgency: 'normal' | 'danger' | 'success';
}

// 窗口 → 扩展
interface ActionMessage {
  type: 'action';
  id: string;
  button: string;          // 用户点击的按钮文案
}

// 心跳
interface HeartbeatMessage {
  type: 'heartbeat' | 'heartbeat_ack';
}
```

## 开发约定

### TypeScript 规范
- 严格模式 `"strict": true`
- 所有函数标注返回类型
- 跨包引用通过 npm workspace 的包名（`@claude-notify/shared`）

### CSS 规范
- 所有动效使用 `transform` + `opacity`（GPU 加速，不触发重绘）
- 颜色使用 CSS 变量：`--neon-blue: #00c8ff`, `--neon-purple: #7b2fff`, `--danger: #ff4444`, `--success: #00ff88`
- 字体栈：`'JetBrains Mono', 'Cascadia Code', 'Consolas', 'Microsoft YaHei', 'PingFang SC', monospace`

### 命名约定
- 文件名：PascalCase（组件/类）、camelCase（工具函数）
- 扩展命令前缀：`claudeNotify.`（如 `claudeNotify.start`, `claudeNotify.toggleDnd`）
- WebSocket 消息 type：小写字符串

### 错误处理
- 所有 try-catch 必须包含错误日志（扩展用 `console.error` + `vscode.window.showErrorMessage`）
- 悬浮窗崩溃时扩展自动重启窗口进程，最多重试 3 次
- WebSocket 断线时窗口显示"连接断开"并 15s 后自动关闭

## 关键设计决策（不要推翻）

1. **PTY 路线 A**：扩展主动 spawn Claude Code，不监听普通终端 —— 可靠性和控制力优先
2. **纯静态翻译 P1**：不调用外部 API，隐私优先、零延迟、无网络依赖
3. **Electron 独立进程**：不做 VS Code Webview Panel —— 桌面置顶悬浮是核心需求
4. **胶囊收起态是默认**：不直接展示完整卡片 —— 用户主动 hover 才展开，最小化干扰
5. **npm workspaces**：单一仓库，shared/extension/overlay 三个包

## UI 状态机

```
IDLE ──→ 收到 prompt ──→ SLIDING_IN (300ms)
                              │
                              ▼
                         CAPSULE (80×32, 呼吸灯)
                              │
                    ┌── hover ──┐ 移出 800ms
                    ▼           ▼
                 CARD (360×)  CAPSULE
                    │
             点击按钮 │  点击详情
                    ▼           ▼
                 SLIDING_OUT   DETAIL_EXPAND
                    │
                    ▼
                  IDLE
```

## 启动命令

```bash
# 开发
cd packages/overlay && npm run dev    # Electron 开发模式（热重载）
# 扩展在 VS Code 中 F5 调试

# 类型检查
npx tsc -p packages/shared/tsconfig.json
npx tsc -p packages/extension/tsconfig.json

# 打包
cd packages/overlay && npm run build  # electron-builder
cd packages/extension && npx vsce package  # .vsix
```

## 参考文档

- VS Code Extension API: https://code.visualstudio.com/api
- Electron BrowserWindow: https://www.electronjs.org/docs/latest/api/browser-window
- WebSocket (ws): https://github.com/websockets/ws
- CSS Animation: https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Animations
