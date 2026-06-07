/**
 * ANSI 转义码清洗器
 *
 * 去除终端输出中的 ANSI 转义序列、光标控制码、颜色码，
 * 只保留纯文本内容。用于 PTY 输出解析前的预处理。
 */

export class AnsiStripper {
  /**
   * 清洗 ANSI 转义码，返回纯文本
   */
  static strip(text: string): string {
    let result = text;

    // 完整的 ANSI 转义序列（CSI 序列）
    // \x1b[...m  — 颜色/样式
    // \x1b[...K  — 清除行
    // \x1b[...G  — 光标水平定位
    // \x1b[...A/B/C/D  — 光标移动
    // \x1b[...J  — 清除屏幕
    // \x1b[...h/l  — 模式设置
    result = result.replace(/\x1b\[[\d;]*[A-Za-z]/g, '');

    // OSC 序列（\x1b]...）、标题设置等
    result = result.replace(/\x1b\][^\x07]*\x07/g, '');

    // 其他控制字符
    result = result.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

    // 退格符：删除前一个字符（模拟退格效果）
    // 处理 "A\bB" → "B" 的模式
    while (result.includes('\b')) {
      result = result.replace(/[^\b]\b/g, '');
    }

    // 回车：取每行最后一个回车后的内容
    // "line1\rline2" → "line2"
    result = result
      .split('\n')
      .map((line) => {
        const idx = line.lastIndexOf('\r');
        return idx >= 0 ? line.substring(idx + 1) : line;
      })
      .join('\n');

    // 清理多余空白行（连续空行合并为一个）
    result = result.replace(/\n{3,}/g, '\n\n');

    return result;
  }

  /**
   * 简单版清洗：只去掉颜色码和最常见控制序列
   * 用于流式处理场景，性能优先
   */
  static stripFast(text: string): string {
    // 只去除颜色/SGR 序列
    return text
      .replace(/\x1b\[[\d;]*m/g, '')
      .replace(/\x1b\]0;[^\x07]*\x07/g, '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  }
}
