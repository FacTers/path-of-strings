// Copies the production build into ../docs so GitHub Pages can serve it from the main branch (/docs).
// Usage: npm run build:pages
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const docs = path.resolve(root, '..', 'docs');

if (!fs.existsSync(dist)) {
  console.error('dist/ not found — run vite build first');
  process.exit(1);
}
fs.rmSync(docs, { recursive: true, force: true });
fs.cpSync(dist, docs, { recursive: true });
// Jekyll would ignore nothing important, but .nojekyll keeps folders like assets/ untouched.
fs.writeFileSync(path.join(docs, '.nojekyll'), '');
console.log('Published build to', docs);
