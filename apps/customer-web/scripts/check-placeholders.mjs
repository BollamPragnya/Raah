// Lists every {{PLACEHOLDER}} still left in the customer site (business facts not confirmed yet, see src/lib/legal.ts).
// Exits with code 1 while any remain, so a release pipeline can refuse to ship them:  npm run check:placeholders
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const found = new Map();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|json)$/.test(name)) {
      for (const m of readFileSync(p, 'utf8').matchAll(/\{\{([A-Z0-9_]+)\}\}/g)) {
        const files = found.get(m[1]) ?? new Set();
        files.add(p.slice(root.length + 1).replaceAll('\\', '/'));
        found.set(m[1], files);
      }
    }
  }
};
walk(root);
if (found.size === 0) {
  console.log('No placeholders left.');
} else {
  console.log(`${found.size} placeholders still to fill:`);
  for (const [k, files] of [...found].sort()) console.log(`  {{${k}}}  ${[...files].join(', ')}`);
  process.exitCode = 1;
}
