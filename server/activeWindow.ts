import { execFile } from 'node:child_process';

const PS_GET_FOREGROUND_WINDOW = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WinFocus {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@
$h = [WinFocus]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][WinFocus]::GetWindowText($h, $sb, 512)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output $sb.ToString()
`;

let lastTitle = '';
let lastFetchedAt = 0;
let inFlight: Promise<string> | null = null;

/**
 * Reads the current focused Windows window title via Win32 user32.dll (zero Python).
 * Throttled so it never wastes CPU.
 */
export async function getActiveWindowTitle(minIntervalMs = 2500): Promise<string> {
  if (process.platform !== 'win32') return lastTitle;
  const now = Date.now();
  if (now - lastFetchedAt < minIntervalMs && lastTitle) {
    return lastTitle;
  }
  if (inFlight) return inFlight;

  inFlight = new Promise<string>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', PS_GET_FOREGROUND_WINDOW],
      { timeout: 2200, windowsHide: true },
      (err, stdout) => {
        inFlight = null;
        lastFetchedAt = Date.now();
        if (!err && stdout) {
          const clean = stdout.trim();
          if (clean) lastTitle = clean;
        }
        resolve(lastTitle);
      }
    );
  });

  return inFlight;
}
