/**
 * Claude Notify — 通信协议类型定义
 *
 * 这是扩展与悬浮窗之间所有消息的单一真相源。
 * 两端都通过 @claude-notify/shared 引用这些类型。
 */

// ============================================================
// 工具函数
// ============================================================

/** 生成 UUID v4（无外部依赖） */
export function uuidv4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ============================================================
// 扩展 → 悬浮窗
// ============================================================

/** 提示消息：扩展发送给悬浮窗，要求展示给用户 */
export interface PromptMessage {
  type: 'prompt';
  /** 请求唯一 ID（UUID v4） */
  id: string;
  /** 终端会话 ID，用于区分多个 Claude Code 实例 */
  sessionId: string;
  /** 终端显示名，如 "Claude #1 — src/backend" */
  sessionLabel: string;
  /** 翻译后的中文提示文本 */
  text: string;
  /** 英文原文（供「详情」展开查看） */
  originalText: string;
  /** 按钮文案列表，2~3 个 */
  buttons: string[];
  /** 紧急程度：normal | danger | success */
  urgency: Urgency;
}

/** 确认收到消息 */
export interface AckMessage {
  type: 'ack';
  /** 对应 PromptMessage 的 id */
  id: string;
}

/** 关闭窗口指令 */
export interface CloseMessage {
  type: 'close';
}

// ============================================================
// 悬浮窗 → 扩展
// ============================================================

/** 用户操作消息：悬浮窗发回扩展，告知用户点击了哪个按钮 */
export interface ActionMessage {
  type: 'action';
  /** 对应 PromptMessage 的 id */
  id: string;
  /** 用户点击的按钮文案 */
  button: string;
}

/** 心跳消息 */
export interface HeartbeatMessage {
  type: 'heartbeat';
}

/** 心跳应答 */
export interface HeartbeatAckMessage {
  type: 'heartbeat_ack';
}

/** 认证消息（连接建立时发送） */
export interface AuthMessage {
  type: 'auth';
  token: string;
}

// ============================================================
// 汇总类型
// ============================================================

export type Urgency = 'normal' | 'danger' | 'success';

/** 扩展 → 悬浮窗 的所有消息类型 */
export type ServerMessage =
  | PromptMessage
  | AckMessage
  | CloseMessage
  | HeartbeatAckMessage;

/** 悬浮窗 → 扩展 的所有消息类型 */
export type ClientMessage =
  | ActionMessage
  | HeartbeatMessage
  | AuthMessage;

/** 按钮动作映射：key=按钮文案, value=写入 PTY 的字符串 */
export interface ButtonAction {
  label: string;
  /** 写入 PTY 的字符串（如 "y", "n", ""=不写入） */
  input: string;
}

/** 匹配到提示后的解析结果 */
export interface MatchResult {
  /** 匹配到的模式 ID */
  patternId: string;
  /** 翻译后的中文文本 */
  translatedText: string;
  /** 原始英文文本 */
  originalText: string;
  /** 按钮列表 */
  buttons: ButtonAction[];
  /** 紧急程度 */
  urgency: Urgency;
}
