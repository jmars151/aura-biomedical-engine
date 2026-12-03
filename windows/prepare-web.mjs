// Post-processes the Windows Vite build so the packaged app launches offline:
// vendors the CDN scripts index.html loads, and drops Google Identity Services
// (not used inside the Windows app).
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const webDir = path.resolve(process.argv[2] || 'windows/staging/web');
const vendorDir = path.join(webDir, 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });

const VENDOR = [
  { cdn: 'https://code.jquery.com/jquery-3.6.0.min.js', file: 'jquery-3.6.0.min.js', from: 'https://code.jquery.com/jquery-3.6.0.min.js' },
  // index.html uses the unversioned 3dmol.org build (3.0.0 on 2026-12-03); pin it here.
  { cdn: 'https://cdn.jsdelivr.net/npm/3dmol@3.0.0/build/3Dmol-min.js', file: '3Dmol-3.0.0-min.js', from: 'https://3dmol.org/build/3Dmol-min.js' },
];

let html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
for (const v of VENDOR) {
  const res = await fetch(v.cdn);
  if (!res.ok) throw new Error(`download failed ${v.cdn}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(path.join(vendorDir, v.file), buf);
  console.log(`vendored ${v.file} ${buf.length} bytes sha256=${crypto.createHash('sha256').update(buf).digest('hex')}`);
  if (!html.includes(v.from)) throw new Error(`index.html does not reference ${v.from}`);
  html = html.replace(v.from, `/vendor/${v.file}`);
}
// Bundle the Google Fonts stylesheet (Inter, Outfit; SIL OFL) the CSS imports.
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@400;600;700&display=swap';
const fontDir = path.join(vendorDir, 'fonts');
fs.mkdirSync(fontDir, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';
let fontCss = await (await fetch(FONT_CSS, { headers: { 'User-Agent': UA } })).text();
const fontUrls = [...new Set(fontCss.match(/https:\/\/fonts\.gstatic\.com\/[^)\s]+/g) || [])];
if (!fontUrls.length) throw new Error('no font files found in Google Fonts CSS');
for (const [i, u] of fontUrls.entries()) {
  const name = `f${i}-${path.basename(new URL(u).pathname)}`;
  const buf = Buffer.from(await (await fetch(u)).arrayBuffer());
  fs.writeFileSync(path.join(fontDir, name), buf);
  fontCss = fontCss.split(u).join(`/vendor/fonts/${name}`);
}
fs.writeFileSync(path.join(fontDir, 'fonts.css'), fontCss);
console.log(`vendored ${fontUrls.length} font files`);
let cssPatched = 0;
for (const f of fs.readdirSync(path.join(webDir, 'assets')).filter(f => f.endsWith('.css'))) {
  const p = path.join(webDir, 'assets', f);
  let css = fs.readFileSync(p, 'utf8');
  const next = css.replace(/@import\s*(?:url\()?\s*["']https:\/\/fonts\.googleapis\.com\/css2[^"']*["']\s*\)?\s*;/g, '@import "/vendor/fonts/fonts.css";');
  if (next !== css) { fs.writeFileSync(p, next); cssPatched++; }
}
if (!cssPatched) throw new Error('Google Fonts @import not found in built CSS');

html = html.replace(/\s*<!-- Google Identity Services -->\s*<script src="https:\/\/accounts\.google\.com\/gsi\/client"[^>]*><\/script>/, '');
if (html.includes('accounts.google.com/gsi/client')) throw new Error('GIS script still present');
html = html.replace(/<title>[^<]*<\/title>/, '<title>AURA Biomedical</title>');
fs.writeFileSync(path.join(webDir, 'index.html'), html);
console.log('index.html rewritten for offline Windows package');
