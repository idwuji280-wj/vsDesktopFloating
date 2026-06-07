# Claude Code 桌面悬浮通知窗 — 实施计划

## 背景

在 VS Code 中使用 Claude Code 时，当命令需要用户授权或执行完毕，用户若在其他窗口工作会错过提示导致会话阻塞。本项目创建一个桌面悬浮窗，自动将 Claude Code 状态翻译为中文并以 Cyber Neon 科技感动效提醒用户。

## 核心交互模式：呼吸胶囊 → 展开卡片

```
收起状态（默认 80×32px）         展开状态（hover, 360×自适应高度）
┌──────────────┐                ┌──────────────────────────┐
│ 🔵 ●●● 等待中 │  ──hover──→    │ 🔵 是否删除 auth.ts？      │
└──────────────┘                │                          │
                                │ [允许] [拒绝] [查看详情]    │
                                │                          │
                                │ 状态条（原胶囊内容）        │
                                └──────────────────────────┘
```

- **默认**：胶囊条从右侧滑入，只显示状态圆点 + 简短标签，呼吸灯持续提醒
- **Hover**：胶囊展开为完整卡片（200ms），显示中文提示 + 按钮
- **移出**：800ms 延迟后自动收回收起状态
- **点击**：立即执行动作并滑出消失

## 架构决策总览

| 决策点 | 选择 |
|--------|------|
| 悬浮窗技术 | Electron 独立进程，用户单独安装 |
| PTY 方案 | 路线 A：扩展主动 spawn Claude Code 到专用终端 |
| 输出解析 | ANSI 清洗 + 状态机（IDLE/PROCESSING/WAITING_USER/FINISHED） |
| 翻译 | P1：纯静态映射 JSON（50条）+ 占位符。后续可选 API/Ollama |
| 通信 | WebSocket 127.0.0.1 随机端口 + UUID Token 命令行传参 |
| 备用通信 | 不做，断线自动重启窗口进程 |
| 多显示器 | 窗口出现在 VS Code 所在屏幕右下角，避开任务栏 |
| 多会话 | 消息队列 + 会话 ID 标签，窗口顶部显示来源终端名 |
| 项目结构 | 根 package.json + npm workspaces（shared/extension/overlay） |
| 开发/分发 | 开发期直接 spawn Electron；打包期 electron-builder → bin/ |

## UI 设计规范

### 视觉风格：Cyber Neon
- 深黑底色 + 霓虹蓝紫渐变边框 + 发光文字 + 扫描线纹理
- 全圆角 16px，毛玻璃半透明
- 字体栈：`JetBrains Mono, Cascadia Code, Consolas, Microsoft YaHei, PingFang SC, monospace`

### 按钮：幽灵按钮 Outline
- 默认：透明底 + 1px 霓虹蓝边框 `rgba(0,200,255,0.4)`
- Hover：发光 `box-shadow: 0 0 12px` + 背景半透明填充 `rgba(0,200,255,0.1)` + 点击水波纹
- 数量动态：2 或 3 个，宽度自适应

### 动效体系（全部开启）
| 动效 | 描述 |
|------|------|
| 入场 | 从右侧滑入 translateX，300ms cubic-bezier(0.16,1,0.3,1) |
| 呼吸灯 | 边框颜色蓝↔紫循环（3s），box-shadow 0→8px↔20px（2s） |
| 扫描线 | 对角线亮线周期性扫过（3s），hover 加速至 1s |
| 展开/收起 | 宽度 80→360px（200ms ease-out），文字淡入，按钮滑出 |
| 状态色 | 普通=蓝紫，危险=橙红(1s 加速)，完成=翠绿(2s 后淡出) |
| 音效 | Web Audio API 合成科技感提示音，可设置关闭 |

### 胶囊收起态（80×32px）
- 内容：状态圆点（🔵🟠🟢）+ 简短标签（"等待确认"/"已完成"/"危险操作"）
- 关闭按钮：hover 胶囊时才显示
- 位置记忆：用户拖动后记录坐标，重启恢复

### 「详情」按钮
- 点击后卡片原地展开更多信息（原文、文件路径、时间戳）
- 不跳转 VS Code，在展开区域内显示

## 通信协议

```
扩展 → 窗口:
{ type:"prompt", id, sessionId, sessionLabel, text, originalText, buttons, urgency }

窗口 → 扩展:
{ type:"action", id, button }

心跳: 每 5s，超时 15s → 重启窗口进程
```

## 翻译方案

- L1 静态映射 JSON（packages/extension/src/translate/zh-CN.json）：预置 50 条常见提示
- 支持占位符 `%file%`、`%command%` 等
- 未匹配 → 显示原文 + 灰色小字「（待翻译）」
- 用户可放 `~/.claude/claude-code-prompts.json` 覆盖默认映射
- 后续可选：DeepL API / Google Translate / Ollama 本地模型

## 项目文件结构

```
e:\vs code\
├── package.json                    ← npm workspaces 根
├── packages/
│   ├── shared/
│   │   ├── package.json
│   │   └── src/
│   │       └── protocol.ts         ← 消息类型定义
│   ├── extension/                  ← VS Code 扩展
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── extension.ts        ← 入口
│   │       ├── pty/
│   │       │   ├── ClaudePty.ts    ← 自定义 PTY
│   │       │   └── AnsiStripper.ts ← ANSI 清洗
│   │       ├── parser/
│   │       │   ├── StateMachine.ts ← 状态机解析
│   │       │   └── patterns.ts     ← 匹配规则
│   │       ├── translate/
│   │       │   ├── Translator.ts   ← 翻译主逻辑
│   │       │   └── zh-CN.json      ← 静态映射表
│   │       ├── comm/
│   │       │   └── WsServer.ts     ← WebSocket 服务端
│   │       ├── window/
│   │       │   └── WindowManager.ts← 悬浮窗进程管理
│   │       └── status/
│   │           └── StatusBar.ts    ← 状态栏集成
│   └── overlay/                    ← Electron 悬浮窗
│       ├── package.json
│       ├── electron-builder.yml
│       └── src/
│           ├── main.ts             ← Electron 主进程
│           ├── preload.ts          ← contextBridge
│           └── renderer/
│               ├── index.html
│               ├── style.css       ← 全部样式 + 动效
│               ├── app.js          ← WebSocket + 状态管理
│               └── effects.js      ← 动效函数库
├── .claude/
│   └── CLAUDE.md                   ← 项目 AI 指令
└── README.md
```

## 开发阶段

### 第一阶段：核心通道 + 基础 UI
1. 搭建 npm workspaces 项目骨架
2. 实现扩展 PTY 接管（ClaudePty + AnsiStripper）
3. 实现状态机解析（IDLE/PROCESSING/WAITING_USER/FINISHED）
4. 搭建 Electron 窗口骨架（main + preload + renderer）
5. 实现 WebSocket 双向通信
6. 实现胶囊收起态 + hover 展开卡片（基础版，先不做全套动效）
7. 实现静态翻译映射
8. 闭环：PTY 输出 → 检测 → 翻译 → 发送窗口 → 用户点击 → 写回 PTY

### 第二阶段：体验升华
1. 全套 Cyber Neon 动效（呼吸灯、扫描线、入场动画、展开动画）
2. 按钮水波纹 + hover 发光
3. 状态色映射（普通/危险/完成）
4. 窗口位置记忆 + 多显示器适配
5. 关闭按钮（hover 显示）
6. 详情独立展开
7. 勿扰模式 + 状态栏集成
8. Web Audio API 提示音

### 第三阶段：健壮与优化
1. 多会话支持 + 请求队列
2. 心跳检测 + 自动重启
3. 性能优化（失焦降帧、闲置 GC）
4. 跨平台打包测试

## 验证方式

- 扩展：`F5` 在 VS Code 中启动扩展调试
- 浮窗：`npm run dev:overlay` 启动 Electron 开发模式
- 集成测试：启动扩展 → 调起 Claude Code → 触发确认 → 浮窗弹胶囊 → hover 展开 → 点击按钮 → PTY 收到输入
