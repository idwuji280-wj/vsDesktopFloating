/**
 * WebSocket 服务端
 *
 * 在 localhost 随机端口上监听，等待 Electron 悬浮窗连接。
 * 负责：
 * - Token 验证
 * - 转发 PromptMessage 给悬浮窗
 * - 接收 ActionMessage 回传
 * - 心跳检测（15s 超时 → 断开）
 */

import * as http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import type { PromptMessage, ActionMessage, ServerMessage } from '@claude-notify/shared';

export interface WsServerCallbacks {
  /** 用户点击了按钮，需要写入 PTY */
  onAction: (action: ActionMessage) => void;
  /** 窗口连接断开 */
  onDisconnect: () => void;
  /** 窗口已认证连接 */
  onConnected: () => void;
}

export class WsServer {
  private server: WebSocketServer | null = null;
  private httpServer: http.Server | null = null;
  private client: WebSocket | null = null;
  private token: string;
  private port: number = 0;
  private callbacks: WsServerCallbacks;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastHeartbeat: number = 0;
  private readonly HEARTBEAT_INTERVAL = 5000;
  private readonly HEARTBEAT_TIMEOUT = 15000;

  constructor(callbacks: WsServerCallbacks) {
    this.callbacks = callbacks;
    this.token = uuidv4();
  }

  /** 启动 WebSocket 服务器 */
  async start(): Promise<{ port: number; token: string }> {
    return new Promise((resolve, reject) => {
      this.httpServer = http.createServer();
      this.server = new WebSocketServer({ server: this.httpServer });

      this.server.on('connection', (ws) => {
        // 只允许一个客户端连接
        if (this.client) {
          ws.close(4001, 'Only one client allowed');
          return;
        }

        let authenticated = false;

        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString());

            // 第一条消息必须是认证
            if (!authenticated) {
              if (msg.type === 'auth' && msg.token === this.token) {
                authenticated = true;
                this.client = ws;
                this.lastHeartbeat = Date.now();
                this.startHeartbeat();
                this.callbacks.onConnected();
                ws.send(JSON.stringify({ type: 'auth_ok' }));
              } else {
                ws.close(4003, 'Unauthorized');
              }
              return;
            }

            // 已认证的消息处理
            if (msg.type === 'action') {
              this.callbacks.onAction(msg as ActionMessage);
            } else if (msg.type === 'heartbeat') {
              this.lastHeartbeat = Date.now();
              ws.send(JSON.stringify({ type: 'heartbeat_ack' }));
            }
          } catch {
            // 无效 JSON，忽略
          }
        });

        ws.on('close', () => {
          if (this.client === ws) {
            this.client = null;
            this.stopHeartbeat();
            this.callbacks.onDisconnect();
          }
        });

        ws.on('error', () => {
          if (this.client === ws) {
            this.client = null;
            this.stopHeartbeat();
            this.callbacks.onDisconnect();
          }
        });
      });

      this.httpServer.listen(0, '127.0.0.1', () => {
        const addr = this.httpServer!.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
          resolve({ port: this.port, token: this.token });
        } else {
          reject(new Error('Failed to get server address'));
        }
      });

      this.httpServer.on('error', reject);
    });
  }

  /**
   * 发送提示消息给悬浮窗
   * @returns true 如果发送成功
   */
  sendPrompt(msg: PromptMessage): boolean {
    if (!this.client || this.client.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.client.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  /** 发送关闭指令 */
  sendClose(): void {
    this.send({ type: 'close' });
  }

  /** 获取连接状态 */
  isConnected(): boolean {
    return this.client !== null && this.client.readyState === WebSocket.OPEN;
  }

  /** 获取服务端口 */
  getPort(): number {
    return this.port;
  }

  /** 获取 Token */
  getToken(): string {
    return this.token;
  }

  /** 关闭服务 */
  stop(): void {
    this.stopHeartbeat();
    if (this.client) {
      this.client.close();
      this.client = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    if (this.httpServer) {
      this.httpServer.close();
      this.httpServer = null;
    }
  }

  // ---- private ----

  private send(msg: ServerMessage): void {
    if (this.client && this.client.readyState === WebSocket.OPEN) {
      this.client.send(JSON.stringify(msg));
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.lastHeartbeat = Date.now();
    this.heartbeatTimer = setInterval(() => {
      if (Date.now() - this.lastHeartbeat > this.HEARTBEAT_TIMEOUT) {
        // 心跳超时，断开
        if (this.client) {
          this.client.close();
          this.client = null;
        }
        this.stopHeartbeat();
        this.callbacks.onDisconnect();
      }
    }, this.HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}

/**
 * 简易 UUID v4 生成（避免额外依赖）
 */
function uuidv4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
