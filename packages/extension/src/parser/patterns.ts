/**
 * PTY 输出匹配规则
 *
 * 每个规则定义了一组正则表达式，用于从 Claude Code 的输出中
 * 识别出需要用户响应的关键句。
 */

import type { Urgency } from '@claude-notify/shared';

export interface PatternRule {
  id: string;
  /** 正则表达式数组，匹配任意一个即触发 */
  regexps: RegExp[];
  /** 中文翻译模板，用 {N} 表示捕获组占位，如 "工具「{1}」请求运行" */
  translatedTemplate: string;
  /** 按钮配置 */
  buttons: Array<{ label: string; input: string }>;
  /** 紧急程度 */
  urgency: Urgency;
}

/**
 * 内置匹配规则
 *
 * 这些规则与 zh-CN.json 中的翻译条目一一对应，
 * 但此处使用编译后的 RegExp 以提高性能。
 */
export const builtinPatterns: PatternRule[] = [
  {
    id: 'confirm_proceed',
    regexps: [
      /Do you want to proceed\?/i,
      /Proceed\s*\(y\/n\)\?/i,
      /Proceed\?/i,
      /Would you like to continue\?/i,
    ],
    translatedTemplate: '是否继续执行？',
    buttons: [
      { label: '允许', input: 'y' },
      { label: '拒绝', input: 'n' },
      { label: '详情', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'tool_approval',
    regexps: [
      /Tool\s+"([^"]+)"\s+requires approval/i,
      /Approve tool\s+([^?]+)\?/i,
      /Allow tool execution:\s+(.+)/i,
    ],
    translatedTemplate: '工具「{1}」请求运行权限，是否授权？',
    buttons: [
      { label: '授权', input: 'y' },
      { label: '拒绝', input: 'n' },
      { label: '查看参数', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'file_modify',
    regexps: [
      /I\s+will modify\s+(.+)/i,
      /I'm about to edit\s+(.+)/i,
      /About to write to\s+(.+)/i,
      /I'll update\s+(.+)/i,
    ],
    translatedTemplate: '将修改文件「{1}」，是否继续？',
    buttons: [
      { label: '确认', input: 'y' },
      { label: '取消', input: 'n' },
      { label: '查看差异', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'file_delete',
    regexps: [
      /I\s+will delete\s+(.+)/i,
      /About to delete\s+(.+)/i,
      /Delete\s+(.+)\?/i,
      /I'm going to remove\s+(.+)/i,
    ],
    translatedTemplate: '⚠ 将删除文件「{1}」，此操作不可撤销！',
    buttons: [
      { label: '确认删除', input: 'y' },
      { label: '取消', input: 'n' },
      { label: '查看文件', input: '' },
    ],
    urgency: 'danger',
  },
  {
    id: 'command_execute',
    regexps: [
      /I\s+will run:\s+(.+)/i,
      /About to execute:\s+(.+)/i,
      /Run command:\s+(.+)\?/i,
      /Execute:\s+(.+)/i,
    ],
    translatedTemplate: '将执行命令「{1}」，是否继续？',
    buttons: [
      { label: '执行', input: 'y' },
      { label: '拒绝', input: 'n' },
      { label: '详情', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'command_danger',
    regexps: [
      /This command may be dangerous:\s+(.+)/i,
      /Potentially dangerous command:\s+(.+)/i,
    ],
    translatedTemplate: '⚠ 危险命令「{1}」，确认执行？',
    buttons: [
      { label: '仍然执行', input: 'y' },
      { label: '取消', input: 'n' },
      { label: '查看命令', input: '' },
    ],
    urgency: 'danger',
  },
  {
    id: 'git_commit',
    regexps: [
      /Commit changes to\s+(.+)\?/i,
      /Shall I commit these changes\?/i,
    ],
    translatedTemplate: '是否提交 Git 变更？',
    buttons: [
      { label: '提交', input: 'y' },
      { label: '暂缓', input: 'n' },
      { label: '查看变更', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'completion_done',
    regexps: [
      /Command finished successfully/i,
      /Done!/i,
      /Task completed/i,
      /All done/i,
    ],
    translatedTemplate: '✅ 命令执行完成',
    buttons: [
      { label: '知道了', input: '' },
      { label: '再运行一次', input: '' },
    ],
    urgency: 'success',
  },
  {
    id: 'completion_error',
    regexps: [
      /^error:\s/mi,
      /Command failed/i,
      /Something went wrong/i,
      /Command exited with non-zero/i,
      /exited with code [1-9]/i,
    ],
    translatedTemplate: '❌ 命令执行出错',
    buttons: [
      { label: '知道了', input: '' },
      { label: '查看错误', input: '' },
    ],
    urgency: 'danger',
  },
  {
    id: 'permission_ask',
    regexps: [
      /May I access/i,
      /Can I read/i,
      /Can I use/i,
      /Permission needed/i,
    ],
    translatedTemplate: 'Claude 请求权限，是否允许？',
    buttons: [
      { label: '允许', input: 'y' },
      { label: '拒绝', input: 'n' },
      { label: '详情', input: '' },
    ],
    urgency: 'normal',
  },
  {
    id: 'need_more_info',
    regexps: [
      /Could you clarify/i,
      /Can you provide more/i,
      /I need more information/i,
    ],
    translatedTemplate: '💬 Claude 需要更多信息',
    buttons: [
      { label: '回复', input: '' },
      { label: '忽略', input: '' },
    ],
    urgency: 'normal',
  },
];
