import sharp from 'sharp';
import fs from 'node:fs';
const out = 'public/icons';
const pick = (cx, cy, scale) => `
  <g transform="translate(${cx} ${cy}) scale(${scale}) translate(-32 -32)">
    <path d="M32 6c8.6 0 23 22 23 35.4C55 51 45.4 58.5 32 58.5S9 51 9 41.4C9 28 23.4 6 32 6z" fill="url(#pick)"/>
    <path d="M23.2 20.5v25M29 17v33M35 17v33M40.8 20.5v25" stroke="#1a130c" stroke-width="2.4" stroke-linecap="round" opacity=".86"/>
    <circle cx="32" cy="40" r="3.9" fill="#1a130c"/>
  </g>`;
const defs = `<defs>
  <linearGradient id="pick" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd98a"/><stop offset=".55" stop-color="#ffb347"/><stop offset="1" stop-color="#ff7a1a"/></linearGradient>
  <radialGradient id="glow" cx=".72" cy=".12" r=".9"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".55"/><stop offset=".55" stop-color="#ff9a3c" stop-opacity=".1"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>
  <radialGradient id="vig" cx=".5" cy="1.05" r=".9"><stop offset="0" stop-color="#ff6a00" stop-opacity=".28"/><stop offset=".6" stop-color="#ff6a00" stop-opacity="0"/></radialGradient>
</defs>`;
const svg = (inner, size = 512) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${defs}<rect width="512" height="512" fill="#0b0a09"/><rect width="512" height="512" fill="url(#glow)"/><rect width="512" height="512" fill="url(#vig)"/>${inner}</svg>`;
async function make(name, inner, size) {
  const buf = Buffer.from(svg(inner, size));
  await sharp(buf).png().toFile(`${out}/${name}`);
  console.log('wrote', name);
}
// standard icons: rounded square with logo
const rounded = `<g>${pick(256, 252, 5.6)}</g>`;
// maskable: safe zone (logo within center 80% → scale smaller)
const maskable = `<g>${pick(256, 256, 4.3)}</g>`;
await make('icon-512.png', `<rect width="512" height="512" rx="112" fill="#0b0a09"/><rect width="512" height="512" rx="112" fill="url(#glow)"/><rect width="512" height="512" rx="112" fill="url(#vig)"/>${rounded}`, 512);
await make('icon-192.png', `<rect width="512" height="512" rx="112" fill="#0b0a09"/><rect width="512" height="512" rx="112" fill="url(#glow)"/><rect width="512" height="512" rx="112" fill="url(#vig)"/>${rounded}`, 192);
await make('maskable-512.png', maskable, 512);
await make('apple-touch-icon.png', `<rect width="512" height="512" fill="#0b0a09"/><rect width="512" height="512" fill="url(#glow)"/><rect width="512" height="512" fill="url(#vig)"/>${pick(256, 258, 5.2)}`, 180);
await sharp(Buffer.from(fs.readFileSync('public/favicon.svg'))).resize(64, 64).png().toFile(`${out}/favicon-64.png`);
console.log('done');
