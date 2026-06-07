/**
 * VS Code 状态栏集成
 *
 * 在 VS Code 底部状态栏显示 Claude Notify 状态图标，
 * 支持：
 * - 显示/隐藏悬浮窗
 * - 切换勿扰模式
 * - 连接状态指示
 */

import * as vscode from 'vscode';

export enum DndState {
  ACTIVE = 'active',     // 正常通知
  DND = 'dnd',           // 勿扰模式（不弹窗，仅状态栏提醒）
}

export class StatusBar {
  private item: vscode.StatusBarItem;
  private dndState: DndState = DndState.ACTIVE;
  private connected: boolean = false;
  private pendingCount: number = 0;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100,
    );
    this.item.command = 'claudeNotify.toggleDnd';
    this.render();
    this.item.show();
  }

  /** 设置连接状态 */
  setConnected(connected: boolean): void {
    this.connected = connected;
    this.render();
  }

  /** 设置待处理请求数 */
  setPendingCount(count: number): void {
    this.pendingCount = count;
    this.render();
  }

  /** 切换勿扰模式 */
  toggleDnd(): DndState {
    this.dndState = this.dndState === DndState.ACTIVE
      ? DndState.DND
      : DndState.ACTIVE;
    this.render();
    return this.dndState;
  }

  /** 获取当前勿扰状态 */
  getDndState(): DndState {
    return this.dndState;
  }

  /** 是否处于勿扰模式 */
  isDnd(): boolean {
    return this.dndState === DndState.DND;
  }

  /** 移除状态栏项 */
  dispose(): void {
    this.item.dispose();
  }

  // ---- private ----

  private render(): void {
    if (this.dndState === DndState.DND) {
      this.item.text = `$(bell-slash) Claude Notify: 勿扰`;
      this.item.tooltip = '勿扰模式已开启 — 点击切换';
      this.item.backgroundColor = undefined;
      this.item.color = new vscode.ThemeColor('statusBarItem.warningForeground');
    } else if (!this.connected) {
      this.item.text = `$(debug-disconnect) Claude Notify: 未连接`;
      this.item.tooltip = '悬浮窗未连接 — 点击切换勿扰';
      this.item.backgroundColor = undefined;
      this.item.color = new vscode.ThemeColor('statusBarItem.errorForeground');
    } else if (this.pendingCount > 0) {
      this.item.text = `$(bell-dot) Claude Notify: ${this.pendingCount} 个待处理`;
      this.item.tooltip = `${this.pendingCount} 个请求等待响应 — 点击切换勿扰`;
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      this.item.color = new vscode.ThemeColor('statusBarItem.warningForeground');
    } else {
      this.item.text = `$(bell) Claude Notify`;
      this.item.tooltip = '正常运行中 — 点击切换勿扰';
      this.item.backgroundColor = undefined;
      this.item.color = undefined;
    }
  }
}
