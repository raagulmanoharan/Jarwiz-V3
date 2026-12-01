import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
for (const path of readdirSync(join(root, 'src'), { recursive: true })) {
  // TypeScript resolves adjacent declaration files and omits some runtime modules.
  if (!path.endsWith('.mjs') && !path.endsWith('.json')) continue;
  const target = join(root, 'dist', path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(root, 'src', path), target);
}
