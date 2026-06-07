/**
 * Claude Notify — VS Code 扩展入口
 *
 * 职责：
 * 1. 注册命令（启动 Claude Code、切换勿扰、显示悬浮窗）
 * 2. 创建 PTY → spawn Claude → 状态机解析 → 翻译 → WebSocket 发送
 * 3. 管理 Electron 悬浮窗进程生命周期
 * 4. 接收悬浮窗按钮回传 → 写入 PTY
 */

import * as vscode from 'vscode';
import { ClaudePty } from './pty/ClaudePty';
import { StateMachine, State } from './parser/StateMachine';
import { Translator } from './translate/Translator';
import { WsServer } from './comm/WsServer';
import { WindowManager } from './window/WindowManager';
import { StatusBar, DndState } from './status/StatusBar';
import type { PromptMessage, ActionMessage, MatchResult } from '@claude-notify/shared';

// ============================================================
// 全局状态
// ============================================================

let wsServer: WsServer | null = null;
let windowManager: WindowManager | null = null;
let statusBar: StatusBar | null = null;
let translator: Translator | null = null;

/** 当前活跃的 PTY 会话 */
const activePtys: Map<string, { pty: ClaudePty; stateMachine: StateMachine }> = new Map();

/** 待发送的提示队列（窗口未连接时缓存） */
const pendingPrompts: PromptMessage[] = [];
let sessionCounter = 0;

// ============================================================
// 扩展生命周期
// ============================================================

export function activate(context: vscode.ExtensionContext): void {
  console.log('[Claude Notify] Extension activating...');

  // 初始化各模块
  translator = new Translator();
  windowManager = new WindowManager();
  statusBar = new StatusBar();

  // 启动 WebSocket 服务
  initWsServer();

  // 注册命令
  context.subscriptions.push(
    vscode.commands.registerCommand('claudeNotify.start', () => {
      startClaudeSession();
    }),
    vscode.commands.registerCommand('claudeNotify.toggleDnd', () => {
      toggleDnd();
    }),
    vscode.commands.registerCommand('claudeNotify.showOverlay', () => {
      ensureOverlayRunning();
    }),
    statusBar,
  );

  console.log('[Claude Notify] Extension activated');
}

export function deactivate(): void {
  console.log('[Claude Notify] Extension deactivating...');

  // 关闭所有 PTY
  for (const [, session] of activePtys) {
    session.pty.close();
  }
  activePtys.clear();

  // 关闭 WebSocket
  if (wsServer) {
    wsServer.sendClose();
    wsServer.stop();
  }

  // 关闭悬浮窗
  if (windowManager) {
    windowManager.kill();
  }

  console.log('[Claude Notify] Extension deactivated');
}

// ============================================================
// 核心流程
// ============================================================

/** 启动一个新的 Claude Code 会话 */
function startClaudeSession(): void {
  sessionCounter++;
  const sessionId = `claude-${sessionCounter}`;
  const sessionLabel = `Claude #${sessionCounter} — ${getWorkspaceName()}`;

  const stateMachine = new StateMachine();
  const pty = new ClaudePty(sessionLabel);

  // PTY 行输出 → 状态机 → 翻译 → 发送窗口
  pty.onOutput((line: string) => {
    const match = stateMachine.feedLine(line);
    if (match) {
      handleMatch(match, sessionId, sessionLabel);
    }
  });

  // PTY 退出 → 清理
  pty.onProcessExit((code: number | null) => {
    console.log(`[Claude Notify] Session ${sessionLabel} exited (code=${code})`);
    activePtys.delete(sessionId);

    // 发送完成通知
    const exitMatch: MatchResult = {
      patternId: code === 0 ? 'completion_done' : 'completion_error',
      translatedText: code === 0 ? '✅ 命令执行完成' : '❌ 命令执行出错',
      originalText: code === 0 ? 'Command finished' : 'Command failed',
      buttons: [{ label: '知道了', input: '' }],
      urgency: code === 0 ? 'success' : 'danger',
    };
    handleMatch(exitMatch, sessionId, sessionLabel);
  });

  // 创建终端
  const terminal = (vscode.window as any).createTerminal({
    name: `Claude Notify ${sessionCounter}`,
    pty,
  });
  terminal.show();

  activePtys.set(sessionId, { pty, stateMachine });
}

/** 处理匹配结果：翻译 + 构建消息 + 发送 */
function handleMatch(
  match: MatchResult,
  sessionId: string,
  sessionLabel: string,
): void {
  // 翻译（如果内置模板已经翻译了，就直接用）
  // Translator 提供额外的兜底和占位符处理
  const promptMsg: PromptMessage = {
    type: 'prompt',
    id: uuidv4(),
    sessionId,
    sessionLabel,
    text: match.translatedText,
    originalText: match.originalText,
    buttons: match.buttons.map((b) => b.label),
    urgency: match.urgency,
  };

  // 勿扰模式：仅状态栏提醒
  if (statusBar && statusBar.isDnd()) {
    statusBar.setPendingCount(pendingPrompts.length + 1);
    vscode.window.showInformationMessage(
      `[Claude Notify] ${match.translatedText}`,
      ...match.buttons.map((b) => b.label),
    ).then((selected) => {
      if (selected) {
        const btn = match.buttons.find((b) => b.label === selected);
        if (btn && btn.input) {
          const ptySession = activePtys.get(sessionId);
          if (ptySession) {
            ptySession.pty.write(btn.input);
          }
        }
      }
      statusBar?.setPendingCount(Math.max(0, pendingPrompts.length));
    });
    return;
  }

  // 确保悬浮窗在运行
  if (!ensureOverlayRunning()) {
    // 窗口没起来，排队
    pendingPrompts.push(promptMsg);
    if (statusBar) {
      statusBar.setPendingCount(pendingPrompts.length);
    }
    return;
  }

  // 发送
  sendOrQueue(promptMsg);
}

/** 发送消息或排队 */
function sendOrQueue(msg: PromptMessage): void {
  if (wsServer && wsServer.isConnected()) {
    if (!wsServer.sendPrompt(msg)) {
      pendingPrompts.push(msg);
    }
  } else {
    pendingPrompts.push(msg);
  }
  if (statusBar) {
    statusBar.setPendingCount(pendingPrompts.length);
  }
}

// ============================================================
// WebSocket 服务
// ============================================================

function initWsServer(): void {
  wsServer = new WsServer({
    onAction: (action: ActionMessage) => {
      // 用户点击按钮 → 找到对应的 PTY 会话 → 写入输入
      // 从 pending 或最近的消息中查找对应的 sessionId
      const allPrompts = [...pendingPrompts];
      const prompt = allPrompts.find((p) => p.id === action.id);
      if (prompt) {
        const session = activePtys.get(prompt.sessionId);
        if (session) {
          // 找到对应按钮的 input
          // 这里需要从原始 MatchResult 中查找，简化处理：
          // 根据按钮文案决定写入什么
          const input = resolveButtonInput(action.button);
          if (input) {
            session.pty.write(input);
          }
          session.stateMachine.reset();
        }
        // 从队列中移除
        const idx = pendingPrompts.indexOf(prompt);
        if (idx >= 0) {
          pendingPrompts.splice(idx, 1);
        }
      }
      if (statusBar) {
        statusBar.setPendingCount(pendingPrompts.length);
      }
    },
    onDisconnect: () => {
      console.log('[Claude Notify] Overlay disconnected');
      if (statusBar) {
        statusBar.setConnected(false);
      }
    },
    onConnected: () => {
      console.log('[Claude Notify] Overlay connected');
      if (statusBar) {
        statusBar.setConnected(true);
      }
      // 发送队列中的待处理提示
      flushPendingPrompts();
    },
  });

  wsServer.start().then(({ port, token }) => {
    console.log(`[Claude Notify] WebSocket server on port ${port}`);

    // 启动/重启悬浮窗
    if (windowManager) {
      windowManager.launch(port, token);
    }
  }).catch((err) => {
    console.error('[Claude Notify] Failed to start WebSocket server:', err);
    vscode.window.showErrorMessage('Claude Notify: WebSocket 服务启动失败');
  });
}

// ============================================================
// 辅助函数
// ============================================================

function ensureOverlayRunning(): boolean {
  if (!windowManager) {
    return false;
  }
  if (!windowManager.isAlive()) {
    // 需要重启
    if (wsServer) {
      windowManager.launch(wsServer.getPort(), wsServer.getToken());
    }
  }
  return windowManager.isAlive();
}

function flushPendingPrompts(): void {
  while (pendingPrompts.length > 0 && wsServer && wsServer.isConnected()) {
    const msg = pendingPrompts.shift()!;
    wsServer.sendPrompt(msg);
  }
  if (statusBar) {
    statusBar.setPendingCount(pendingPrompts.length);
  }
}

function toggleDnd(): void {
  if (!statusBar) {
    return;
  }
  const newState = statusBar.toggleDnd();
  if (newState === DndState.DND) {
    vscode.window.showInformationMessage('Claude Notify: 勿扰模式已开启，悬浮窗将不再弹出');
  } else {
    vscode.window.showInformationMessage('Claude Notify: 勿扰模式已关闭，恢复正常通知');
    // 发送排队中的提示
    flushPendingPrompts();
  }
}

/**
 * 根据按钮文案推断要写入 PTY 的字符串
 */
function resolveButtonInput(buttonLabel: string): string {
  const mapping: Record<string, string> = {
    '允许': 'y',
    '确认': 'y',
    '授权': 'y',
    '执行': 'y',
    '提交': 'y',
    '确认删除': 'y',
    '仍然执行': 'y',
    '拒绝': 'n',
    '取消': 'n',
    '暂缓': 'n',
    '忽略': 'n',
    // 以下按钮不需要写入 PTY
    '知道了': '',
    '详情': '',
    '查看详情': '',
    '查看参数': '',
    '查看差异': '',
    '查看文件': '',
    '查看命令': '',
    '查看变更': '',
    '查看错误': '',
    '再运行一次': '',
    '回复': '',
  };
  return mapping[buttonLabel] ?? '';
}

function getWorkspaceName(): string {
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    const name = folders[0].name;
    return name.length > 20 ? name.substring(0, 20) + '...' : name;
  }
  return 'No Workspace';
}

/**
 * UUID v4 生成
 */
function uuidv4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
