import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = process.cwd();
const webOnly = process.argv.includes('--web-only');
const isWin = process.platform === 'win32';
const npxBin = isWin ? 'npx.cmd' : 'npx';
const npmBin = isWin ? 'npm.cmd' : 'npm';

const children = [];

function spawnProc(cmd, args, envExtra = {}) {
  const child = spawn(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, ...envExtra },
  });
  children.push(child);
  return child;
}

async function waitForHttp(url, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function shutdown() {
  for (const child of children) {
    try {
      child.kill();
    } catch {
      // ignore
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('[CRAUDE] Subindo servidor na porta 3945...');
spawnProc(npxBin, ['tsx', 'watch', 'server/index.ts']);

console.log('[CRAUDE] Subindo interface Vite na porta 5174...');
spawnProc(npxBin, ['vite', '--port', '5174', '--strictPort']);

const serverReady = await waitForHttp('http://127.0.0.1:3945/health');
const viteReady = await waitForHttp('http://127.0.0.1:5174');

if (!serverReady || !viteReady) {
  console.error('[CRAUDE] Timeout aguardando servidor ou Vite.');
  shutdown();
}

if (webOnly) {
  console.log('\n[CRAUDE] Pronto no navegador! Abra: http://localhost:5174 (API em http://localhost:3945)\n');
} else {
  console.log('[CRAUDE] Compilando Electron e abrindo janela desktop...');
  const buildElec = spawnProc(npmBin, ['run', 'build:electron']);
  await new Promise((resolve) => buildElec.on('exit', resolve));

  const elec = spawnProc(npxBin, ['electron', path.join(ROOT, 'dist-electron', 'main.js')], {
    JARVIS_CLOUD_URL: 'http://127.0.0.1:5174',
  });
  elec.on('exit', () => shutdown());
}
