import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

/**
 * Watchdog "Vigia" do JARVIS CLOUD (zero Python):
 * Mantém o servidor em http://127.0.0.1:3945 sempre de pé.
 * Se cair ou travar, reinicia automaticamente em < 2.5s e dispara notificação no Windows.
 */

const ROOT = process.cwd();
const isWin = process.platform === 'win32';
const builtEntry = path.join(ROOT, 'dist-server', 'index.js');
let child = null;
let restarts = 0;
let stopping = false;

function notifyWindows(title, message) {
  if (!isWin) return;
  const safeTitle = title.replace(/'/g, "''");
  const safeMsg = message.replace(/'/g, "''");
  const ps = `
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $texts = $xml.GetElementsByTagName("text")
    $texts.Item(0).AppendChild($xml.CreateTextNode('${safeTitle}')) | Out-Null
    $texts.Item(1).AppendChild($xml.CreateTextNode('${safeMsg}')) | Out-Null
    $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('CRAUDE').Show($toast)
  `;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
    windowsHide: true,
    timeout: 4000,
  });
}

function launchServer() {
  if (stopping) return;
  const useBuilt = fs.existsSync(builtEntry);
  const cmd = useBuilt ? process.execPath : isWin ? 'npx.cmd' : 'npx';
  const args = useBuilt ? [builtEntry] : ['tsx', 'server/index.ts'];

  console.log(`[VIGIA] Iniciando CRAUDE (${useBuilt ? 'dist-server' : 'tsx dev'})...`);
  child = spawn(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: !useBuilt && isWin,
  });

  child.on('exit', (code) => {
    if (stopping) return;
    restarts += 1;
    console.warn(`[VIGIA] Servidor caiu (code ${code}). Reiniciando em 2s (reinício #${restarts})...`);
    notifyWindows('CRAUDE — Vigia', `Servidor caiu (code ${code}). Religado automaticamente (#${restarts}).`);
    setTimeout(launchServer, 2000);
  });
}

// Health check every 15s
setInterval(async () => {
  if (stopping || !child) return;
  try {
    const res = await fetch('http://127.0.0.1:3945/health', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch {
    console.warn('[VIGIA] Healthcheck falhou — reiniciando processo...');
    try {
      child.kill();
    } catch {
      // ignore
    }
  }
}, 15_000);

process.on('SIGINT', () => {
  stopping = true;
  try {
    child?.kill();
  } catch {
    // ignore
  }
  process.exit(0);
});

launchServer();
