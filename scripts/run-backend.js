const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const backendDir = path.resolve(__dirname, '..', 'backend');

// Select virtualenv based on platform
let pythonBin = 'python';
if (process.platform === 'win32') {
  const winVenv = path.join(backendDir, 'venv_win', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) {
    pythonBin = winVenv;
  }
} else {
  const linuxVenv = path.join(backendDir, 'venv', 'bin', 'python');
  if (fs.existsSync(linuxVenv)) {
    pythonBin = linuxVenv;
  }
}

console.log(`[CAVA] Starting Backend with: ${pythonBin}`);

// Specify reload directories explicitly so uvicorn doesn't scan 70k files in venv/venv_win
const args = [
  '-m',
  'uvicorn',
  'main:app',
  '--reload',
  '--reload-dir',
  'api',
  '--reload-dir',
  'core',
  '--reload-dir',
  'db',
  '--reload-dir',
  'engine',
  '--reload-dir',
  'services',
  '--host',
  '0.0.0.0',
  '--port',
  '8000',
];

const child = spawn(pythonBin, args, {
  cwd: backendDir,
  stdio: 'inherit',
  shell: false,
});

child.on('exit', (code) => {
  process.exit(code || 0);
});

child.on('error', (err) => {
  console.error('[CAVA] Failed to start backend process:', err);
  process.exit(1);
});
