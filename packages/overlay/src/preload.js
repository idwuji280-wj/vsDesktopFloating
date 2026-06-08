/**
 * Claude Notify — Preload Script
 *
 * 使用 contextBridge 向渲染进程暴露安全的 IPC 接口。
 * 渲染进程无法直接访问 Node.js API。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('claudeNotify', {
  // ---- 窗口控制 ----

  /** 展开为卡片态 */
  expandCard: (height) => ipcRenderer.send('expand-card', height),

  /** 收回收起态 */
  collapseCapsule: () => ipcRenderer.send('collapse-capsule'),

  /** 关闭窗口 */
  closeWindow: () => ipcRenderer.send('close-window'),

  /** 移动窗口（拖拽横条） */
  moveWindow: (dx, dy) => ipcRenderer.send('move-window', dx, dy),

  /** 缩为呼吸圆点（20×20） */
  shrinkToDot: () => ipcRenderer.send('shrink-to-dot'),

  /** 从圆点恢复为胶囊（80×32） */
  expandToCapsule: () => ipcRenderer.send('expand-to-capsule'),
});
