/**
 * Claude Notify — 渲染进程主逻辑
 *
 * 职责：
 * - WebSocket 客户端（连接、认证、心跳、重连）
 * - 状态管理（胶囊←→卡片切换）
 * - 接收 PromptMessage 并更新 UI
 * - 用户交互 → 发送 ActionMessage 回扩展
 */

// ---- 从 URL 参数读取连接信息 ----
const urlParams = new URLSearchParams(window.location.search);
const WS_PORT = urlParams.get('port');
const WS_TOKEN = urlParams.get('token');

if (!WS_PORT || !WS_TOKEN) {
  document.body.innerHTML = '<div style="color:red;padding:20px;">Missing --port or --token</div>';
  throw new Error('Missing --port or --token');
}

// ---- 常量 ----
const WS_URL = `ws://127.0.0.1:${WS_PORT}`;
const HEARTBEAT_INTERVAL = 5000;
const RECONNECT_DELAY = 2000;

// ---- 全局状态 ----
let ws = null;
let heartbeatTimer = null;
let currentPrompt = null;   // 当前显示的 PromptMessage
let isExpanded = false;     // 是否处于卡片展开态
let isDetailOpen = false;   // 详情是否展开
let reconnectAttempts = 0;
const MAX_RECONNECTS = 10;

// ---- Idle 模式状态 ----
let idleTimer = null;           // 闲置 10s 后缩为圆点
let dotHoverTimer = null;       // hover 圆点 250ms 后展开
let mode = 'connecting';        // 'connecting' | 'idle' | 'dot' | 'active' | 'card'
const IDLE_TIMEOUT = 10000;     // 10 秒无人交互 → 缩为圆点
const DOT_HOVER_DELAY = 250;    // hover 圆点去抖延迟

// ---- DOM 引用 ----
const capsule = document.getElementById('capsule');
const card = document.getElementById('card');
const capsuleDot = document.getElementById('capsule-dot');
const cardDot = document.getElementById('card-dot');
const capsuleLabel = document.getElementById('capsule-label');
const cardSession = document.getElementById('card-session');
const cardText = document.getElementById('card-text');
const cardButtons = document.getElementById('card-buttons');
const cardDetail = document.getElementById('card-detail');
const detailOriginal = document.getElementById('detail-original');
const detailSession = document.getElementById('detail-session');
const detailTime = document.getElementById('detail-time');
const capsuleClose = document.getElementById('capsule-close');
const cardClose = document.getElementById('card-close');

// ---- 初始化 ----
function init() {
  connectWs();
  bindEvents();
  // 初始状态：隐藏卡片和胶囊，等 auth_ok 后进入 idle
  card.classList.add('hidden');
  capsule.style.display = 'none';
}

// ---- WebSocket ----
function connectWs() {
  try {
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      console.log('[Overlay] WebSocket connected');
      // 发送认证
      ws.send(JSON.stringify({ type: 'auth', token: WS_TOKEN }));
      reconnectAttempts = 0;
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleMessage(msg);
      } catch (err) {
        console.error('[Overlay] Invalid message:', err);
      }
    };

    ws.onclose = () => {
      console.log('[Overlay] WebSocket disconnected');
      stopHeartbeat();
      // 重连
      if (reconnectAttempts < MAX_RECONNECTS) {
        reconnectAttempts++;
        setTimeout(connectWs, RECONNECT_DELAY);
      } else {
        showDisconnected();
      }
    };

    ws.onerror = (err) => {
      console.error('[Overlay] WebSocket error:', err);
    };
  } catch (err) {
    console.error('[Overlay] Failed to connect:', err);
    if (reconnectAttempts < MAX_RECONNECTS) {
      reconnectAttempts++;
      setTimeout(connectWs, RECONNECT_DELAY);
    }
  }
}

function startHeartbeat() {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'heartbeat' }));
    }
  }, HEARTBEAT_INTERVAL);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

// ---- 消息处理 ----
function handleMessage(msg) {
  switch (msg.type) {
    case 'auth_ok':
      console.log('[Overlay] Authenticated');
      startHeartbeat();
      transitionToIdle();
      break;

    case 'heartbeat_ack':
      // 心跳正常
      break;

    case 'prompt':
      handlePrompt(msg);
      break;

    case 'close':
      // 扩展要求关闭
      window.claudeNotify.closeWindow();
      break;

    default:
      console.log('[Overlay] Unknown message type:', msg.type);
  }
}

function handlePrompt(msg) {
  // 取消闲置定时器
  clearTimeout(idleTimer);
  clearTimeout(dotHoverTimer);
  mode = 'active';

  // 退出 dot / idle 模式，恢复胶囊尺寸
  if (capsule.classList.contains('dot-mode')) {
    capsule.classList.remove('dot-mode');
    window.claudeNotify.expandToCapsule();
  }
  capsule.classList.remove('idle-mode', 'danger', 'success');
  capsule.style.display = 'flex';
  capsule.style.opacity = '1';
  capsule.style.transform = '';

  currentPrompt = msg;

  // 更新胶囊
  capsuleLabel.textContent = getUrgencyLabel(msg.urgency);
  setUrgencyClass(msg.urgency);

  // 更新卡片
  cardSession.textContent = msg.sessionLabel;
  cardText.textContent = msg.text;

  // 渲染按钮
  renderButtons(msg.buttons);

  // 详情数据
  detailOriginal.textContent = msg.originalText;
  detailSession.textContent = msg.sessionLabel;
  detailTime.textContent = new Date().toLocaleTimeString('zh-CN');

  // 收起详情
  cardDetail.classList.add('hidden');
  isDetailOpen = false;

  // 播放提示音
  playNotificationSound();

  // 执行入场动画（胶囊从右侧滑入）
  capsule.style.animation = 'slide-in-right 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
  capsule.addEventListener('animationend', () => {
    capsule.style.animation = '';
  }, { once: true });

  // 确保胶囊可见，卡片隐藏
  card.classList.add('hidden');
  isExpanded = false;
}

function renderButtons(buttons) {
  cardButtons.innerHTML = '';
  buttons.forEach((label, index) => {
    const btn = document.createElement('button');
    btn.className = 'btn-ghost';
    btn.textContent = label;
    btn.dataset.index = index;
    btn.addEventListener('click', (e) => {
      createRipple(e, btn);
      sendAction(label);
    });
    cardButtons.appendChild(btn);
  });
}

function showDisconnected() {
  clearTimeout(idleTimer);
  clearTimeout(dotHoverTimer);
  mode = 'connecting';
  capsule.classList.remove('idle-mode', 'dot-mode', 'danger', 'success');
  capsule.style.display = 'flex';
  capsule.style.opacity = '1';
  capsuleLabel.textContent = '已断开';
  cardText.textContent = '与 VS Code 的连接已断开';
  cardButtons.innerHTML = '';
  const btn = document.createElement('button');
  btn.className = 'btn-ghost';
  btn.textContent = '关闭';
  btn.addEventListener('click', () => {
    window.claudeNotify.closeWindow();
  });
  cardButtons.appendChild(btn);
}

// ---- 用户操作 ----
function sendAction(buttonLabel) {
  if (!currentPrompt) return;
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  ws.send(JSON.stringify({
    type: 'action',
    id: currentPrompt.id,
    button: buttonLabel,
  }));

  // 操作完成 → 淡出
  collapseAndHide();
}

function collapseAndHide() {
  if (isExpanded) {
    window.claudeNotify.collapseCapsule();
    isExpanded = false;
  }
  card.classList.add('hidden');
  currentPrompt = null;
  // 回到 idle 态（而非隐藏）
  transitionToIdle();
}

// ---- 拖拽 vs 点击判定 ----
// 在 -webkit-app-region: drag 区域，click 事件不会触发。
// 用 mousedown + mouseup 的位移来判断：移动 < 阈值 = 点击，否则 = 拖拽。
const DRAG_THRESHOLD = 5;

function makeClickable(el, onClick) {
  let startX = 0, startY = 0;
  el.addEventListener('mousedown', (e) => {
    startX = e.screenX;
    startY = e.screenY;
  });
  el.addEventListener('mouseup', (e) => {
    const dx = Math.abs(e.screenX - startX);
    const dy = Math.abs(e.screenY - startY);
    if (dx < DRAG_THRESHOLD && dy < DRAG_THRESHOLD) {
      onClick(e);
    }
  });
}

// ---- Idle 状态机 ----
function transitionToIdle(from) {
  clearTimeout(idleTimer);
  clearTimeout(dotHoverTimer);
  mode = 'idle';

  // 从 dot 恢复胶囊尺寸
  if (from === 'dot') {
    capsule.classList.remove('dot-mode');
    window.claudeNotify.expandToCapsule();
  }

  // 清理 active 状态
  capsule.classList.remove('danger', 'success', 'dot-mode');
  capsule.classList.add('idle-mode');
  card.classList.add('hidden');

  capsuleDot.className = 'status-dot idle';
  if (cardDot) cardDot.className = 'status-dot idle';
  capsuleLabel.textContent = '就绪';
  capsuleLabel.style.color = '';  // 恢复默认颜色

  capsule.style.display = 'flex';
  capsule.style.opacity = '1';
  capsule.style.transform = '';
  capsule.style.transition = '';
  capsule.style.background = '';
  capsule.style.border = '';

  currentPrompt = null;
  isExpanded = false;

  // 10 秒后缩为圆点
  idleTimer = setTimeout(transitionToDot, IDLE_TIMEOUT);
}

function transitionToDot() {
  if (mode !== 'idle') return;
  mode = 'dot';

  // CSS 动画：胶囊 → 圆点（透明背景、圆形边框）
  // 先用 CSS 做视觉过渡，再通知主进程缩窗
  capsule.classList.remove('idle-mode');
  capsule.classList.add('dot-mode');

  // 延迟等 CSS 过渡完成后缩窗
  setTimeout(() => {
    if (mode === 'dot') {
      window.claudeNotify.shrinkToDot();
    }
  }, 50);
}

function resetIdleTimer() {
  clearTimeout(idleTimer);
  if (mode === 'idle') {
    idleTimer = setTimeout(transitionToDot, IDLE_TIMEOUT);
  }
}

// ---- 交互事件 ----
function bindEvents() {
  // 胶囊 → 拖拽窗口 / 点击展开卡片
  makeClickable(capsule, (e) => {
    // 忽略关闭按钮的点击
    if (e.target === capsuleClose) return;
    if (isExpanded) return;
    expandCard();
  });

  // 卡片头部 → 拖拽窗口
  // （-webkit-app-region: drag 已在 CSS 中设置，原生拖拽即可）

  // 卡片关闭按钮
  cardClose.addEventListener('click', (e) => {
    e.stopPropagation();
    collapseCard();
  });

  // 胶囊关闭按钮 → 隐藏
  capsuleClose.addEventListener('click', (e) => {
    e.stopPropagation();
    collapseAndHide();
  });

  // 卡片背景点击 → 收回
  card.addEventListener('click', (e) => {
    // 点击按钮区不收回
    if (e.target.closest('.btn-ghost')) return;
    // 点击详情区不收回
    if (e.target.closest('.card-detail')) return;
    // 点击头部不收回
    if (e.target.closest('.card-header')) return;
    collapseCard();
  });

  // 详情按钮特殊处理：展开详情而非发送 action
  cardButtons.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-ghost');
    if (!btn) return;
    const label = btn.textContent;
    if (label === '详情' || label === '查看参数' || label === '查看差异' ||
        label === '查看文件' || label === '查看命令' || label === '查看变更' ||
        label === '查看错误') {
      e.stopPropagation();
      createRipple(e, btn);
      toggleDetail();
    }
  });

  // dot 模式：hover 250ms 后展开为 idle 胶囊
  capsule.addEventListener('mouseenter', () => {
    if (mode === 'dot') {
      dotHoverTimer = setTimeout(() => {
        if (mode === 'dot') transitionToIdle('dot');
      }, DOT_HOVER_DELAY);
    } else if (mode === 'idle') {
      resetIdleTimer();
    }
  });

  capsule.addEventListener('mouseleave', () => {
    clearTimeout(dotHoverTimer);
  });
}

function expandCard() {
  if (isExpanded || !currentPrompt) return;
  isExpanded = true;

  // 计算需要的高度
  const textHeight = Math.ceil(cardText.scrollHeight);
  const btnHeight = 48;
  const headerHeight = 36;
  const footerHeight = 30;
  let totalHeight = textHeight + btnHeight + headerHeight + footerHeight + 40;
  if (isDetailOpen) totalHeight += 100;

  // 通知主进程展开（无动画，CSS 来动画）
  window.claudeNotify.expandCard(totalHeight);

  // 显示卡片，CSS transition 负责平滑过渡
  card.classList.remove('hidden');
  // 短暂延迟后添加 visible 类触发 CSS 过渡
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      card.classList.add('visible');
    });
  });
}

function collapseCard() {
  if (!isExpanded) return;
  isExpanded = false;

  // CSS 先播放淡出
  card.classList.remove('visible');

  // CSS 过渡结束后隐藏并通知主进程收回
  const onTransitionEnd = () => {
    card.removeEventListener('transitionend', onTransitionEnd);
    card.classList.add('hidden');
    window.claudeNotify.collapseCapsule();
  };
  card.addEventListener('transitionend', onTransitionEnd);
  // 兜底：如果 transitionend 没触发
  setTimeout(() => {
    if (!isExpanded && !card.classList.contains('hidden')) {
      card.classList.add('hidden');
      window.claudeNotify.collapseCapsule();
    }
  }, 400);
}

function toggleDetail() {
  isDetailOpen = !isDetailOpen;
  if (isDetailOpen) {
    cardDetail.classList.remove('hidden');
  } else {
    cardDetail.classList.add('hidden');
  }

  // 通知主进程调整窗口高度
  if (isExpanded) {
    const textHeight = Math.ceil(cardText.scrollHeight);
    const btnHeight = 48;
    const headerHeight = 36;
    const footerHeight = 30;
    const detailHeight = isDetailOpen ? 100 : 0;
    const totalHeight = textHeight + btnHeight + headerHeight + footerHeight + detailHeight + 40;
    window.claudeNotify.expandCard(totalHeight);
  }
}

// ---- 工具函数 ----
function getUrgencyLabel(urgency) {
  const labels = {
    normal: '等待确认',
    danger: '危险操作',
    success: '已完成',
  };
  return labels[urgency] || '等待中';
}

// ---- 启动 ----
init();
