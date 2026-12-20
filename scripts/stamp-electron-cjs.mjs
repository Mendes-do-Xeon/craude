import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.cwd(), 'dist-electron', 'package.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ type: 'commonjs' }, null, 2) + '\n', 'utf-8');
