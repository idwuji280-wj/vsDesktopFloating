/**
 * 悬浮窗进程管理器
 *
 * 负责 Electron 悬浮窗进程的启动、监控、重启和关闭。
 * 开发期直接 spawn `electron .`；打包期 spawn 预编译的可执行文件。
 */

import { ChildProcess, spawn, execSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

export class WindowManager {
  private process: ChildProcess | null = null;
  private restartCount = 0;
  private readonly maxRestarts = 3;
  private restartTimer: NodeJS.Timeout | null = null;
  private readonly overlayDir: string;

  private onProcessExit: (() => void) | null = null;

  constructor() {
    // overlay 位置：开发期在 packages/overlay/，安装后在 extension/overlay/
    // __dirname = out/window/ → .. = out/ → .. = extension/
    const devOverlay = path.resolve(__dirname, '..', '..', '..', 'overlay');
    const bundledOverlay = path.resolve(__dirname, '..', '..', 'overlay');
    this.overlayDir = fs.existsSync(bundledOverlay) ? bundledOverlay : devOverlay;
  }

  /**
   * 启动 Electron 悬浮窗
   * @param port WebSocket 服务端口
   * @param token 认证 Token
   */
  async launch(port: number, token: string): Promise<void> {
    if (this.process) {
      // 已经在运行，发送重连信号（通过重启）
      this.kill();
      await this.sleep(500);
    }

    this.restartCount = 0;
    return this.doLaunch(port, token);
  }

  /** 检查悬浮窗进程是否存活 */
  isAlive(): boolean {
    return this.process !== null && this.process.exitCode === null;
  }

  /** 关闭悬浮窗 */
  kill(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    if (this.process) {
      try {
        // Windows 上用 taskkill 确保子进程也被杀
        if (process.platform === 'win32') {
          execSync(`taskkill /pid ${this.process.pid} /T /F`, { stdio: 'ignore' });
        } else {
          this.process.kill('SIGTERM');
        }
      } catch {
        // 进程可能已经退出
      }
      this.process = null;
    }
  }

  /** 注册进程退出回调（用于自动重启判断） */
  onExit(callback: () => void): void {
    this.onProcessExit = callback;
  }

  /** 获取 Electron 可执行文件路径 */
  private getElectronPath(): string {
    // 开发期：优先用根 node_modules 中的 electron（npm workspaces hoisted）
    // __dirname = packages/extension/out/window/ → 4层到根
    const rootElectron = path.resolve(__dirname, '..', '..', '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe');
    if (fs.existsSync(rootElectron)) {
      return rootElectron;
    }

    // 次选：overlay 本地 node_modules
    const devPath = path.join(this.overlayDir, 'node_modules', '.bin', 'electron');
    const devPathWin = devPath + '.cmd';
    if (process.platform === 'win32' && fs.existsSync(devPathWin)) {
      return devPathWin;
    }
    if (fs.existsSync(devPath)) {
      return devPath;
    }

    // 兜底：全局安装
    return 'electron';
  }

  private doLaunch(port: number, token: string): void {
    const electronPath = this.getElectronPath();
    const overlaySrc = path.join(this.overlayDir, 'src');

    // 启动参数
    const args = [
      path.join(overlaySrc, 'main.js'),
      '--port', String(port),
      '--token', token,
    ];

    // 开发环境：直接指向源码；生产环境指向打包后的 main.js
    // ⚠️ 必须删除 ELECTRON_RUN_AS_NODE，否则 Electron 以纯 Node.js 模式运行
    //    VS Code 扩展宿主设置了此变量，子进程会继承
    const spawnEnv = { ...process.env };
    delete spawnEnv.ELECTRON_RUN_AS_NODE;

    this.process = spawn(electronPath, args, {
      cwd: this.overlayDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: spawnEnv,
    });

    this.process.stdout?.on('data', (data: Buffer) => {
      console.log(`[Overlay stdout] ${data.toString().trim()}`);
    });

    this.process.stderr?.on('data', (data: Buffer) => {
      console.error(`[Overlay stderr] ${data.toString().trim()}`);
    });

    this.process.on('exit', (code, signal) => {
      console.log(`[Overlay] Process exited (code=${code}, signal=${signal})`);
      this.process = null;

      // 自动重启（限制次数）
      if (code !== 0 && this.restartCount < this.maxRestarts) {
        this.restartCount++;
        console.log(`[Overlay] Auto-restarting (attempt ${this.restartCount}/${this.maxRestarts})...`);
        this.restartTimer = setTimeout(() => {
          if (!this.process) {
            this.doLaunch(port, token);
          }
        }, 1000);
      }

      if (this.onProcessExit) {
        this.onProcessExit();
      }
    });

    this.process.on('error', (err) => {
      console.error(`[Overlay] Failed to start: ${err.message}`);
      this.process = null;
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
