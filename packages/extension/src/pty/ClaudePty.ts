/**
 * Claude Code 自定义 PTY
 *
 * 使用 VS Code Pseudoterminal API 创建一个专用终端，
 * 内部 spawn Claude Code CLI 进程，捕获所有输入输出。
 */

import * as vscode from 'vscode';
import { spawn, ChildProcess } from 'child_process';
import * as os from 'os';
import { AnsiStripper } from './AnsiStripper';

/**
 * PTY 输出回调：每收到一行纯文本（已清洗 ANSI）时触发
 */
export type LineCallback = (line: string) => void;

/**
 * PTY 退出回调
 */
export type ExitCallback = (code: number | null) => void;

export class ClaudePty implements vscode.Pseudoterminal {
  // ---- PTY 接口 ----
  private writeEmitter = new vscode.EventEmitter<string>();
  onDidWrite = this.writeEmitter.event;
  private closeEmitter = new vscode.EventEmitter<number>();
  onDidClose = this.closeEmitter.event;

  // ---- 进程管理 ----
  private process: ChildProcess | null = null;
  private lineBuffer: string = '';

  // ---- 回调 ----
  private onLine: LineCallback | null = null;
  private onExit: ExitCallback | null = null;

  /** 是否已经打开 */
  private opened: boolean = false;

  /** 会话标签 */
  private sessionLabel: string = '';

  constructor(sessionLabel: string = 'Claude Code') {
    this.sessionLabel = sessionLabel;
  }

  /**
   * 注册行回调（每行纯文本输出）
   */
  onOutput(callback: LineCallback): void {
    this.onLine = callback;
  }

  /**
   * 注册退出回调
   */
  onProcessExit(callback: ExitCallback): void {
    this.onExit = callback;
  }

  /**
   * 获取会话标签
   */
  getSessionLabel(): string {
    return this.sessionLabel;
  }

  // ---- PTY 生命周期 ----

  open(_initialDimensions: vscode.TerminalDimensions | undefined): void {
    if (this.opened) {
      return;
    }
    this.opened = true;

    // 确定 shell
    const shell = this.getShell();

    // spawn Claude Code
    // 以交互模式启动 claude，连接到当前工作区
    this.process = spawn(shell, ['-c', 'claude'], {
      cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || os.homedir(),
      env: {
        ...process.env,
        // 确保 claude 以交互模式运行
        TERM: 'xterm-256color',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    // stdout → PTY 显示 + 解析
    this.process.stdout?.on('data', (data: Buffer) => {
      const text = data.toString();

      // 写入 PTY 显示（用户看到的终端）
      this.writeEmitter.fire(text);

      // 清洗 ANSI 并分行解析
      this.processOutput(text);
    });

    // stderr → PTY 显示
    this.process.stderr?.on('data', (data: Buffer) => {
      this.writeEmitter.fire(data.toString());
    });

    // 进程退出
    this.process.on('exit', (code) => {
      this.opened = false;
      this.closeEmitter.fire(code ?? 0);
      if (this.onExit) {
        this.onExit(code);
      }
    });

    this.process.on('error', (err) => {
      this.writeEmitter.fire(`\r\n⚠ Claude Code 启动失败: ${err.message}\r\n`);
      this.opened = false;
      this.closeEmitter.fire(1);
    });

    // 欢迎信息
    this.writeEmitter.fire('\x1b[36m🤖 Claude Code 悬浮通知已就绪\x1b[0m\r\n\r\n');
  }

  close(): void {
    this.opened = false;
    if (this.process) {
      try {
        this.process.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.process = null;
    }
  }

  /**
   * 处理用户输入（来自 PTY 键盘输入）
   */
  handleInput(data: string): void {
    if (this.process && this.process.stdin) {
      this.process.stdin.write(data);
    }
  }

  /**
   * 编程方式向 Claude 发送输入
   * （悬浮窗按钮点击后调用此方法）
   */
  write(data: string): void {
    if (this.process && this.process.stdin) {
      this.process.stdin.write(data + '\r\n');
      // 回显到终端
      this.writeEmitter.fire(data + '\r\n');
    }
  }

  // ---- private ----

  private getShell(): string {
    if (process.platform === 'win32') {
      return process.env.COMSPEC || 'cmd.exe';
    }
    return process.env.SHELL || '/bin/bash';
  }

  private processOutput(text: string): void {
    // 清洗 ANSI
    const clean = AnsiStripper.strip(text);

    // 追加到行缓冲
    this.lineBuffer += clean;

    // 按行分割
    const lines = this.lineBuffer.split('\n');
    // 最后一个元素可能是不完整的行
    this.lineBuffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) {
        if (this.onLine) {
          this.onLine(trimmed);
        }
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
