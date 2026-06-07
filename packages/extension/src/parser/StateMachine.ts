/**
 * Claude Code 输出状态机
 *
 * 识别 Claude Code 进程的当前状态：
 * - IDLE         → 等待用户输入命令
 * - PROCESSING   → 正在执行任务（忽略大部分输出）
 * - WAITING_USER → 需要用户响应（★ 触发悬浮窗通知）
 * - FINISHED     → 命令执行完毕（★ 触发完成通知）
 */

import type { MatchResult } from '@claude-notify/shared';
import { builtinPatterns, type PatternRule } from './patterns';

export enum State {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  WAITING_USER = 'WAITING_USER',
  FINISHED = 'FINISHED',
}

export class StateMachine {
  private state: State = State.IDLE;
  private lineBuffer: string[] = [];
  private readonly maxBufferLines = 50;
  /** 外部提供的自定义规则 */
  private extraPatterns: PatternRule[] = [];
  /** 上次匹配到的模式 ID，用于去重（同一条提示可能出现在多行输出中） */
  private lastMatchedPatternId: string | null = null;

  /** 注册额外匹配规则（用户自定义） */
  registerPatterns(patterns: PatternRule[]): void {
    this.extraPatterns = patterns;
  }

  /** 获取当前状态 */
  getState(): State {
    return this.state;
  }

  /**
   * 喂入一行纯文本（已经过 ANSI 清洗）
   * @returns 如果匹配到需要通知的事件，返回 MatchResult；否则返回 null
   */
  feedLine(line: string): MatchResult | null {
    const trimmed = line.trim();
    if (!trimmed) {
      return null;
    }

    this.lineBuffer.push(trimmed);
    if (this.lineBuffer.length > this.maxBufferLines) {
      this.lineBuffer.shift();
    }

    // 检查是否进入等待用户输入状态
    const allPatterns = [...builtinPatterns, ...this.extraPatterns];
    const match = this.tryMatch(trimmed, allPatterns);

    if (match) {
      this.state = match.urgency === 'success'
        ? State.FINISHED
        : State.WAITING_USER;

      // 同一模式可能出现在多行输出中（如 "Proceed?" 重复出现），
      // 用 patternId 去重；不同模式的匹配则允许通过（如先确认后授权）
      if (match.patternId === this.lastMatchedPatternId) {
        return null;
      }
      this.lastMatchedPatternId = match.patternId;
      return match;
    }

    return null;
  }

  /**
   * 尝试用所有规则匹配一行文本
   */
  private tryMatch(line: string, patterns: PatternRule[]): MatchResult | null {
    for (const pattern of patterns) {
      for (const regex of pattern.regexps) {
        const m = line.match(regex);
        if (m) {
          // 用捕获组替换模板中的占位符
          let translated = pattern.translatedTemplate;
          for (let i = 1; i < m.length; i++) {
            translated = translated.replace(`{${i}}`, m[i]);
          }

          return {
            patternId: pattern.id,
            translatedText: translated,
            originalText: line,
            buttons: pattern.buttons.map((b) => ({
              label: b.label,
              input: b.input,
            })),
            urgency: pattern.urgency,
          };
        }
      }
    }
    return null;
  }

  /**
   * 手动触发状态重置（用户做出选择后调用）
   */
  reset(): void {
    this.state = State.IDLE;
    this.lineBuffer = [];
    this.lastMatchedPatternId = null;
  }

  /**
   * Claude Code 开始执行新任务
   */
  startProcessing(): void {
    this.state = State.PROCESSING;
  }

  /**
   * 获取最近的输出行（供「详情」展开时展示上下文）
   */
  getRecentLines(count: number = 10): string[] {
    return this.lineBuffer.slice(-count);
  }
}
