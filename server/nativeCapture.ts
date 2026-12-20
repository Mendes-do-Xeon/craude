import { execFile } from 'node:child_process';

const PS_CAPTURE_SCREEN_JPEG = [
  'Add-Type -AssemblyName System.Windows.Forms',
  'Add-Type -AssemblyName System.Drawing',
  '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
  '$scale = [Math]::Min(1.0, 1024.0 / [double]$b.Width)',
  '$w = [int][Math]::Round($b.Width * $scale)',
  '$h = [int][Math]::Round($b.Height * $scale)',
  '$raw = New-Object System.Drawing.Bitmap($b.Width, $b.Height)',
  '$g1 = [System.Drawing.Graphics]::FromImage($raw)',
  '$g1.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)',
  '$g1.Dispose()',
  '$scaled = New-Object System.Drawing.Bitmap($w, $h)',
  '$g2 = [System.Drawing.Graphics]::FromImage($scaled)',
  '$g2.DrawImage($raw, 0, 0, $w, $h)',
  '$g2.Dispose()',
  '$raw.Dispose()',
  '$ms = New-Object System.IO.MemoryStream',
  '$scaled.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)',
  '$scaled.Dispose()',
  '$b64 = [Convert]::ToBase64String($ms.ToArray())',
  '$ms.Dispose()',
  'Write-Output "$w|$h|$b64"',
].join('; ');

const ENCODED_PS = Buffer.from(PS_CAPTURE_SCREEN_JPEG, 'utf16le').toString('base64');

let inFlight: Promise<{ width: number; height: number; jpegBase64: string } | null> | null = null;

/**
 * Captures the primary Windows screen natively via .NET System.Drawing (zero Python, zero WebRTC popups).
 */
export async function capturePrimaryScreenNative(): Promise<{
  width: number;
  height: number;
  jpegBase64: string;
} | null> {
  if (process.platform !== 'win32') return null;
  if (inFlight) return inFlight;

  inFlight = new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', ENCODED_PS],
      { timeout: 5000, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        inFlight = null;
        if (err || !stdout) {
          resolve(null);
          return;
        }
        const trimmed = stdout.trim();
        const firstPipe = trimmed.indexOf('|');
        const secondPipe = trimmed.indexOf('|', firstPipe + 1);
        if (firstPipe < 0 || secondPipe < 0) {
          resolve(null);
          return;
        }
        const width = Number(trimmed.slice(0, firstPipe)) || 1024;
        const height = Number(trimmed.slice(firstPipe + 1, secondPipe)) || 576;
        const jpegBase64 = trimmed.slice(secondPipe + 1).trim();
        if (!jpegBase64) {
          resolve(null);
          return;
        }
        resolve({ width, height, jpegBase64 });
      }
    );
  });

  return inFlight;
}
