/**
 * 翻译模块
 *
 * L1 静态映射：从 zh-CN.json 加载翻译对照表。
 * 支持占位符替换（%file%, %command%, %tool%）。
 */

import * as fs from 'fs';
import * as path from 'path';

interface TranslationEntry {
  id: string;
  patterns: string[];
  translated: string;
  buttons: Array<{ label: string; input: string }>;
  urgency: 'normal' | 'danger' | 'success';
}

interface TranslationData {
  entries: TranslationEntry[];
}

export interface TranslationResult {
  translated: string;
  buttons: Array<{ label: string; input: string }>;
  urgency: 'normal' | 'danger' | 'success';
  confidence: number; // 1.0 = 静态映射精确匹配, 0 = 未匹配
  matchedId?: string;
}

export class Translator {
  private entries: TranslationEntry[] = [];
  private userEntries: TranslationEntry[] = [];

  constructor() {
    this.loadBuiltin();
    this.loadUserOverrides();
  }

  /**
   * 翻译英文提示为中文
   * @param originalText 英文原文
   * @param params 占位符 kv（如 { file: 'auth.ts', tool: 'Bash' }）
   */
  translate(originalText: string, params?: Record<string, string>): TranslationResult {
    // 先查用户自定义
    let matched = this.matchText(originalText, this.userEntries, params);
    if (matched) {
      return matched;
    }

    // 再查内置映射
    matched = this.matchText(originalText, this.entries, params);
    if (matched) {
      return matched;
    }

    // 未匹配 → 返回原文 + 低信任度
    return {
      translated: originalText + '\n（翻译未就绪）',
      buttons: [
        { label: '允许', input: 'y' },
        { label: '拒绝', input: 'n' },
      ],
      urgency: 'normal',
      confidence: 0,
    };
  }

  /**
   * 添加用户自定义翻译条目（运行时可扩充）
   */
  addUserEntry(entry: TranslationEntry): void {
    this.userEntries.push(entry);
  }

  /**
   * 重新加载翻译文件
   */
  reload(): void {
    this.entries = [];
    this.userEntries = [];
    this.loadBuiltin();
    this.loadUserOverrides();
  }

  // ---- private ----

  private matchText(
    text: string,
    entries: TranslationEntry[],
    params?: Record<string, string>,
  ): TranslationResult | null {
    for (const entry of entries) {
      for (const pattern of entry.patterns) {
        // 构建正则：将 %xxx% 占位符转为捕获组
        const regex = this.patternToRegex(pattern);
        const m = text.match(regex);
        if (m) {
          let translated = entry.translated;
          const mergedParams: Record<string, string> = { ...params };
          // 从正则捕获组提取占位符值
          const placeholders = this.extractPlaceholders(pattern);
          for (let i = 0; i < placeholders.length && i < m.length - 1; i++) {
            mergedParams[placeholders[i]] = m[i + 1];
          }
          // 替换译文中的占位符
          for (const [key, value] of Object.entries(mergedParams)) {
            translated = translated.replace(`%${key}%`, value);
          }

          return {
            translated,
            buttons: entry.buttons.map((b) => ({ ...b })),
            urgency: entry.urgency,
            confidence: 1.0,
            matchedId: entry.id,
          };
        }
      }
    }
    return null;
  }

  /**
   * 将含 %xxx% 占位符的模式转为正则表达式
   * e.g. "Tool \"%tool%\" requires approval" → /Tool "(.+)" requires approval/i
   */
  private patternToRegex(pattern: string): RegExp {
    // 先转义正则特殊字符，再把 %xxx% 替换为捕获组
    const escaped = pattern
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/%\w+%/g, '(.+)');
    return new RegExp(escaped, 'i');
  }

  /**
   * 提取模式中的占位符名称列表（按出现顺序）
   */
  private extractPlaceholders(pattern: string): string[] {
    const re = /%(\w+)%/g;
    const names: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(pattern)) !== null) {
      names.push(m[1]);
    }
    return names;
  }

  private loadBuiltin(): void {
    try {
      const jsonPath = path.join(__dirname, '..', 'translate', 'zh-CN.json');
      const raw = fs.readFileSync(jsonPath, 'utf-8');
      const data: TranslationData = JSON.parse(raw);
      this.entries = data.entries;
    } catch (err) {
      console.error('[Claude Notify] Failed to load builtin translations:', err);
    }
  }

  private loadUserOverrides(): void {
    try {
      const userPath = path.join(
        process.env.HOME || process.env.USERPROFILE || '',
        '.claude',
        'claude-code-prompts.json',
      );
      if (fs.existsSync(userPath)) {
        const raw = fs.readFileSync(userPath, 'utf-8');
        const data: TranslationData = JSON.parse(raw);
        this.userEntries = data.entries;
      }
    } catch {
      // 用户文件不存在或格式错误，忽略
    }
  }
}
