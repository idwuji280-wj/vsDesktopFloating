/**
 * Claude Notify — Electron 主进程
 *
 * 职责：
 * - 解析命令行参数（--port, --token）
 * - 创建无边框、置顶、半透明的 BrowserWindow
 * - 智能定位（检测 VS Code 所在显示器并出现在同屏右下角）
 * - 窗口尺寸管理（胶囊态 80×32 ↔ 卡片态 360×自适应）
 */

const { app, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

// ---- 位置持久化 ----
const POSITION_FILE = path.join(
  process.env.TEMP || process.env.TMPDIR || '/tmp',
  'claude-notify-position.json'
);

function savePosition(x, y) {
  try {
    fs.writeFileSync(POSITION_FILE, JSON.stringify({ x, y }), 'utf-8');
  } catch (_) { /* 静默失败 */ }
}

function loadPosition() {
  try {
    if (fs.existsSync(POSITION_FILE)) {
      const data = JSON.parse(fs.readFileSync(POSITION_FILE, 'utf-8'));
      if (typeof data.x === 'number' && typeof data.y === 'number') {
        return data;
      }
    }
  } catch (_) { /* 忽略损坏的文件 */ }
  return null;
}

// ---- 命令行参数解析 ----
let wsPort = 0;
let wsToken = '';

for (let i = 0; i < process.argv.length; i++) {
  let arg = process.argv[i];

  // 支持 --port=12345 和 --port 12345 两种格式
  if (arg.startsWith('--port=')) {
    wsPort = parseInt(arg.split('=')[1], 10);
  } else if (arg === '--port' && i + 1 < process.argv.length) {
    wsPort = parseInt(process.argv[i + 1], 10);
    i++;
  }

  if (arg.startsWith('--token=')) {
    wsToken = arg.split('=')[1];
  } else if (arg === '--token' && i + 1 < process.argv.length) {
    wsToken = process.argv[i + 1];
    i++;
  }
}

if (!wsPort || !wsToken) {
  console.error('Usage: electron main.js --port <port> --token <token>');
  // app 可能未完全加载，使用 process.exit 兜底
  try { app.exit(1); } catch (_) { process.exit(1); }
}

// ---- 全局状态 ----
let mainWindow = null;
let isCardExpanded = false;
let isDotMode = false;

// 胶囊态尺寸
const CAPSULE_WIDTH = 80;
const CAPSULE_HEIGHT = 32;

// 圆点态尺寸
const DOT_SIZE = 20;

// 卡片态尺寸
const CARD_WIDTH = 360;
const CARD_MIN_HEIGHT = 180;
const CARD_MAX_HEIGHT = 300;

// ---- 窗口创建 ----
function createWindow() {
  // 智能定位：优先用上次保存的位置，否则用当前屏幕右下角
  const saved = loadPosition();
  let x, y;

  if (saved) {
    x = saved.x;
    y = saved.y;
  } else {
    const cursorPoint = screen.getCursorScreenPoint();
    const currentDisplay = screen.getDisplayNearestPoint(cursorPoint);
    const workArea = currentDisplay.workArea;
    // 胶囊态初始位置：右下角，距边缘 40px
    x = workArea.x + workArea.width - CAPSULE_WIDTH - 40;
    y = workArea.y + workArea.height - CAPSULE_HEIGHT - 40;
  }

  mainWindow = new BrowserWindow({
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: true,
    // ⚠️ 不设 type，保留透明+置顶效果
    //    type: 'toolbar' 在 Windows 上会导致透明窗口不可见
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // 传入 WebSocket 连接信息到渲染进程
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), {
    query: { port: wsPort, token: wsToken },
  });

  // 窗口准备好后显示
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 防止后台 throttle（保持动画流畅）
  mainWindow.webContents.setBackgroundThrottling(false);

  // 拖拽结束时保存位置（dot 模式不保存）
  mainWindow.on('moved', () => {
    if (!isCardExpanded && !isDotMode && mainWindow) {
      const bounds = mainWindow.getBounds();
      savePosition(bounds.x, bounds.y);
    }
  });

  // 窗口关闭时清理
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---- IPC：渲染进程 ↔ 主进程 ----

// 展开为卡片
ipcMain.on('expand-card', (_event, cardHeight) => {
  if (!mainWindow || isCardExpanded) return;

  isCardExpanded = true;
  isDotMode = false;  // 退出 dot 模式
  const bounds = mainWindow.getBounds();
  const height = Math.max(CARD_MIN_HEIGHT, Math.min(CARD_MAX_HEIGHT, cardHeight || CARD_MIN_HEIGHT));

  // 向右上展开（保持右下角锚点不变）
  mainWindow.setBounds({
    x: bounds.x - (CARD_WIDTH - CAPSULE_WIDTH),  // 向左扩展
    y: bounds.y - (height - CAPSULE_HEIGHT),     // 向上扩展
    width: CARD_WIDTH,
    height: height,
  }); // 无动画，CSS transition 负责视觉过渡
});

// 收回收起态
ipcMain.on('collapse-capsule', () => {
  if (!mainWindow || !isCardExpanded) return;

  isCardExpanded = false;
  const bounds = mainWindow.getBounds();

  mainWindow.setBounds({
    x: bounds.x + (CARD_WIDTH - CAPSULE_WIDTH),  // 向右收回
    y: bounds.y + (bounds.height - CAPSULE_HEIGHT), // 向下收回
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
  }); // 无动画，CSS 处理
});

// 缩为呼吸圆点（20×20），保持视觉中心
ipcMain.on('shrink-to-dot', () => {
  if (!mainWindow || isDotMode) return;
  isDotMode = true;
  const bounds = mainWindow.getBounds();
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  mainWindow.setBounds({
    x: Math.round(cx - DOT_SIZE / 2),
    y: Math.round(cy - DOT_SIZE / 2),
    width: DOT_SIZE,
    height: DOT_SIZE,
  });
});

// 从圆点恢复为胶囊（80×32），保持视觉中心
ipcMain.on('expand-to-capsule', () => {
  if (!mainWindow || !isDotMode) return;
  isDotMode = false;
  const bounds = mainWindow.getBounds();
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const newX = Math.round(cx - CAPSULE_WIDTH / 2);
  const newY = Math.round(cy - CAPSULE_HEIGHT / 2);
  mainWindow.setBounds({
    x: newX,
    y: newY,
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
  });
  savePosition(newX, newY);
});

// 关闭窗口
ipcMain.on('close-window', () => {
  if (mainWindow) {
    mainWindow.close();
  }
});

// 拖拽移动窗口
ipcMain.on('move-window', (_event, dx, dy) => {
  if (!mainWindow) return;
  const [x, y] = mainWindow.getPosition();
  mainWindow.setPosition(x + dx, y + dy);
  // 胶囊态保存新位置
  if (!isCardExpanded && POSITION_FILE) {
    savePosition(x + dx, y + dy);
  }
});

// ---- 应用生命周期 ----
app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (!mainWindow) {
    createWindow();
  }
});
