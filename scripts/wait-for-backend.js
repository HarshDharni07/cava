const http = require('http');
const { spawn } = require('child_process');

const HEALTH_URL = 'http://127.0.0.1:8000/health';
const POLL_MS = 500;
const MAX_WAIT_MS = 120_000;

const startTime = Date.now();
console.log('[CAVA] Waiting for backend to finish startup before launching frontend...');

function checkBackend() {
  const req = http.get(HEALTH_URL, (res) => {
    res.resume();
    if (res.statusCode === 200) {
      console.log('[CAVA] Backend is ready! Starting Vite frontend...');
      const isWin = process.platform === 'win32';
      const cmd = isWin ? 'npm.cmd' : 'npm';
      const child = spawn(cmd, ['run', 'dev', '-w', 'cava-frontend'], {
        stdio: 'inherit',
        shell: isWin,
      });
      child.on('exit', (code) => process.exit(code || 0));
      child.on('error', (err) => {
        console.error('[CAVA] Failed to start frontend:', err);
        process.exit(1);
      });
      return;
    }
    retry();
  });

  req.on('error', retry);
  req.setTimeout(1500, () => {
    req.destroy();
  });
}

function retry() {
  if (Date.now() - startTime > MAX_WAIT_MS) {
    console.error('[CAVA] Timed out waiting for backend. Starting frontend anyway...');
    const isWin = process.platform === 'win32';
    const child = spawn(isWin ? 'npm.cmd' : 'npm', ['run', 'dev', '-w', 'cava-frontend'], {
      stdio: 'inherit',
      shell: isWin,
    });
    child.on('exit', (code) => process.exit(code || 0));
    return;
  }
  setTimeout(checkBackend, POLL_MS);
}

checkBackend();
