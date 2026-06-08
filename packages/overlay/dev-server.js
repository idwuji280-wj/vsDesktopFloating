/**
 * Claude Notify — 开发启动器
 *
 * 启动 WebSocket 服务端 + Electron 悬浮窗，自动发送测试 Prompt。
 * 用于脱离 VS Code 扩展独立开发和调试悬浮窗 UI。
 *
 * 用法：
 *   node dev-server.js          自动发送测试 Prompt
 *   node dev-server.js --no-prompt  不发送 Prompt，观察 idle → dot 循环
 */

const http = require('http');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const path = require('path');
const crypto = require('crypto');

// ---- 解析命令行参数 ----
const noPrompt = process.argv.includes('--no-prompt');

// ---- 生成随机 Token ----
const TOKEN = crypto.randomUUID();
let PORT = 0;

// ---- 创建 HTTP + WebSocket 服务器 ----
const httpServer = http.createServer();
const wss = new WebSocketServer({ server: httpServer });

let clientWs = null;
let heartbeatTimer = null;

wss.on('connection', (ws) => {
  console.log('[Dev Server] Client connected');

  let authenticated = false;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      if (!authenticated) {
        if (msg.type === 'auth' && msg.token === TOKEN) {
          authenticated = true;
          clientWs = msg.clientWs = ws;
          console.log('[Dev Server] Client authenticated');
          ws.send(JSON.stringify({ type: 'auth_ok' }));

          // 启动心跳
          heartbeatTimer = setInterval(() => {
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: 'heartbeat_ack' }));
            }
          }, 5000);

          // 等一小会儿让 overlay 准备好，然后发送测试 Prompt
          if (!noPrompt) {
            setTimeout(() => sendTestPrompt(ws), 500);
          } else {
            console.log('[Dev Server] --no-prompt mode: idle → dot cycle only');
          }
        } else {
          console.log('[Dev Server] Auth failed');
          ws.close(4003, 'Unauthorized');
        }
        return;
      }

      // 已认证的消息
      if (msg.type === 'action') {
        console.log(`[Dev Server] User clicked: "${msg.button}" (id=${msg.id})`);
        console.log('[Dev Server] Closing in 1s...');
        setTimeout(() => {
          ws.send(JSON.stringify({ type: 'close' }));
          setTimeout(() => process.exit(0), 500);
        }, 1000);
      } else if (msg.type === 'heartbeat') {
        ws.send(JSON.stringify({ type: 'heartbeat_ack' }));
      }
    } catch (e) {
      console.error('[Dev Server] Parse error:', e.message);
    }
  });

  ws.on('close', () => {
    console.log('[Dev Server] Client disconnected');
    clientWs = null;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    process.exit(0);
  });

  ws.on('error', (err) => {
    console.error('[Dev Server] WebSocket error:', err.message);
  });
});

// ---- 发送测试 Prompt ----
function sendTestPrompt(ws) {
  const testPrompt = {
    type: 'prompt',
    id: crypto.randomUUID(),
    sessionId: 'test-session',
    sessionLabel: '🧪 测试会话',
    text: '⚠ 将删除文件「auth.ts」，此操作不可撤销！',
    originalText: 'I will delete auth.ts',
    buttons: ['确认删除', '取消', '查看文件'],
    urgency: 'danger',
  };

  console.log('[Dev Server] Sending test prompt:', JSON.stringify(testPrompt, null, 2));
  ws.send(JSON.stringify(testPrompt));
}

// ---- 启动服务器 ----
httpServer.listen(0, '127.0.0.1', () => {
  PORT = httpServer.address().port;
  console.log(`[Dev Server] WebSocket server on ws://127.0.0.1:${PORT}`);
  console.log(`[Dev Server] Token: ${TOKEN}`);

  // 启动 Electron 悬浮窗
  const electronPath = path.join(__dirname, '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe');
  const mainJs = path.join(__dirname, 'src', 'main.js');

  console.log(`[Dev Server] Launching Electron: "${electronPath}" "${mainJs}"`);
  console.log('[Dev Server] Waiting for overlay to connect...');

  const child = spawn(electronPath, [
    mainJs,
    '--port', String(PORT),
    '--token', TOKEN,
  ], {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  });

  child.stdout.on('data', (data) => {
    console.log(`[Electron stdout] ${data.toString().trim()}`);
  });

  child.stderr.on('data', (data) => {
    console.error(`[Electron stderr] ${data.toString().trim()}`);
  });

  child.on('exit', (code) => {
    console.log(`[Electron] Exited with code ${code}`);
    process.exit(code || 0);
  });

  child.on('error', (err) => {
    console.error(`[Electron] Failed to start: ${err.message}`);
    process.exit(1);
  });

  // 超时保护：120s 后自动退出
  setTimeout(() => {
    console.log('[Dev Server] Timeout — shutting down after 120s');
    child.kill();
    process.exit(1);
  }, 120000);
});
