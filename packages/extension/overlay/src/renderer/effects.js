/**
 * Claude Notify — 动效函数库
 *
 * 提供可复用的动效函数：
 * - createRipple: 按钮点击水波纹
 * - playNotificationSound: Web Audio API 科技感提示音
 * - setUrgencyClass: 设置紧急程度视觉状态
 */

/**
 * 在按钮上创建水波纹效果
 * @param {MouseEvent} event - 点击事件
 * @param {HTMLElement} button - 按钮元素
 */
function createRipple(event, button) {
  const ripple = document.createElement('span');
  ripple.className = 'ripple';

  const rect = button.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  ripple.style.width = ripple.style.height = `${size}px`;
  ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${event.clientY - rect.top - size / 2}px`;

  button.appendChild(ripple);

  ripple.addEventListener('animationend', () => {
    ripple.remove();
  });
}

/**
 * 播放科技感提示音
 * 使用 Web Audio API 合成，无需外部音频文件。
 * 生成一个短促的「叮」声，带频率扫掠。
 */
function playNotificationSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();

    // 主音调：短促正弦波，频率从 880Hz 扫到 1320Hz
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, ctx.currentTime);
    osc1.frequency.linearRampToValueAtTime(1320, ctx.currentTime + 0.08);
    gain1.gain.setValueAtTime(0.15, ctx.currentTime);
    gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(ctx.currentTime);
    osc1.stop(ctx.currentTime + 0.2);

    // 谐波：高八度轻声
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1760, ctx.currentTime);
    osc2.frequency.linearRampToValueAtTime(2640, ctx.currentTime + 0.06);
    gain2.gain.setValueAtTime(0.06, ctx.currentTime);
    gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(ctx.currentTime);
    osc2.stop(ctx.currentTime + 0.15);
  } catch (_) {
    // 音频不可用（浏览器限制），静默失败
  }
}

/**
 * 根据紧急程度设置 UI 视觉状态
 * @param {'normal'|'danger'|'success'} urgency
 */
function setUrgencyClass(urgency) {
  const capsule = document.getElementById('capsule');
  const capsuleDot = document.getElementById('capsule-dot');
  const cardDot = document.getElementById('card-dot');

  // 清除旧状态
  capsule.classList.remove('danger', 'success');
  capsuleDot.classList.remove('normal', 'danger', 'success');
  if (cardDot) cardDot.classList.remove('normal', 'danger', 'success');

  // 设置新状态
  capsuleDot.classList.add(urgency);
  if (cardDot) cardDot.classList.add(urgency);

  if (urgency === 'danger') {
    capsule.classList.add('danger');
  } else if (urgency === 'success') {
    capsule.classList.add('success');
  }

  // 更新底部状态文字
  const statusText = document.getElementById('card-status-text');
  if (statusText) {
    const labels = {
      normal: '● 等待响应中...',
      danger: '⚠ 危险操作 — 请谨慎',
      success: '✓ 操作完成',
    };
    statusText.textContent = labels[urgency] || labels.normal;
  }
}
